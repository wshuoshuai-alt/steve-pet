// 用原版 geo.json 骨架渲染宠物，输出透明画布供 2D 世界层 drawImage。
// 每帧按状态摆骨骼姿态；所有动画都从基准姿态绝对叠加，禁止 += 累积。
import * as THREE from 'three';
import { MC_SKINS } from '../../shared/mc-assets';
import type { PetState } from '../../shared/mc-catalog';
import { PET_STEP_MS } from '../../shared/pet-stats';
import { buildPetRig, type PetRig, type PetSpecies } from '../pet/geo-rig';
import { blendPose, cycleMsFor, type PetActivity, type RigPose } from '../pet/pet-pose';
import { applyTunedPose, tunedPose, type TunedSlot } from '../pet/tuned-poses';

const SIZE = 128;
// 原版模型 y 向上、脚底在 y=0，不能再下移，否则整只掉出正交相机视野。

// 世界层 2D 精灵的整体缩放档位（用户在「宠物尺寸调节器」里调出来的四个值，
// 目标是"和互动画面里那只一般大"：狼 0.67 格 / 猫 0.60 格高）。
// 站姿 ±12 / 坐姿 ±16 的相机不变，只缩模型本体，所以这是"桌面上的实际大小"。
const SPRITE_SCALE: Record<PetSpecies, Record<'stand' | 'sit', number>> = {
  wolf: { stand: 0.52, sit: 0.68 },
  cat: { stand: 0.61, sit: 0.64 },
};

interface Entry {
  rig: PetRig;
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  /** 两个斜 45° 相机：脸朝屏幕左 / 右。切换相机而不是旋转模型，避免背对镜头。 */
  cameras: { left: THREE.OrthographicCamera; right: THREE.OrthographicCamera };
  canvas: HTMLCanvasElement;
  texture: THREE.Texture;
  /** 量命中框用的 2D 画布（像素读回要 willReadFrequently）。 */
  scanCanvas: HTMLCanvasElement;
  scanContext: CanvasRenderingContext2D | null;
  /** 精灵里实际有像素的矩形 + 量它时的状态签名（状态不变就不用再量）。 */
  hit?: SpriteHitBox;
  hitSignature?: string;
  /** 动画状态：当前活动、周期起点、切换前的姿态（用于平滑过渡）。 */
  animation: { activity: PetActivity; startedAt: number; fromPose: RigPose | null };
  /** 上次位置与移动时间，用于判断是否在走动（位置变化后保持一小段走路动画）。 */
  lastPos: { x: number; y: number } | null;
  lastMovedAt: number;
}

function makeCamera(x: number): THREE.OrthographicCamera {
  const camera = new THREE.OrthographicCamera(-12, 12, 12, -12, 0.1, 200);
  camera.position.set(x, 12, -44);
  camera.lookAt(0, 8, 0);
  return camera;
}

const entries = new Map<string, Entry>();

function makeTexture(species: PetSpecies, state: PetState): THREE.Texture {
  const key = species === 'wolf'
    ? (state.tame ? 'entity/wolf/wolf_tame.png' : 'entity/wolf/wolf.png')
    : 'entity/cat/red.png';
  const source = MC_SKINS[`${key}.png`] ?? MC_SKINS[key] ?? '';
  const texture = new THREE.TextureLoader().load(source);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function ensureEntry(id: string, state: PetState): Entry | undefined {
  const existing = entries.get(id);
  if (existing) return existing;
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: false, preserveDrawingBuffer: true });
  } catch {
    return undefined;
  }
  renderer.setPixelRatio(1);
  renderer.setSize(SIZE, SIZE, false);
  renderer.setClearColor(0x000000, 0);
  const canvas = renderer.domElement;
  const scene = new THREE.Scene();
  // 斜 45° 相机：模型脸朝 -Z，相机在 -X 侧时脸在屏幕左（left），
  // 在 +X 侧时脸在屏幕右（right）。切相机 = 切朝向，模型永远侧面对镜头。
  const cameras = { left: makeCamera(-44), right: makeCamera(44) };
  scene.add(new THREE.AmbientLight(0xffffff, 2.2));
  const texture = makeTexture(state.species, state);
  const rig = buildPetRig(state.species, texture);
  scene.add(rig.root);
  const scanCanvas = document.createElement('canvas');
  scanCanvas.width = SIZE;
  scanCanvas.height = SIZE;
  const entry = {
    rig, renderer, scene, cameras, canvas, texture,
    scanCanvas,
    scanContext: scanCanvas.getContext('2d', { willReadFrequently: true }),
    animation: { activity: 'idle' as PetActivity, startedAt: Date.now(), fromPose: null as RigPose | null },
    lastPos: null as { x: number; y: number } | null,
    lastMovedAt: 0,
  };
  entries.set(id, entry);
  return entry;
}

/** 动画增量：只返回"相对固化姿态的小幅摆动"，静态摆位完全交给 tuned-poses。
 *  bone=true 的增量作用于骨骼节点（尾/腿绕 pivot 摆），其余作用于 cube mesh（呼吸/点头）。
 *  stepProgress：走路的步态进度（0→1 走完一格）；给了就用它驱动腿，步子才和位移同拍。 */
function animationDelta(species: PetSpecies, activity: PetActivity, progress: number, stepProgress?: number): RigPose {
  const D = Math.PI / 180;
  const wave = (deg: number) => deg * Math.sin(progress * Math.PI * 2) * D;
  const tail = species === 'wolf' ? 'tail' : 'tail1';
  // 0→1→0 的平滑包络：待机动作都是"起-做-收"，不能突然定格回待机。
  const envelope = Math.sin(Math.max(0, Math.min(1, progress)) * Math.PI);
  switch (activity) {
    case 'walk': {
      const legs = species === 'wolf'
        ? ['leg0', 'leg1', 'leg2', 'leg3'] : ['frontLegL', 'frontLegR', 'backLegL', 'backLegR'];
      // 对角步态：前左与后右同相，另外两条反相；幅度按一格一步算。
      const step = stepProgress ?? progress;
      const swing = 14 * Math.sin(step * Math.PI * 2) * D;
      const bob = 1.6 * Math.sin(step * Math.PI * 4) * D;
      const d: RigPose = { body: { x: bob, y: 0, z: 0 } };
      legs.forEach((name, i) => { d[name] = { x: (i === 0 || i === 3) ? swing : -swing, y: 0, z: 0, bone: true }; });
      return d;
    }
    case 'sit':
      return { body: { x: wave(2), y: 0, z: 0 }, [tail]: { x: 0, y: 0, z: wave(8), bone: true } };
    case 'happy':
      return { head: { x: wave(10), y: 0, z: 0 }, [tail]: { x: 0, y: 0, z: wave(20), bone: true } };
    case 'shake': {
      // 抖毛：全身快速左右扭两下，头和尾巴反向补偿，看着像在甩水。
      const s = Math.sin(progress * Math.PI * 6) * 9 * D * envelope;
      return {
        body: { x: 0, y: 0, z: s },
        head: { x: 0, y: 0, z: -s * 1.6 },
        [tail]: { x: 0, y: 0, z: s * 2.8, bone: true },
      };
    }
    case 'look': {
      // 东张西望：头左右转两拍，身体不动。侧视角下 46° 能明显看到脸转向/转回。
      const yaw = Math.sin(progress * Math.PI * 2) * 46 * D * envelope;
      return { head: { x: 0, y: yaw, z: 0 } };
    }
    case 'tailswing': {
      // 甩尾：尾巴先翘起来再左右大摆两圈，猫两节尾同向叠加。
      const z = Math.sin(progress * Math.PI * 4) * 34 * D * envelope;
      const d: RigPose = {
        body: { x: 0, y: 0, z: wave(1.5) },
        [tail]: { x: -14 * D * envelope, y: 0, z, bone: true },
      };
      if (species === 'cat') d.tail2 = { x: 0, y: 0, z: z * 0.6, bone: true };
      return d;
    }
    default:
      return { body: { x: wave(2), y: 0, z: 0 }, [tail]: { x: 0, y: 0, z: wave(6), bone: true } };
  }
}

/** 每帧按固化姿态 + 动画增量摆骨骼；活动切换时 ease 过渡。静态摆位逐字来自用户四份文件。 */
function applyPose(entry: Entry, state: PetState, now: number, moving: boolean): void {
  // 待机小动作只在站立、且 AI 说还在演的时候生效；坐姿继续用坐姿呼吸。
  const idle = state.idleAction && state.idleUntil && now < state.idleUntil ? state.idleAction : undefined;
  const activity: PetActivity = state.sitting ? 'sit'
    : moving ? 'walk'
      : idle ? idle
        : (state.activity === 'happy' || state.activity === 'eat') ? 'happy'
          : 'idle';
  const anim = entry.animation;
  if (anim.activity !== activity) {
    const oldCycle = cycleMsFor(state.species, anim.activity);
    anim.fromPose = animationDelta(state.species, anim.activity,
      ((now - anim.startedAt) % oldCycle) / oldCycle);
    anim.activity = activity;
    anim.startedAt = now;
  }
  const cycle = cycleMsFor(state.species, activity);
  const progress = ((now - anim.startedAt) % cycle) / cycle;
  // 走路的腿由"这一步走了多少"驱动，而不是自由循环——步子和位移同拍，不再像滑步。
  const stepMs = PET_STEP_MS[state.species];
  const stepProgress = state.moveStartedAt === undefined
    ? undefined
    : Math.max(0, Math.min(1, (Date.now() - state.moveStartedAt) / stepMs));
  let delta = animationDelta(state.species, activity, progress, activity === 'walk' ? stepProgress : undefined);
  if (anim.fromPose) {
    const elapsed = now - anim.startedAt;
    if (elapsed < 250) delta = blendPose(anim.fromPose, delta, elapsed / 250);
    else anim.fromPose = null;
  }
  const slot: TunedSlot = state.sitting ? 'sit' : 'stand';
  applyTunedPose(entry.rig, state.species, tunedPose(state.species, slot), delta);
  // 朝向由 render() 切换左右相机实现，模型本体不动，永不背对镜头。
}

/** 返回透明画布；调用方 drawImage 到世界层。失败返回 undefined。 */
export function renderPetSprite(id: string, state: PetState, now: number, pos: { x: number; y: number }): HTMLCanvasElement | undefined {
  const entry = ensureEntry(id, state);
  if (!entry) return undefined;
  const moved = entry.lastPos !== null
    && (Math.abs(entry.lastPos.x - pos.x) > 0.5 || Math.abs(entry.lastPos.y - pos.y) > 0.5);
  if (moved) entry.lastMovedAt = now;
  entry.lastPos = { x: pos.x, y: pos.y };
  // 走动姿态保持 800ms（宠物每 700ms 迈一步），避免只闪一帧就回待机。
  const moving = now - entry.lastMovedAt < 800 && !state.sitting;
  applyPose(entry, state, now, moving);
  // facing=1（col 增大，向屏幕右移动）→ right 相机 → 脸在屏幕右；
  // facing=-1 → left 相机 → 脸在屏幕左。两个相机都从侧面看，永不背对。
  const camera = state.facing === 1 ? entry.cameras.right : entry.cameras.left;
  // 坐姿布局已收紧，但仍比站姿宽；±16 足够装下头(z≈-12)到尾(z≈14)。
  const half = state.sitting ? 16 : 12;
  if (camera.right !== half) {
    camera.left = -half; camera.right = half; camera.top = half; camera.bottom = -half;
    camera.updateProjectionMatrix();
  }
  // 整体缩放：用户在「宠物尺寸调节器」里定的四档（站/坐 × 狼/猫）。
  entry.rig.root.scale.setScalar(SPRITE_SCALE[state.species][state.sitting ? 'sit' : 'stand']);
  entry.renderer.render(entry.scene, camera);
  refreshHitBox(entry, state);
  return entry.canvas;
}

/** 精灵里实际有像素的范围（画布坐标 0..128），悬停命中要按这个而不是整张 128 画布。 */
export interface SpriteHitBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function petSpriteHitBox(id: string): SpriteHitBox | undefined {
  return entries.get(id)?.hit;
}

function refreshHitBox(entry: Entry, state: PetState): void {
  const signature = `${state.species}|${state.tame}|${state.sitting ? 'sit' : 'stand'}`;
  if (entry.hitSignature === signature && entry.hit) return;
  const context = entry.scanContext;
  if (!context) return;
  context.clearRect(0, 0, SIZE, SIZE);
  context.drawImage(entry.canvas, 0, 0);
  const pixels = context.getImageData(0, 0, SIZE, SIZE).data;
  let minX = SIZE;
  let minY = SIZE;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      if ((pixels[(y * SIZE + x) * 4 + 3] ?? 0) > 16) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  // 贴图还没加载完时这一帧是空的：别把"整张画布"当命中框缓存下来，
  // 否则面板会永远飘到画布顶边（比宠物头顶高出一大截）。
  if (maxX < 0) {
    entry.hitSignature = undefined;
    return;
  }
  entry.hitSignature = signature;
  entry.hit = { left: minX, top: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

export function disposePetSprite(id: string): void {
  const entry = entries.get(id);
  if (!entry) return;
  entry.texture.dispose();
  entry.renderer.dispose();
  entries.delete(id);
}

export function prunePetSprites(aliveIds: Set<string>): void {
  for (const id of [...entries.keys()]) {
    if (!aliveIds.has(id)) disposePetSprite(id);
  }
}
