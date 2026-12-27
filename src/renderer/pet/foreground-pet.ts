// pet 窗口前景宠物层：互动期间世界层那只隐藏，这里在史蒂夫的 3D 场景里重建同一只狼/猫。
// 它不再"播放自己的动画"：位置、朝向、姿态都由当前互动阶段 + 史蒂夫的躯干/手实时解算。
//
// 三条硬约束：
// 1) 站地上时脚底 y=0，不许浮空（旧实现浮了 3 个单位）。
// 2) 抱起/放下时根节点跟随史蒂夫躯干矩阵，呼吸、走路时宠物一起晃，绝不脱手。
// 3) 只输出接触锚点，由上层把手 IK 到锚点上；这里不猜手在哪。
import * as THREE from 'three';
import { MC_SKINS } from '../../shared/mc-assets';
import type { CatVariant, PetSpecies } from '../../shared/mc-catalog';
import { catVariantTexture, isLivestockSpecies } from '../../shared/mc-catalog';
import { buildPetRig, type PetRig } from './geo-rig';
import { applyTunedPose, tunedPose, type TunedSlot } from './tuned-poses';
import { computePetAnchors, anchorsToWorld, type PetAnchors } from './pet-anchors';
import { contactDelta, pulse, type ContactInput } from './pet-contact';

export type ForegroundPetMode = 'feed' | 'pet' | 'carry' | 'putdown';

export interface PetPlacement {
  /** 宠物在世界层相对史蒂夫的左右：+1 屏幕右，-1 屏幕左。 */
  side: number;
  /** 宠物格中心到史蒂夫脚下格中心的屏幕像素差，用来决定它"本来站多远"。 */
  offsetPx: number;
  /** 世界层朝向：1 向右，-1 向左。 */
  facing: 1 | -1;
  sitting: boolean;
}

export interface ChestFrame {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
}

/** 接触驱动落点：把宠物的"头/嘴"直接放在这个横向点上（y 由骨骼自然高度决定）。
 *  这样手就永远在宠物身上，而不是先摆宠物、再猜手该放哪。 */
export interface ContactPlacement {
  /** 世界横向位置（x/z），宠物该锚点会被放到这里。 */
  point: THREE.Vector3;
  anchor: 'headTop' | 'mouth';
  /** 宠物朝向（弧度）：3/4 侧身对着史蒂夫。 */
  yaw: number;
}

interface Entry {
  rig: PetRig;
  texture: THREE.Texture;
}

interface Active {
  key: string;
  species: PetSpecies;
  catVariant?: CatVariant;
  mode: ForegroundPetMode;
  startedAt: number;
  durationMs: number;
  placement: PetPlacement;
  unitsPerPixel: number;
  /** 交互落点（脚底）基准，nudge 会在可达性收紧时微调它。 */
  baseX: number;
  baseZ: number;
  /** 入场平滑：从"世界层原位置"过渡到交互落点。 */
  yawFrom: number;
  /** 未加动画增量的基准锚点（root 局部），用来把手/嘴精确摆到史蒂夫手边。 */
  baseHead: THREE.Vector3;
  baseMouth: THREE.Vector3;
  /** 本帧是否已经通过接触点落位（避免每帧重复计算朝向）。 */
  contactYaw: number | undefined;
}

const TAU = Math.PI * 2;
const D = Math.PI / 180;
const smooth = (t: number): number => {
  const k = Math.max(0, Math.min(1, t));
  return k * k * (3 - 2 * k);
};
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));

// 站/坐姿与抱持必须同一个尺寸：互动一开，宠物不能突然缩小一档（差 0.1 肉眼很明显）。
const GROUND_SCALE: Record<PetSpecies, number> = { wolf: 0.64, cat: 0.58, cow: 0.44, sheep: 0.48, chicken: 0.58, pig: 0.5 };
// 抱起来时再小一档：宠物要"坐进"臂弯、屁股落在两只手上，太大就会挡住史蒂夫的脸和胸口。
const HELD_SCALE: Record<PetSpecies, number> = { wolf: 0.64, cat: 0.58, cow: 0.44, sheep: 0.48, chicken: 0.58, pig: 0.5 };

const LIVESTOCK_TEXTURE_KEYS: Partial<Record<PetSpecies, string>> = {
  cow: 'entity/cow/cow.png',
  sheep: 'entity/sheep/sheep.png',
  chicken: 'entity/chicken.png',
  pig: 'entity/pig/pig.png',
};

function textureFor(species: PetSpecies, tame: boolean, catVariant?: CatVariant): THREE.Texture {
  const key = species === 'wolf'
    ? (tame ? 'entity/wolf/wolf_tame.png' : 'entity/wolf/wolf.png')
    : species === 'cat'
      ? catVariantTexture(catVariant)
      : (LIVESTOCK_TEXTURE_KEYS[species] ?? 'entity/cow/cow.png');
  const texture = new THREE.TextureLoader().load(MC_SKINS[key] ?? '');
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export class ForegroundPet {
  readonly root = new THREE.Group();
  private readonly entries = new Map<string, Entry>();
  private active: Active | undefined;
  private lastAnchors: PetAnchors | undefined;

  constructor(parent: THREE.Object3D) {
    this.root.visible = false;
    parent.add(this.root);
  }

  get mode(): ForegroundPetMode | undefined {
    return this.active?.mode;
  }

  /** 宠物当前在史蒂夫的哪一侧：+1 屏幕右，-1 屏幕左。 */
  get side(): number {
    const x = this.active?.baseX ?? 1;
    return x >= 0 ? 1 : -1;
  }

  get species(): PetSpecies | undefined {
    return this.active?.species;
  }

  get isActive(): boolean {
    return this.active !== undefined;
  }

  progress(now: number): number {
    const active = this.active;
    if (!active) return 0;
    const elapsed = Math.max(0, now - active.startedAt);
    if (active.durationMs <= 0) return Math.min(1, elapsed / 1500);
    return Math.min(1, elapsed / active.durationMs);
  }

  begin(
    species: PetSpecies,
    tame: boolean,
    mode: ForegroundPetMode,
    durationMs: number,
    placement: PetPlacement,
    now: number,
    unitsPerPixel: number,
    catVariant?: CatVariant,
  ): void {
    // 家畜没有前景互动（摸头/抱起的双端演出只给狼/猫）。
    if (isLivestockSpecies(species)) return;
    const key = `${species}:${tame}:${species === 'cat' ? catVariant ?? 'red' : 'none'}`;
    let entry = this.entries.get(key);
    if (!entry) {
      const texture = textureFor(species, tame, catVariant);
      entry = { rig: buildPetRig(species, texture), texture };
      this.entries.set(key, entry);
    }
    // 世界层那只的屏幕偏移换算成场景单位；夹到史蒂夫臂展能照顾到的范围。
    // 世界层隐藏后，前景层用"接触点驱动"落位（见 frame 的 ContactPlacement），这里只留兜底。
    const offset = clamp(placement.offsetPx * unitsPerPixel, -8.4, 8.4);
    const side = placement.side !== 0 ? placement.side : (placement.facing === 1 ? 1 : -1);
    let baseX = offset;
    if (Math.abs(baseX) < 3.4) baseX = side * 3.4;
    if (mode === 'feed') baseX = -Math.abs(baseX || 5);
    const yawWorld = placement.facing === 1 ? 90 * D : -90 * D;

    // 基准锚点：把宠物按基准站/坐姿摆一遍，记下头/嘴在 root 局部的位置。
    // 世界里的猫坐下时就用坐姿骨架（尾巴两节在工作台重新摆过）；只有抱在怀里/放下时猫仍用站姿，
    // 否则坐姿那条长尾巴会垂到臂弯外面。
    const slot: TunedSlot = (mode === 'carry' || mode === 'putdown')
      ? (species === 'cat' ? 'stand' : 'sit')
      : (placement.sitting ? 'sit' : 'stand');
    entry.rig.root.position.set(0, 0, 0);
    entry.rig.root.rotation.set(0, 0, 0);
    entry.rig.root.scale.setScalar(1);
    applyTunedPose(entry.rig, species, tunedPose(species, slot), {});
    entry.rig.root.updateMatrixWorld(true);
    const base = computePetAnchors(entry.rig, species);

    this.root.clear();
    this.root.add(entry.rig.root);
    this.root.visible = true;
    this.active = {
      key, species, catVariant, mode, startedAt: now, durationMs, placement, unitsPerPixel,
      baseX, baseZ: 4.2, yawFrom: yawWorld,
      baseHead: base.headTop.clone(),
      baseMouth: base.mouth.clone(),
      contactYaw: undefined,
    };
    this.lastAnchors = undefined;
  }

  /** 可达性收紧：把宠物整体沿需要的方向挪一点，保证手能真正落到锚点上。 */
  nudge(dx: number, dz: number): void {
    const active = this.active;
    if (!active) return;
    active.baseX = clamp(active.baseX + dx, -9.2, 9.2);
    active.baseZ = clamp(active.baseZ + dz, 2.6, 9);
  }

  /** 排障用：只藏模型、不结束互动，方便单独核对史蒂夫这边的跪姿/手位。 */
  setVisible(visible: boolean): void {
    this.root.visible = visible;
  }

  hide(): void {
    this.active = undefined;
    this.lastAnchors = undefined;
    this.root.visible = false;
  }

  /** 每帧解算：根节点变换 + 骨骼姿态，返回世界坐标锚点。
   *  contact 存在时，宠物是"被摆到头/嘴正好落在 contact.point"的位置——手随后去够这个点，必然接触。 */
  frame(now: number, chest?: ChestFrame, contact?: ContactPlacement): PetAnchors | undefined {
    const active = this.active;
    if (!active) return undefined;
    const entry = this.entries.get(active.key);
    if (!entry) return undefined;
    const elapsed = Math.max(0, now - active.startedAt);

    // 抱起权重：从地面过渡到怀里；放下反之。carry 完成后一直保持 1。
    let held = 0;
    if (active.mode === 'carry') {
      const span = active.durationMs > 0 ? active.durationMs * 0.62 : 1;
      held = active.durationMs > 0 ? smooth(elapsed / span) : 1;
    } else if (active.mode === 'putdown') {
      const p = active.durationMs > 0 ? clamp(elapsed / active.durationMs, 0, 1) : 1;
      held = 1 - smooth((p - 0.18) / 0.58);
    }
    const blend = smooth(held);

    const groundYaw = contact ? contact.yaw : (active.baseX >= 0 ? 120 * D : -120 * D);
    const chestYaw = (160 - Math.sign(active.baseX || 1) * 8) * D;
    // 入场 280ms 内把"世界层朝向"并到目标朝向，避免第一帧瞬间扭头。
    const yawIn = smooth(elapsed / 280);
    const yaw = blend > 0.5
      ? lerp(active.yawFrom, chestYaw, smooth(elapsed / Math.max(1, active.durationMs * 0.5)))
      : lerp(active.yawFrom, groundYaw, yawIn);

    const scale = lerp(GROUND_SCALE[active.species], HELD_SCALE[active.species], blend);
    const chestPos = chest
      ? chest.position.clone().add(new THREE.Vector3(-2.5, 0.9, 3.35).applyQuaternion(chest.quaternion))
      : new THREE.Vector3(0, 14.6, 4.4);
    const chestQuat = chest
      ? chest.quaternion.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-6 * D, chestYaw + 26 * D, -3 * D)))
      : new THREE.Quaternion().setFromEuler(new THREE.Euler(-6 * D, chestYaw + 26 * D, 0));

    // 地面基准：接触模式下由"锚点对齐"反推 root；否则用世界层相对位置。
    let ground: THREE.Vector3;
    let groundYawQuat: THREE.Quaternion;
    if (contact && blend < 0.2) {
      const local = contact.anchor === 'mouth' ? active.baseMouth : active.baseHead;
      const offset = new THREE.Vector3(local.x, local.y, local.z)
        .applyEuler(new THREE.Euler(0, yaw, 0))
        .multiplyScalar(scale);
      ground = new THREE.Vector3(contact.point.x - offset.x, 0, contact.point.z - offset.z);
      groundYawQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0));
      active.contactYaw = yaw;
    } else {
      ground = new THREE.Vector3(active.baseX, 0, active.baseZ);
      groundYawQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0));
      active.contactYaw = undefined;
    }

    // 位置：地面 ↔ 怀里按 held 插值；抱着时再叠一个呼吸般的上下浮动。
    this.root.position.copy(ground).lerp(chestPos, blend);
    if (held > 0.2) this.root.position.y += Math.sin((elapsed / 1400) * TAU) * 0.18 * held;

    this.root.quaternion.copy(groundYawQuat.clone().slerp(chestQuat, blend));
    this.root.scale.setScalar(scale);

    const phaseMs = active.mode === 'feed' ? 1500 : active.mode === 'pet' ? 1600 : 2600;
    const phase = (elapsed % phaseMs) / phaseMs;
    const press = active.mode === 'pet'
      ? Math.max(pulse(this.progress(now), 0.24, 0.42), pulse(this.progress(now), 0.5, 0.68), pulse(this.progress(now), 0.74, 0.9))
      : 0;
    const bite = active.mode === 'feed'
      ? Math.max(pulse(this.progress(now), 0.26, 0.4), pulse(this.progress(now), 0.48, 0.62), pulse(this.progress(now), 0.7, 0.86))
      : 0;

    // 抱起来沿用坐姿骨架（后腿收进身下、身体团成一只），抱着更像"坐在臂弯里"；
    // 猫抱在怀里仍然用站姿骨架（坐姿的长尾巴会垂到臂弯外），但猫在世界里坐下时用真正的坐姿。
    const holding = active.mode === 'carry' || active.mode === 'putdown';
    const slot: TunedSlot = holding
      ? (active.species === 'cat' ? 'stand' : 'sit')
      : (active.placement.sitting ? 'sit' : 'stand');

    const input: ContactInput = {
      species: active.species,
      mode: active.mode,
      progress: this.progress(now),
      phase,
      press,
      bite,
      held: blend,
      side: Math.sign(active.baseX || 1),
    };
    applyTunedPose(entry.rig, active.species as 'wolf' | 'cat', tunedPose(active.species as 'wolf' | 'cat', slot), contactDelta(input));

    const anchors = anchorsToWorld(entry.rig, computePetAnchors(entry.rig, active.species as 'wolf' | 'cat'));
    this.lastAnchors = anchors;
    return anchors;
  }

  anchors(): PetAnchors | undefined {
    return this.lastAnchors;
  }

  /** 排障读数：前景宠物当前的位置/缩放/锚点，用来核对落点和接触。 */
  debugInfo(): Record<string, unknown> | undefined {
    const active = this.active;
    if (!active) return { active: false };
    const a = this.lastAnchors;
    const round = (n: number): number => Math.round(n * 100) / 100;
    const entry = this.entries.get(active.key);
    const bbox = entry
      ? new THREE.Box3().setFromObject(entry.rig.root)
      : undefined;
    // 骨骼级读数：头/身体各自的世界包围盒，用来量"脖子有没有断开"（头后沿 vs 躯干前沿）。
    const boneBox = (name: string): Record<string, number[]> | null => {
      const group = entry?.rig.root.getObjectByName(name);
      if (!group) return null;
      const box = new THREE.Box3().setFromObject(group);
      return { min: box.min.toArray().map(round), max: box.max.toArray().map(round) };
    };
    return {
      active: true,
      mode: active.mode,
      progress: round(this.progress(performance.now())),
      root: [round(this.root.position.x), round(this.root.position.y), round(this.root.position.z)],
      scale: round(this.root.scale.x),
      yaw: round(this.root.rotation.y * 180 / Math.PI),
      bbox: bbox ? { min: bbox.min.toArray().map(round), max: bbox.max.toArray().map(round) } : null,
      headTop: a ? a.headTop.toArray().map(round) : null,
      mouth: a ? a.mouth.toArray().map(round) : null,
      belly: a ? a.belly.toArray().map(round) : null,
      rear: a ? a.rear.toArray().map(round) : null,
      bones: { head: boneBox('head'), body: boneBox('body') },
    };
  }

  /** 结束判定：有明确时长（喂食/摸头/放下）的动作到点收起；抱着不自动收。 */
  finished(now: number): boolean {
    const active = this.active;
    if (!active || active.durationMs <= 0) return false;
    return now - active.startedAt >= active.durationMs;
  }

  dispose(): void {
    for (const entry of this.entries.values()) entry.texture.dispose();
    this.entries.clear();
    this.hide();
    this.root.removeFromParent();
  }
}

export const PET_TAU = TAU;
export const PET_DEG = D;



