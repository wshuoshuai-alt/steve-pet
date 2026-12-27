// 用原版 geo.json 骨架渲染宠物，输出透明画布供 2D 世界层 drawImage。
// 每帧按状态摆骨骼姿态；所有动画都从基准姿态绝对叠加，禁止 += 累积。
//
// 性能要点（2026-11 批次 B）：
// 1) 所有宠物共用一个 WebGLRenderer/画布——原来每只宠物一个 WebGL 上下文，
//    多养几只猫狗时上下文数量和显存都翻倍；现在渲染完立刻拷进各自的 2D 画布。
// 2) 姿态按节拍量化后缓存：走路按一步 8 个相位、其余动作按一个周期 24 个相位；
//    同一相位复用上次画好的 2D 画布，不再重跑骨骼/蒙皮/WebGL。
//    活动切换后的 250ms 平滑过渡仍逐帧实时渲染，否则过渡会被量化成跳变。
import * as THREE from 'three';
import { MC_SKINS } from '../../shared/mc-assets';
import type { CatVariant, PetState } from '../../shared/mc-catalog';
import { catVariantTexture, isLivestockSpecies } from '../../shared/mc-catalog';
import { LIVESTOCK_BABY_SCALE, PET_STEP_MS } from '../../shared/pet-stats';
import { buildPetRig, resetRigRest, type PetRig, type PetSpecies } from '../pet/geo-rig';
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
  cow: { stand: 0.44, sit: 0.44 },
  sheep: { stand: 0.48, sit: 0.48 },
  chicken: { stand: 0.58, sit: 0.58 },
  pig: { stand: 0.50, sit: 0.50 },
};

/** 一步走完切成 16 个相位：狼 300ms/步 → 18.75ms 一帧，和 60fps 世界层同拍。 */
const WALK_PHASES = 16;
/** 待机/坐姿/开心等周期动画切成 24 个相位，3.6s 周期约 150ms 一帧，呼吸不跳。 */
const ANIM_PHASES = 24;
/** 每只宠物最多缓存多少帧（128×128×4 ≈ 64KB/帧，96 帧约 6MB；覆盖坐/站 × 常见活动）。 */
const FRAME_CACHE_LIMIT = 96;
/** 诊断开关：petSpriteCache=0 时逐帧实时渲染，用于 A/B 量化缓存收益。 */
const frameCacheEnabled = (() => {
  try { return window.localStorage.getItem('petSpriteCache') !== '0'; } catch { return true; }
})();

interface Entry {
  rig: PetRig;
  scene: THREE.Scene;
  /** 两个斜 45° 相机：脸朝屏幕左 / 右。切换相机而不是旋转模型，避免背对镜头。 */
  cameras: { left: THREE.OrthographicCamera; right: THREE.OrthographicCamera };
  /** 过渡帧和"贴图还没加载好"的实时帧落在这张画布上。 */
  canvas: HTMLCanvasElement;
  texture: THREE.Texture;
  woolTexture?: THREE.Texture;
  /** 按姿态键缓存的 2D 帧。 */
  frames: Map<string, HTMLCanvasElement>;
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

interface SharedRenderer {
  renderer: THREE.WebGLRenderer;
  canvas: HTMLCanvasElement;
}

/** undefined = 还没初始化；null = 初始化失败（没有 WebGL），之后直接降级不重试。 */
let sharedRendererState: SharedRenderer | null | undefined;

function getSharedRenderer(): SharedRenderer | null {
  if (sharedRendererState !== undefined) return sharedRendererState;
  try {
    const renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: false,
      // 世界层要把 WebGL 画布 drawImage 进 2D 画布量命中框/缓存帧，必须保留绘制缓冲。
      preserveDrawingBuffer: true,
    });
    renderer.setPixelRatio(1);
    renderer.setSize(SIZE, SIZE, false);
    renderer.setClearColor(0x000000, 0);
    sharedRendererState = { renderer, canvas: renderer.domElement };
  } catch {
    sharedRendererState = null;
  }
  return sharedRendererState;
}

function makeCamera(x: number): THREE.OrthographicCamera {
  const camera = new THREE.OrthographicCamera(-12, 12, 12, -12, 0.1, 200);
  camera.position.set(x, 12, -44);
  camera.lookAt(0, 8, 0);
  return camera;
}

const entries = new Map<string, Entry>();
/** 排障用计数：缓存命中/实时渲染次数，可从 devtools 读 window.__petSpriteStats。 */
const spriteStats = { cacheHits: 0, renders: 0 };
(window as unknown as { __petSpriteStats?: typeof spriteStats }).__petSpriteStats = spriteStats;

function loadPixelTexture(key: string): THREE.Texture {
  const texture = new THREE.TextureLoader().load(MC_SKINS[key] ?? '');
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function makeTexture(species: PetSpecies, state: PetState): THREE.Texture {
  if (species === 'wolf') return loadPixelTexture(state.tame ? 'entity/wolf/wolf_tame.png' : 'entity/wolf/wolf.png');
  if (species === 'cat') return loadPixelTexture(catVariantTexture(state.variant));
  if (species === 'cow') return loadPixelTexture('entity/cow/cow.png');
  if (species === 'sheep') return loadPixelTexture('entity/sheep/sheep.png');
  if (species === 'chicken') return loadPixelTexture('entity/chicken.png');
  return loadPixelTexture('entity/pig/pig.png');
}

function makeCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  return canvas;
}

function ensureEntry(id: string, state: PetState): Entry | undefined {
  const existing = entries.get(id);
  if (existing) return existing;
  if (!getSharedRenderer()) return undefined;
  const scene = new THREE.Scene();
  // 斜 45° 相机：模型脸朝 -Z，相机在 -X 侧时脸在屏幕左（left），
  // 在 +X 侧时脸在屏幕右（right）。切相机 = 切朝向，模型永远侧面对镜头。
  const cameras = { left: makeCamera(-44), right: makeCamera(44) };
  scene.add(new THREE.AmbientLight(0xffffff, 2.2));
  const texture = makeTexture(state.species, state);
  const woolTexture = state.species === 'sheep' ? loadPixelTexture('entity/sheep/sheep_fur.png') : undefined;
  const rig = buildPetRig(state.species, texture, woolTexture);
  scene.add(rig.root);
  const scanCanvas = makeCanvas();
  const entry: Entry = {
    rig, scene, cameras,
    canvas: makeCanvas(),
    texture,
    woolTexture,
    frames: new Map(),
    scanCanvas,
    scanContext: scanCanvas.getContext('2d', { willReadFrequently: true }),
    animation: { activity: 'idle' as PetActivity, startedAt: Date.now(), fromPose: null as RigPose | null },
    lastPos: null,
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

interface PoseFrameInfo {
  activity: PetActivity;
  /** 量化后的姿态相位，用于拼缓存键。 */
  phase: number;
  /** 走路时腿由步态进度驱动，而不是自由循环。 */
  stepDriven: boolean;
  /** 活动切换后的 250ms 平滑过渡：姿态是连续混合的，不能进量化缓存。 */
  blending: boolean;
}

// 牛/羊/鸡/猪使用原版 Java 骨架的简单姿态：站姿归零，走路摆腿，待机呼吸/张望/抖毛。
// 没有逐块固化姿态表（狼/猫的 tuned-poses 是用户手工导出的，家畜保持原版造型不额外捏角度）。
function applyLivestockPose(
  entry: Entry,
  species: PetSpecies,
  activity: PetActivity,
  progress: number,
  stepProgress: number | undefined,
): void {
  const D = Math.PI / 180;
  resetRigRest(entry.rig, species);
  const setRot = (name: string, x = 0, y = 0, z = 0): void => {
    const group = entry.rig.bones.get(name);
    if (!group) return;
    const rest = (group.userData.restRotation as [number, number, number] | undefined) ?? [0, 0, 0];
    // 动画旋转叠加在原版 PartPose 静态旋转上，不能覆盖躯干的 90° 基准姿态。
    group.rotation.set(rest[0] + x, rest[1] + y, rest[2] + z);
  };
  const clamp01 = (value: number): number => Math.max(0, Math.min(1, value));
  const envelope = Math.sin(clamp01(progress) * Math.PI);
  const isChicken = species === 'chicken';
  const legs = isChicken
    ? ['right_leg', 'left_leg']
    : ['right_hind_leg', 'left_hind_leg', 'right_front_leg', 'left_front_leg'];
  if (activity === 'walk') {
    const step = stepProgress ?? progress;
    const swingDeg = (isChicken ? 28 : 21) * Math.sin(step * Math.PI * 2);
    legs.forEach((name, index) => {
      // 四足对角步态：右后 + 左前同相；两条腿的鸡左右交替。
      const samePhase = isChicken ? index === 0 : index === 0 || index === 3;
      setRot(name, (samePhase ? swingDeg : -swingDeg) * D, 0, 0);
    });
    setRot('head', Math.sin(step * Math.PI * 4) * 3 * D, 0, 0);
    if (isChicken) {
      setRot('right_wing', 0, 0, -5 * D);
      setRot('left_wing', 0, 0, 5 * D);
    }
    return;
  }
  if (activity === 'happy') {
    // 开心/进食：低头点头，鸡还会扑一下翅膀。
    const nod = Math.sin(progress * Math.PI * 2);
    setRot('head', (6 + nod * 10) * D, 0, 0);
    if (isChicken) {
      setRot('right_wing', 0, 0, (-18 - 8 * nod) * D);
      setRot('left_wing', 0, 0, (18 + 8 * nod) * D);
    }
    return;
  }
  if (activity === 'shake') {
    const s = Math.sin(progress * Math.PI * 6) * 9 * D * envelope;
    setRot('body', 0, 0, s);
    setRot('head', 0, 0, -s * 1.5);
    return;
  }
  if (activity === 'look') {
    setRot('head', 0, Math.sin(progress * Math.PI * 2) * 42 * D * envelope, 0);
    return;
  }
  // 待机：轻微呼吸/点头；鸡的脖子前后点动，牛/羊/猪缓慢摆头。
  const breath = Math.sin(progress * Math.PI * 2);
  if (isChicken) {
    setRot('head', breath * 4 * D, 0, 0);
    setRot('body', breath * 1.5 * D, 0, 0);
  } else {
    setRot('head', breath * 2.5 * D, Math.sin(progress * Math.PI * 2) * 4 * D, 0);
    setRot('body', breath * 1.2 * D, 0, 0);
  }
}

/** 每帧按固化姿态 + 动画增量摆骨骼；活动切换时 ease 过渡。静态摆位逐字来自用户四份文件。 */
function applyPose(entry: Entry, state: PetState, now: number, moving: boolean): PoseFrameInfo {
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
  if (isLivestockSpecies(state.species)) {
    applyLivestockPose(entry, state.species, activity, progress, activity === 'walk' ? stepProgress : undefined);
    const stepDriven = activity === 'walk' && stepProgress !== undefined;
    const phase = stepDriven
      ? Math.min(WALK_PHASES - 1, Math.floor(stepProgress * WALK_PHASES))
      : Math.min(ANIM_PHASES - 1, Math.floor(progress * ANIM_PHASES));
    return { activity, phase, stepDriven, blending: false };
  }
  let delta = animationDelta(state.species, activity, progress, activity === 'walk' ? stepProgress : undefined);
  let blending = false;
  if (anim.fromPose) {
    const elapsed = now - anim.startedAt;
    if (elapsed < 250) {
      delta = blendPose(anim.fromPose, delta, elapsed / 250);
      blending = true;
    } else {
      anim.fromPose = null;
    }
  }
  const slot: TunedSlot = state.sitting ? 'sit' : 'stand';
  applyTunedPose(entry.rig, state.species, tunedPose(state.species, slot), delta);
  // 朝向由 render() 切换左右相机实现，模型本体不动，永不背对镜头。
  const stepDriven = activity === 'walk' && stepProgress !== undefined;
  const phase = stepDriven
    ? Math.min(WALK_PHASES - 1, Math.floor(stepProgress * WALK_PHASES))
    : Math.min(ANIM_PHASES - 1, Math.floor(progress * ANIM_PHASES));
  return { activity, phase, stepDriven, blending };
}

function cacheFrame(entry: Entry, key: string, canvas: HTMLCanvasElement): void {
  if (entry.frames.has(key)) entry.frames.delete(key);
  entry.frames.set(key, canvas);
  while (entry.frames.size > FRAME_CACHE_LIMIT) {
    const oldest = entry.frames.keys().next().value as string | undefined;
    if (!oldest) break;
    entry.frames.delete(oldest);
  }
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
  const pose = applyPose(entry, state, now, moving);
  // facing=1（col 增大，向屏幕右移动）→ right 相机 → 脸在屏幕右；
  // facing=-1 → left 相机 → 脸在屏幕左。两个相机都从侧面看，永不背对。
  const camera = state.facing === 1 ? entry.cameras.right : entry.cameras.left;
  // 坐姿布局已收紧，但仍比站姿宽；±16 足够装下头(z≈-12)到尾(z≈14)。
  const half = state.sitting ? 16 : 12;
  if (camera.right !== half) {
    camera.left = -half; camera.right = half; camera.top = half; camera.bottom = -half;
    camera.updateProjectionMatrix();
  }
  // 整体缩放：狼/猫沿用原档位；家畜按原版模型尺寸换算，幼崽再乘原版幼体比例。
  const babyScale = state.baby ? LIVESTOCK_BABY_SCALE : 1;
  entry.rig.root.scale.setScalar(SPRITE_SCALE[state.species][state.sitting ? 'sit' : 'stand'] * babyScale);

  const key = `${state.species}|${state.tame ? 1 : 0}|${state.sitting ? 'sit' : 'stand'}|${state.baby ? 'baby' : 'adult'}`
    + `|${state.facing ?? 1}|${pose.activity}|${pose.stepDriven ? 1 : 0}|${pose.phase}`;
  if (frameCacheEnabled && !pose.blending) {
    const cached = entry.frames.get(key);
    if (cached) {
      // Map 的插入顺序当 LRU：命中的帧挪到队尾。
      entry.frames.delete(key);
      entry.frames.set(key, cached);
      spriteStats.cacheHits += 1;
      return cached;
    }
  }
  const shared = getSharedRenderer();
  if (!shared) return undefined;
  spriteStats.renders += 1;
  shared.renderer.render(entry.scene, camera);
  if (!frameCacheEnabled) {
    // 诊断路径沿用原来的"每帧渲染直接返回 WebGL 画布"，命中框仍现量。
    refreshHitBox(entry, state, shared.canvas);
    return shared.canvas;
  }

  const target = pose.blending ? entry.canvas : makeCanvas();
  const context = target.getContext('2d');
  if (!context) return undefined;
  context.clearRect(0, 0, SIZE, SIZE);
  context.drawImage(shared.canvas, 0, 0);
  const hasPixels = refreshHitBox(entry, state, target);
  // 贴图还没加载完的空帧不缓存，否则这只宠物会永远停在"透明"上。
  if (!pose.blending && hasPixels) cacheFrame(entry, key, target);
  return target;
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

/** 返回这一帧里是否真的有像素（贴图未加载时是空帧）。 */
function refreshHitBox(entry: Entry, state: PetState, source: HTMLCanvasElement): boolean {
  const signature = `${state.species}|${state.tame}|${state.sitting ? 'sit' : 'stand'}|${state.baby ? 'baby' : 'adult'}`;
  if (entry.hitSignature === signature && entry.hit) return true;
  const context = entry.scanContext;
  if (!context) return false;
  context.clearRect(0, 0, SIZE, SIZE);
  context.drawImage(source, 0, 0);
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
    return false;
  }
  entry.hitSignature = signature;
  entry.hit = { left: minX, top: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
  return true;
}

export function disposePetSprite(id: string): void {
  const entry = entries.get(id);
  if (!entry) return;
  entry.texture.dispose();
  entry.woolTexture?.dispose();
  entry.frames.clear();
  entries.delete(id);
}

export function prunePetSprites(aliveIds: Set<string>): void {
  for (const id of [...entries.keys()]) {
    if (!aliveIds.has(id)) disposePetSprite(id);
  }
}
