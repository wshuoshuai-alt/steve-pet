// 宠物姿态：关键帧 + smoothstep + 状态 blend（史蒂夫 model3d.ts 同款）。
//
// 坐标约定（用官方 bedrock 动画数据校准过，勿再改）：
// - geo.json 的 cube.origin 是模型空间绝对坐标；cube 世界中心 = origin + size/2。
// - body 的 cube 是竖直长条，必须转 90° 才水平 —— 这正好对应 wolf.setup 的 90°。
//   因此「本项目的 geo 站姿」≡「官方 setup 基姿」，动画角度可直接对齐。
// - 官方 sitting 的 body 是 45°（= setup 90° - 45°），跨狼/猫一致。
// - 腿必须绕 pivot（骨骼节点，bone=true）旋转，绕 cube 自身中心转永远折不起来。
//   Bedrock 的 z 轴方向与 Three.js 相反，官方后腿 270° 在这里是 +90°（收进身下）。
// - 猫尾两节 pivot 相差 z=8 是 bedrock 基准布局；在 Three.js 里 tail1 竖直时
//   tail2 会被父子链甩到身体前方形成折角，故站/坐姿只用 tail1 一节竖直上翘。
import type { PetSpecies } from '../../shared/mc-catalog';
import { PET_IDLE_ACTIONS, type PetIdleAction } from '../../shared/pet-stats';
const D = Math.PI / 180;

const smooth = (t: number) => t * t * (3 - 2 * t);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export interface CubeRot {
  x: number; y: number; z: number;
  /** 相对 geo 原始位置的位移（保留给后续逐 cube 微调）。 */
  dx?: number; dy?: number; dz?: number;
  /** true = 旋转骨骼节点（绕 pivot）；false/缺省 = 旋转 cube mesh。 */
  bone?: boolean;
  /** 隐藏该骨骼的所有 cube。 */
  hidden?: boolean;
}
export type RigPose = Record<string, CubeRot>;
const ZERO: CubeRot = { x: 0, y: 0, z: 0 };

function rot(x = 0, y = 0, z = 0, bone = false, dx = 0, dy = 0, dz = 0): CubeRot {
  return { x, y, z, ...(bone ? { bone } : {}), ...(dx || dy || dz ? { dx, dy, dz } : {}) };
}

const WOLF_BACK = ['leg0', 'leg1'] as const;
const WOLF_FRONT = ['leg2', 'leg3'] as const;
const CAT_BACK = ['backLegL', 'backLegR'] as const;
const CAT_FRONT = ['frontLegL', 'frontLegR'] as const;

/** 站姿：躯干水平、四腿直立撑地、尾巴竖起。 */
function baseStand(species: PetSpecies): RigPose {
  const pose: RigPose = {
    body: rot(90 * D),
    // 站姿也把腿登记成骨骼旋转，走路时绕髋部摆动更自然，且避免状态切换时旋转轴跳变。
    ...Object.fromEntries([...(species === 'wolf' ? [...WOLF_BACK, ...WOLF_FRONT] : [...CAT_BACK, ...CAT_FRONT])]
      .map((name) => [name, rot(0, 0, 0, true)])),
  };
  if (species === 'wolf') {
    pose.tail = rot(160 * D, 0, 0, true);
    // 颈部鬃毛块在 geo 里本来就是横向的，站姿不需旋转；
    // 显式登记 0° 便于姿态切换时 blend，也保证与 body 的相对差恒定。
    pose.upperBody = rot(0);
  } else {
    // 竖直上翘的连续尾巴；第二节在 bedrock 基准里位于 z=16，无法与竖直的 tail1 相接。
    pose.tail1 = rot(180 * D, 0, 0, true);
    pose.tail2 = { ...rot(0), hidden: true };
  }
  return pose;
}

/** 坐姿：pose 层保持站姿基准，最终摆位完全交给 `sit-layout.ts` 的独立布局表。
 *  站姿各 cube 的相对位置是为四足站立设计的，任何整体旋转都会把部件挤成一团，
 *  因此必须逐部件按原版坐姿图指定目标坐标。 */
function baseSit(species: PetSpecies): RigPose {
  const pose = baseStand(species);
  const back = species === 'wolf' ? WOLF_BACK : CAT_BACK;
  for (const name of back) pose[name] = rot(90 * D, 0, 0, true);
  const front = species === 'wolf' ? WOLF_FRONT : CAT_FRONT;
  for (const name of front) pose[name] = rot(0, 0, 0, true);
  if (species === 'wolf') {
    pose.tail = rot(0, 0, 0, true);       // 坐姿狼尾垂在身后
  } else {
    pose.tail1 = rot(150 * D, 0, 0, true); // 坐姿猫尾略放松但仍上翘
    pose.tail2 = { ...rot(0), hidden: true };
  }
  return pose;
}

interface Key { t: number; delta: RigPose }
interface Animation { cycleMs: number; keys: Key[] }

function idleAnim(species: PetSpecies): Animation {
  const tail = species === 'wolf' ? 'tail' : 'tail1';
  return { cycleMs: 2600, keys: [
    { t: 0, delta: { body: rot(0), [tail]: rot(0, 0, -6 * D, true) } },
    { t: 0.5, delta: { body: rot(3 * D), [tail]: rot(0, 0, 6 * D, true) } },
    { t: 1, delta: { body: rot(0), [tail]: rot(0, 0, -6 * D, true) } },
  ] };
}

function walkAnim(species: PetSpecies): Animation {
  const legs = species === 'wolf'
    ? { a: 'leg0', b: 'leg1', c: 'leg2', d: 'leg3' }
    : { a: 'frontLegL', b: 'frontLegR', c: 'backLegL', d: 'backLegR' };
  const swing = (v: number): CubeRot => rot(v * D, 0, 0, true);
  return { cycleMs: 620, keys: [
    { t: 0, delta: { [legs.a]: swing(20), [legs.b]: swing(-20), [legs.c]: swing(-20), [legs.d]: swing(20), body: rot(0) } },
    { t: 0.5, delta: { [legs.a]: swing(-20), [legs.b]: swing(20), [legs.c]: swing(20), [legs.d]: swing(-20), body: rot(-2 * D) } },
    { t: 1, delta: { [legs.a]: swing(20), [legs.b]: swing(-20), [legs.c]: swing(-20), [legs.d]: swing(20), body: rot(0) } },
  ] };
}

function sitAnim(species: PetSpecies): Animation {
  const tail = species === 'wolf' ? 'tail' : 'tail1';
  return { cycleMs: 2200, keys: [
    { t: 0, delta: { body: rot(0), [tail]: rot(0, 0, -8 * D, true) } },
    { t: 0.5, delta: { body: rot(2 * D), [tail]: rot(0, 0, 8 * D, true) } },
    { t: 1, delta: { body: rot(0), [tail]: rot(0, 0, -8 * D, true) } },
  ] };
}

function happyAnim(species: PetSpecies): Animation {
  const tail = species === 'wolf' ? 'tail' : 'tail1';
  return { cycleMs: 700, keys: [
    { t: 0, delta: { [tail]: rot(0, 0, -20 * D, true), head: rot(0) } },
    { t: 0.5, delta: { [tail]: rot(0, 0, 20 * D, true), head: rot(12 * D) } },
    { t: 1, delta: { [tail]: rot(0, 0, -20 * D, true), head: rot(0) } },
  ] };
}

export type PetActivity = 'idle' | 'walk' | 'sit' | 'happy' | PetIdleAction;

/** 待机小动作的周期 = 它自己的时长；渲染层只关心这一个数字来过渡。 */
const IDLE_CYCLE_MS: Record<PetIdleAction, number> = Object.fromEntries(
  PET_IDLE_ACTIONS.map((spec) => [spec.id, spec.durationMs]),
) as Record<PetIdleAction, number>;

function animationFor(species: PetSpecies, activity: PetActivity): Animation {
  switch (activity) {
    case 'walk': return walkAnim(species);
    case 'sit': return sitAnim(species);
    case 'happy': return happyAnim(species);
    case 'shake':
    case 'look':
    case 'tailswing':
      // 待机动作的逐帧增量由 pet-sprite.ts 直接给；这里只登记周期，避免采样出错误姿态。
      return { cycleMs: IDLE_CYCLE_MS[activity], keys: idleAnim(species).keys };
    default: return idleAnim(species);
  }
}

function merge(base: CubeRot, delta: CubeRot, ax: number, ay: number, az: number,
  adx: number, ady: number, adz: number): CubeRot {
  const merged = rot(ax, ay, az, base.bone ?? delta.bone ?? false,
    adx, ady, adz);
  if (base.hidden || delta.hidden) merged.hidden = true;
  return merged;
}

export function samplePose(species: PetSpecies, activity: PetActivity, cycleProgress: number): RigPose {
  const keys = animationFor(species, activity).keys;
  let from = keys[0]!; let to = keys[keys.length - 1]!;
  for (let i = 0; i < keys.length - 1; i += 1) {
    if (cycleProgress >= keys[i]!.t && cycleProgress <= keys[i + 1]!.t) { from = keys[i]!; to = keys[i + 1]!; break; }
  }
  const local = smooth(Math.max(0, Math.min(1, (cycleProgress - from.t) / (to.t - from.t || 1))));
  const delta: RigPose = {};
  for (const name of new Set([...Object.keys(from.delta), ...Object.keys(to.delta)])) {
    const a = from.delta[name] ?? ZERO; const b = to.delta[name] ?? ZERO;
    delta[name] = merge(a, b,
      lerp(a.x, b.x, local), lerp(a.y, b.y, local), lerp(a.z, b.z, local),
      lerp(a.dx ?? 0, b.dx ?? 0, local), lerp(a.dy ?? 0, b.dy ?? 0, local), lerp(a.dz ?? 0, b.dz ?? 0, local));
  }
  return delta;
}

export function poseFor(species: PetSpecies, activity: PetActivity, cycleProgress: number): RigPose {
  const base = { ...(activity === 'sit' ? baseSit(species) : baseStand(species)) };
  for (const [name, d] of Object.entries(samplePose(species, activity, cycleProgress))) {
    const b = base[name] ?? ZERO;
    base[name] = merge(b, d, b.x + d.x, b.y + d.y, b.z + d.z,
      (b.dx ?? 0) + (d.dx ?? 0), (b.dy ?? 0) + (d.dy ?? 0), (b.dz ?? 0) + (d.dz ?? 0));
  }
  return base;
}

export function blendPose(from: RigPose, to: RigPose, t: number): RigPose {
  const k = smooth(Math.max(0, Math.min(1, t)));
  const result: RigPose = {};
  for (const name of new Set([...Object.keys(from), ...Object.keys(to)])) {
    const a = from[name] ?? ZERO; const b = to[name] ?? ZERO;
    const merged = merge(a, b,
      lerp(a.x, b.x, k), lerp(a.y, b.y, k), lerp(a.z, b.z, k),
      lerp(a.dx ?? 0, b.dx ?? 0, k), lerp(a.dy ?? 0, b.dy ?? 0, k), lerp(a.dz ?? 0, b.dz ?? 0, k));
    // 隐藏状态在过渡中保持（避免后腿/尾2 在 250ms 内闪现）。
    if (a.hidden || b.hidden) merged.hidden = true;
    result[name] = merged;
  }
  return result;
}

export function cycleMsFor(species: PetSpecies, activity: PetActivity): number {
  return animationFor(species, activity).cycleMs;
}

/** 坐姿由 `sit-layout.ts` 的独立布局表给出每个部件的绝对坐标（含贴地高度），
 *  pose 层只负责 mesh 基准旋转与动画；这里不能再整体平移。 */
export function groundOffset(_species: PetSpecies, _sitting: boolean): number { return 0; }
