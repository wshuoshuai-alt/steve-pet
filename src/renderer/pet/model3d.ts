// 真正的 3D 史蒂夫：六个体素盒子 + 原版 64×64 皮肤 UV，逐帧由 requestAnimationFrame 驱动。
// 这里不存在“动作 PNG 轮播”：所有动作都是连续关节插值，默认跟随显示器 60fps。
// 手里拿的物品、副手物品和四层护甲全部使用本机客户端的原版贴图。
import * as THREE from 'three';
import { MC_BLOCK_TEXTURES, MC_ITEM_TEXTURES, MC_SKINS } from '../../shared/mc-assets';
import { BLOCK_DEFS, ITEM_CATALOG, type CatVariant, type ItemDef, type ItemStack } from '../../shared/mc-catalog';
import { QUARK_EMOTES } from './quarkEmotes';
import { FACE_BLINK_MS, FaceExpressionSet, faceExpressionForState, type FaceExpression } from './faceExpressions';
import { EXTRA_ACTION_DEFINITIONS } from './petActionsExtra';
import { ForegroundPet, type ForegroundPetMode, type PetPlacement, type ChestFrame } from './foreground-pet';
import type { PetAnchors } from './pet-anchors';
import {
  armTargets, lookAtPet, solveArms, stanceKneel, type SteveRigRefs,
} from './steve-interaction';

type Rect = { x: number; y: number; w: number; h: number };

const SKIN_SIZE = 64;
// 每帧算手部锚点用的复用向量，避免 60fps 下持续创建临时 Vector3 制造 GC。
// 原版 ItemInHandLayer 的手部锚点（相对肘关节，单位 px）：右手外侧 1px、腕底往下 6px、朝前 2px。
// 左手镜像。模型面朝 +Z（镜头），角色右手在 -X（画面左）。
const HAND_LEFT = new THREE.Vector3(1, -6, 2);
const HAND_RIGHT = new THREE.Vector3(-1, -6, 2);
const HAND_POINT = new THREE.Vector3();

// 主手非方块物品挂在右手腕的 cardGroup 上，随整条手臂一起摆动（建模基准 = 肩枢轴局部系：
// +X 角色左手侧(画面右)、+Y 向上、+Z 指向镜头(角色正前方)，单位 px；
// cardGroup 在枢轴系里的落点 = 肘(0,-4,0)+HAND_RIGHT(-1,-6,2) = (-1,-10,2)）。
//
// 主手持物姿态 = 原版 Java 1.20.1 ItemInHandLayer + ItemRenderer 的 PoseStack 链（反编译 client.jar 核对）：
//   ItemInHandLayer.renderArmWithItem：
//     translateToHand(右臂枢轴) → Rx(-90°) → Ry(180°) → translate(+1/16, 0.125, -0.625)
//   ItemRenderer.render：ItemTransform.apply(translate → rotationXYZ(rx,ry,rz) → scale)
//     → translate(-0.5,-0.5,-0.5) 渲染居中的单位立方（16px 立方、y 向上、图标正面朝 +Z）
//   官方模型 JSON 的 thirdperson_righthand：
//     generated: rotation [0,0,0]     translation [0,3,1]    scale 0.55
//     handheld : rotation [0,-90,55]  translation [0,4,0.5]  scale 0.85
//     block    : rotation [75,45,0]   translation [0,2.5,0]  scale 0.375
// 按调用顺序用矩阵相乘（JOML 1.10.5 实跑核对，rotationXYZ 为 Rx·Ry·Rz），再经
//   项目↔原版模型系换算 P = diag(1,-1,-1)（原版模型 y 向下、正面 -Z；本项目 y 向上、正面 +Z）
// 得到枢轴系里的放置（单位 px；v2.1.6 修正：上一版多乘了一个 Ry(-90°)，把本应“朝前”的物品拧成了“横在身侧”）：
//   handheld ：(rot 行) [0,0,1 / 0.5736,-0.8192,0 / 0.8192,0.5736,0]，中心 (-1,-9.5,6)
//              —— 图标平面法线朝 ±X（侧立），图标“上”(剑尖/镐头)指向 (0,-0.819,0.574)：朝前下方伸出，
//                 即原版第三人称“手持物朝前指”的握法；从正面看是刀锋朝镜头、被透视压短的一条。
//   generated：(-1,0,0 / 0,0,1 / 0,1,0)，中心 (-1,-9,5)
//              —— 图标平躺（法线朝上），“图标上”朝前(+Z)、“图标右”朝 -X（角色右手侧）。
//   block    ：[-0.7071,0,-0.7071 / -0.1830,0.9659,0.1830 / 0.6830,0.2588,-0.6830]，中心 (-1,-10,4.5)
//              —— 原版 block/block 的 6px(16×0.375) 对角立方体。
// 尺寸由 itemSizeFor 直接取原版 16×scale（工具 13.6px / 其余 8.8px），这里的旋转矩阵已归一化为单位缩放。
type HoldBasis = { rot: readonly [number, number, number, number, number, number, number, number, number]; pos: readonly [number, number, number] };
const VANILLA_HOLD_CARD: Record<'handheld' | 'generated', HoldBasis> = {
  handheld: { rot: [0, 0, 1, 0.573576, -0.819152, 0, 0.819152, 0.573576, 0], pos: [-1, -9.5, 6] },
  generated: { rot: [-1, 0, 0, 0, 0, 1, 0, 1, 0], pos: [-1, -9, 5] },
};
const VANILLA_HOLD_BLOCK: HoldBasis = {
  rot: [-0.707107, 0, -0.707107, -0.183013, 0.965926, 0.183013, 0.683013, 0.258819, -0.683013],
  pos: [-1, -10, 4.5],
};
const VANILLA_HOLD_BLOCK_SCALE = 0.375;
// 工作动作的道具和普通持物一样跟随右手腕（不再固定在胸前，也不再关闭深度测试）。
// 持物矩阵复用对象（避免每帧分配）。
const HOLD_BASE = new THREE.Matrix4();
const HOLD_ROLL = new THREE.Matrix4();
const HOLD_LOCAL = new THREE.Matrix4();
const HOLD_CARD_PIVOT_OFFSET = new THREE.Matrix4().makeTranslation(1, 10, -2);
const HOLD_BLOCK_ARM = new THREE.Matrix4();
const HOLD_BLOCK_ELBOW = new THREE.Matrix4();
const HOLD_BLOCK_ANCHOR = new THREE.Matrix4();
const HOLD_BLOCK_HANDPOINT = new THREE.Matrix4().makeTranslation(-1, -6, 2);
const HOLD_ONE = new THREE.Vector3(1, 1, 1);
const HOLD_SCALE = new THREE.Vector3();

function holdBasisMatrix(basis: HoldBasis, target: THREE.Matrix4, scale = 1): THREE.Matrix4 {
  const r = basis.rot;
  target.set(
    r[0] * scale, r[1] * scale, r[2] * scale, basis.pos[0],
    r[3] * scale, r[4] * scale, r[5] * scale, basis.pos[1],
    r[6] * scale, r[7] * scale, r[8] * scale, basis.pos[2],
    0, 0, 0, 1,
  );
  return target;
}

const HEAD: Record<string, Rect> = {
  top: { x: 8, y: 0, w: 8, h: 8 }, bottom: { x: 16, y: 0, w: 8, h: 8 },
  right: { x: 0, y: 8, w: 8, h: 8 }, front: { x: 8, y: 8, w: 8, h: 8 },
  left: { x: 16, y: 8, w: 8, h: 8 }, back: { x: 24, y: 8, w: 8, h: 8 },
};
const BODY: Record<string, Rect> = {
  top: { x: 20, y: 16, w: 8, h: 4 }, bottom: { x: 28, y: 16, w: 8, h: 4 },
  right: { x: 16, y: 20, w: 4, h: 12 }, front: { x: 20, y: 20, w: 8, h: 12 },
  left: { x: 28, y: 20, w: 4, h: 12 }, back: { x: 32, y: 20, w: 8, h: 12 },
};
const ARM_RIGHT: Record<string, Rect> = {
  top: { x: 44, y: 16, w: 4, h: 4 }, bottom: { x: 48, y: 16, w: 4, h: 4 },
  right: { x: 40, y: 20, w: 4, h: 12 }, front: { x: 44, y: 20, w: 4, h: 12 },
  left: { x: 48, y: 20, w: 4, h: 12 }, back: { x: 52, y: 20, w: 4, h: 12 },
};
const ARM_LEFT: Record<string, Rect> = {
  top: { x: 36, y: 48, w: 4, h: 4 }, bottom: { x: 40, y: 48, w: 4, h: 4 },
  right: { x: 32, y: 52, w: 4, h: 12 }, front: { x: 36, y: 52, w: 4, h: 12 },
  left: { x: 40, y: 52, w: 4, h: 12 }, back: { x: 44, y: 52, w: 4, h: 12 },
};
const LEG_RIGHT: Record<string, Rect> = {
  top: { x: 4, y: 16, w: 4, h: 4 }, bottom: { x: 8, y: 16, w: 4, h: 4 },
  right: { x: 0, y: 20, w: 4, h: 12 }, front: { x: 4, y: 20, w: 4, h: 12 },
  left: { x: 8, y: 20, w: 4, h: 12 }, back: { x: 12, y: 20, w: 4, h: 12 },
};
const LEG_LEFT: Record<string, Rect> = {
  top: { x: 20, y: 48, w: 4, h: 4 }, bottom: { x: 24, y: 48, w: 4, h: 4 },
  right: { x: 16, y: 52, w: 4, h: 12 }, front: { x: 20, y: 52, w: 4, h: 12 },
  left: { x: 24, y: 52, w: 4, h: 12 }, back: { x: 28, y: 52, w: 4, h: 12 },
};

function armPartUv(base: Record<string, Rect>, lower: boolean): Record<string, Rect> {
  const offset = lower ? 6 : 0;
  const result: Record<string, Rect> = { top: base.top!, bottom: base.bottom! };
  for (const side of ['right', 'front', 'left', 'back'] as const) {
    const rect = base[side]!;
    result[side] = { x: rect.x, y: rect.y + offset, w: rect.w, h: 6 };
  }
  return result;
}

function skinBox(
  width: number,
  height: number,
  depth: number,
  uv: Record<string, Rect>,
  skipFaces: number[] = [],
  textureHeight = SKIN_SIZE,
): THREE.BufferGeometry {
  const hw = width / 2;
  const hh = height / 2;
  const hd = depth / 2;
  // 原版皮肤：uv.right 贴角色右侧面（在 -X），uv.left 贴左侧面（在 +X）。
  const faceRects = [uv.left!, uv.right!, uv.top!, uv.bottom!, uv.front!, uv.back!];
  const corners: Array<Array<[number, number, number]>> = [
    [[hw, hh, hd], [hw, hh, -hd], [hw, -hh, hd], [hw, -hh, -hd]],
    [[-hw, hh, -hd], [-hw, hh, hd], [-hw, -hh, -hd], [-hw, -hh, hd]],
    [[-hw, hh, hd], [hw, hh, hd], [-hw, hh, -hd], [hw, hh, -hd]],
    [[-hw, -hh, -hd], [hw, -hh, -hd], [-hw, -hh, hd], [hw, -hh, hd]],
    [[-hw, hh, hd], [hw, hh, hd], [-hw, -hh, hd], [hw, -hh, hd]],
    [[hw, hh, -hd], [-hw, hh, -hd], [hw, -hh, -hd], [-hw, -hh, -hd]],
  ];
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const FACE_SHADE = [0.86, 0.86, 1.0, 0.55, 1.0, 0.74];
  let base = 0;
  faceRects.forEach((rect, face) => {
    if (skipFaces.includes(face)) return;
    const u1 = rect.x / SKIN_SIZE;
    const u2 = (rect.x + rect.w) / SKIN_SIZE;
    const v1 = 1 - (rect.y + rect.h) / textureHeight;
    const v2 = 1 - rect.y / textureHeight;
    const uvCoords = [[u1, v2], [u2, v2], [u1, v1], [u2, v1]];
    const shade = FACE_SHADE[face] ?? 1;
    corners[face]!.forEach((corner, index) => {
      positions.push(corner[0], corner[1], corner[2]);
      uvs.push(uvCoords[index]![0]!, uvCoords[index]![1]!);
      colors.push(shade, shade, shade);
    });
    // 顶面和底面的顶点绕序与其余四面相反，必须单独反向，否则会被单面材质剔除。
    if (face === 2 || face === 3) {
      indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    } else {
      indices.push(base, base + 2, base + 1, base + 2, base + 3, base + 1);
    }
    base += 4;
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export type Pose = {
  bob: number;
  lean: number;
  roll: number;
  headX: number;
  headY: number;
  headZ: number;
  armLx: number;
  armLy: number;
  armLz: number;
  armLElbow: number;
  armLElbowZ: number;
  armRx: number;
  armRy: number;
  armRz: number;
  armRElbow: number;
  armRElbowZ: number;
  legLx: number;
  legLy: number;
  legLz: number;
  legRx: number;
  legRy: number;
  legRz: number;
  legKnee: number;
  kneeLz: number;
  kneeRz: number;
  legSpread: number;
  breathe: number;
  itemRot: number;
  /** undefined = 跟随装备主手；null = 空手；字符串 = 动作临时显示该物品 */
  itemOverride?: string | null;
};

const ZERO: Pose = {
  bob: 0, lean: 0, roll: 0, headX: 0, headY: 0, headZ: 0,
  armLx: 0, armLy: 0, armLz: 0, armLElbow: 0, armLElbowZ: 0,
  armRx: 0, armRy: 0, armRz: 0, armRElbow: 0, armRElbowZ: 0,
  legLx: 0, legLy: 0, legLz: 0, legRx: 0, legRy: 0, legRz: 0, legKnee: 0, kneeLz: 0, kneeRz: 0, legSpread: 0,
  breathe: 0, itemRot: 0, itemOverride: undefined,
};

const smooth = (t: number) => t * t * (3 - 2 * t);
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

// 所有表情/姿势动作期间收起主手和副手物品，动作结束自动恢复。
// 否则钻石镐、盾牌会跟着手臂动作打脸或穿模，看起来像在举镐而不是做动作。
const EMOTE_HIDES_ITEMS = new Set([
  'happy', 'wave', 'yes', 'no', 'cheer', 'clap', 'think', 'point', 'shrug', 'headbang',
  'weep', 'facepalm', 'dance', 'dab', 'tpose', 'zombie', 'jet', 'exorcist', 'heavy_punch', 'sit', 'sleep', 'swim',
  // v2.1.29 新增动作：待机张望/换重心不藏手持，其余表情动作都先收起手里物品。
  'bow', 'salute', 'angry', 'smug', 'jump', 'stretch', 'yawn', 'doze',
  'idle_scratch', 'idle_stretch', 'idle_yawn', 'click_hop', 'click_nod',
  // 抱起/放下/抱持/摸头期间收起镐、盾和方块，避免和宠物、手臂打架。
  'pickup', 'putdown', 'carry', 'carry_walk', 'pet_head', 'shoulder',
]);

type Key = { t: number; pose: Partial<Pose> };

const STATES: Record<string, { cycleMs: number; keys: Key[] }> = {
  ...QUARK_EMOTES,
  ...EXTRA_ACTION_DEFINITIONS,
  // 走向目标时用的短步态：手臂与对侧腿反向摆，膝盖轻微屈伸。
  walk: {
    cycleMs: 560,
    keys: [
      { t: 0, pose: { lean: 4, headX: 4, legLx: -22, legRx: 22, armLx: 16, armRx: -16, legKnee: 4, bob: 0 } },
      { t: 0.25, pose: { lean: 5, headX: 5, legLx: 0, legRx: 0, armLx: 0, armRx: 0, legKnee: 10, bob: -0.7 } },
      { t: 0.5, pose: { lean: 4, headX: 4, legLx: 22, legRx: -22, armLx: -16, armRx: 16, legKnee: 4, bob: 0 } },
      { t: 0.75, pose: { lean: 5, headX: 5, legLx: 0, legRx: 0, armLx: 0, armRx: 0, legKnee: 10, bob: -0.7 } },
      { t: 1, pose: { lean: 4, headX: 4, legLx: -22, legRx: 22, armLx: 16, armRx: -16, legKnee: 4, bob: 0 } },
    ],
  },
  // 8 个工作方块循环动作。工作动作的道具和普通持物一样跟随右手腕（正常深度测试），
  // 因此手臂把道具托在胸腹高度、远离脸部，双手在身前完成敲打/锻造/附魔/翻书/酿造/织布/拨火。
  // 各状态首尾姿态保持一致，避免循环接缝跳变。
  work_crafting: {
    cycleMs: 1150,
    keys: [
      // 右手托住木板在胸腹之间，左手握拳上下敲打（木板随敲击轻微下沉）。
      { t: 0, pose: { lean: 7, headX: 18, armRx: -14, armRz: 4, armRElbow: -30, armRElbowZ: 0, armLx: -22, armLz: 58, armLElbow: -46, armLElbowZ: -16, legKnee: 3, itemRot: 0 } },
      { t: 0.2, pose: { lean: 11, headX: 22, armRx: -12, armRz: 4, armRElbow: -27, armRElbowZ: 0, armLx: -16, armLz: 54, armLElbow: -30, armLElbowZ: -10, bob: -0.5, legKnee: 6, itemRot: 0 } },
      { t: 0.36, pose: { lean: 9, headX: 20, armRx: -13, armRz: 4, armRElbow: -28, armRElbowZ: 0, armLx: -19, armLz: 56, armLElbow: -38, armLElbowZ: -13, bob: -0.1, legKnee: 4, itemRot: 0 } },
      { t: 0.52, pose: { lean: 7, headX: 18, armRx: -14, armRz: 4, armRElbow: -30, armRElbowZ: 0, armLx: -23, armLz: 58, armLElbow: -47, armLElbowZ: -16, bob: 0.2, legKnee: 3, itemRot: 0 } },
      { t: 0.72, pose: { lean: 11, headX: 22, armRx: -12, armRz: 4, armRElbow: -27, armRElbowZ: 0, armLx: -16, armLz: 54, armLElbow: -30, armLElbowZ: -10, bob: -0.5, legKnee: 6, itemRot: 0 } },
      { t: 0.88, pose: { lean: 9, headX: 20, armRx: -13, armRz: 4, armRElbow: -28, armRElbowZ: 0, armLx: -20, armLz: 56, armLElbow: -39, armLElbowZ: -13, legKnee: 4, itemRot: 0 } },
      { t: 1, pose: { lean: 7, headX: 18, armRx: -14, armRz: 4, armRElbow: -30, armRElbowZ: 0, armLx: -22, armLz: 58, armLElbow: -46, armLElbowZ: -16, legKnee: 3, itemRot: 0 } },
    ],
  },
  work_furnace: {
    cycleMs: 1500,
    keys: [
      // 右手把煤炭拿在胸侧，向前上方送进炉口；左手自然垂在身侧。
      { t: 0, pose: { lean: 10, headX: 18, legKnee: 9, armRx: -18, armRz: 16, armRElbow: -26, armRElbowZ: 0, armLx: -12, armLz: -6, armLElbow: -22, itemRot: -6 } },
      { t: 0.22, pose: { lean: 5, headX: 12, legKnee: 6, armRx: -46, armRz: 18, armRElbow: -14, armRElbowZ: 0, armLx: -10, armLz: -5, armLElbow: -18, bob: 0.5, itemRot: 8 } },
      { t: 0.4, pose: { lean: 16, headX: 23, legKnee: 12, armRx: -34, armRz: 10, armRElbow: -2, armRElbowZ: 0, armLx: -12, armLz: -6, armLElbow: -22, bob: -0.8, itemRot: 20 } },
      { t: 0.58, pose: { lean: 13, headX: 20, legKnee: 10, armRx: -26, armRz: 13, armRElbow: -14, armRElbowZ: 0, armLx: -12, armLz: -6, armLElbow: -22, bob: -0.3, itemRot: 6 } },
      { t: 0.8, pose: { lean: 10, headX: 18, legKnee: 9, armRx: -18, armRz: 16, armRElbow: -24, armRElbowZ: 0, armLx: -12, armLz: -6, armLElbow: -22, itemRot: -4 } },
      { t: 1, pose: { lean: 10, headX: 18, legKnee: 9, armRx: -18, armRz: 16, armRElbow: -26, armRElbowZ: 0, armLx: -12, armLz: -6, armLElbow: -22, itemRot: -6 } },
    ],
  },
  work_anvil: {
    cycleMs: 1050,
    keys: [
      // 右手把斧头举到右肩外侧（不经过脸前）再向下劈到身前腰胸高度；左手在前方扶住待锻件。
      { t: 0, pose: { lean: 8, headX: 14, armRx: -38, armRz: 22, armRElbow: -32, armRElbowZ: 0, armLx: -18, armLz: 10, armLElbow: -34, armLElbowZ: -8, legKnee: 5, itemRot: 0 } },
      { t: 0.18, pose: { lean: 3, headX: 8, armRx: -116, armRz: 46, armRElbow: -56, armRElbowZ: 0, armLx: -18, armLz: 10, armLElbow: -34, armLElbowZ: -8, legKnee: 4, bob: 0.4, itemRot: 0 } },
      { t: 0.32, pose: { lean: 1, headX: 6, armRx: -128, armRz: 50, armRElbow: -64, armRElbowZ: 0, armLx: -18, armLz: 10, armLElbow: -34, armLElbowZ: -8, legKnee: 4, bob: 0.5, itemRot: 0 } },
      { t: 0.46, pose: { lean: 16, headX: 20, armRx: -52, armRz: 28, armRElbow: -12, armRElbowZ: 0, armLx: -18, armLz: 10, armLElbow: -34, armLElbowZ: -8, legKnee: 10, bob: -1.2, itemRot: 0 } },
      { t: 0.58, pose: { lean: 13, headX: 17, armRx: -46, armRz: 25, armRElbow: -18, armRElbowZ: 0, armLx: -18, armLz: 10, armLElbow: -34, armLElbowZ: -8, legKnee: 8, bob: -0.6, itemRot: 0 } },
      { t: 0.82, pose: { lean: 9, headX: 15, armRx: -40, armRz: 23, armRElbow: -28, armRElbowZ: 0, armLx: -18, armLz: 10, armLElbow: -34, armLElbowZ: -8, legKnee: 5, itemRot: 0 } },
      { t: 1, pose: { lean: 8, headX: 14, armRx: -38, armRz: 22, armRElbow: -32, armRElbowZ: 0, armLx: -18, armLz: 10, armLElbow: -34, armLElbowZ: -8, legKnee: 5, itemRot: 0 } },
    ],
  },
  work_enchanting: {
    cycleMs: 1800,
    keys: [
      // 右手把书托在胸腹之间，左手在书页上方缓缓划过；头随手指下看。
      { t: 0, pose: { headX: 14, lean: 4, armRx: -24, armRz: 6, armRElbow: -38, armRElbowZ: 0, armLx: -30, armLz: 16, armLElbow: -52, armLElbowZ: -10, itemRot: -6 } },
      { t: 0.22, pose: { headX: 18, lean: 8, armRx: -23, armRz: 6, armRElbow: -36, armRElbowZ: 0, armLx: -35, armLz: 15, armLElbow: -60, armLElbowZ: -8, bob: -0.3, itemRot: 2 } },
      { t: 0.45, pose: { headX: 12, lean: 3, armRx: -25, armRz: 6, armRElbow: -39, armRElbowZ: 0, armLx: -25, armLz: 18, armLElbow: -45, armLElbowZ: -13, bob: 0.2, itemRot: 6 } },
      { t: 0.68, pose: { headX: 19, lean: 9, armRx: -23, armRz: 6, armRElbow: -36, armRElbowZ: 0, armLx: -34, armLz: 14, armLElbow: -58, armLElbowZ: -7, bob: -0.4, itemRot: -2 } },
      { t: 0.88, pose: { headX: 15, lean: 5, armRx: -24, armRz: 6, armRElbow: -37, armRElbowZ: 0, armLx: -28, armLz: 17, armLElbow: -49, armLElbowZ: -11, itemRot: -8 } },
      { t: 1, pose: { headX: 14, lean: 4, armRx: -24, armRz: 6, armRElbow: -38, armRElbowZ: 0, armLx: -30, armLz: 16, armLElbow: -52, armLElbowZ: -10, itemRot: -6 } },
    ],
  },
  work_bookshelf: {
    cycleMs: 1600,
    keys: [
      // 右手托书在胸前，左手翻页，头左右扫过书页。
      { t: 0, pose: { headX: 14, headY: -6, lean: 4, armRx: -28, armRz: 6, armRElbow: -36, armRElbowZ: 0, armLx: -28, armLz: 14, armLElbow: -44, armLElbowZ: -8, itemRot: -4 } },
      { t: 0.26, pose: { headX: 17, headY: 4, lean: 7, armRx: -27, armRz: 6, armRElbow: -34, armRElbowZ: 0, armLx: -22, armLz: 12, armLElbow: -34, armLElbowZ: -5, bob: 0.1, itemRot: 6 } },
      { t: 0.5, pose: { headX: 12, headY: -2, lean: 3, armRx: -29, armRz: 6, armRElbow: -37, armRElbowZ: 0, armLx: -34, armLz: 16, armLElbow: -52, armLElbowZ: -11, bob: -0.1, itemRot: -8 } },
      { t: 0.74, pose: { headX: 16, headY: 3, lean: 6, armRx: -28, armRz: 6, armRElbow: -35, armRElbowZ: 0, armLx: -24, armLz: 12, armLElbow: -37, armLElbowZ: -6, itemRot: 4 } },
      { t: 1, pose: { headX: 14, headY: -6, lean: 4, armRx: -28, armRz: 6, armRElbow: -36, armRElbowZ: 0, armLx: -28, armLz: 14, armLElbow: -44, armLElbowZ: -8, itemRot: -4 } },
    ],
  },
  work_brewing: {
    cycleMs: 1400,
    keys: [
      // 右手在胸侧端着药水轻轻打圈，左手在下方虚托；低头观察瓶内颜色，不举到嘴边。
      { t: 0, pose: { lean: 4, headX: 15, armRx: -24, armRz: 16, armRElbow: -36, armRElbowZ: 0, armLx: -26, armLz: 12, armLElbow: -44, armLElbowZ: -10, itemRot: -8 } },
      { t: 0.2, pose: { lean: 6, headX: 18, armRx: -27, armRz: 20, armRElbow: -40, armRElbowZ: 0, armLx: -26, armLz: 12, armLElbow: -44, armLElbowZ: -10, bob: 0.2, itemRot: 8 } },
      { t: 0.42, pose: { lean: 3, headX: 13, armRx: -22, armRz: 13, armRElbow: -32, armRElbowZ: 0, armLx: -26, armLz: 12, armLElbow: -44, armLElbowZ: -10, bob: -0.2, itemRot: 14 } },
      { t: 0.64, pose: { lean: 6, headX: 18, armRx: -27, armRz: 19, armRElbow: -40, armRElbowZ: 0, armLx: -26, armLz: 12, armLElbow: -44, armLElbowZ: -10, bob: 0.2, itemRot: -4 } },
      { t: 0.84, pose: { lean: 4, headX: 15, armRx: -25, armRz: 16, armRElbow: -37, armRElbowZ: 0, armLx: -26, armLz: 12, armLElbow: -44, armLElbowZ: -10, itemRot: -10 } },
      { t: 1, pose: { lean: 4, headX: 15, armRx: -24, armRz: 16, armRElbow: -36, armRElbowZ: 0, armLx: -26, armLz: 12, armLElbow: -44, armLElbowZ: -10, itemRot: -8 } },
    ],
  },
  work_loom: {
    cycleMs: 900,
    keys: [
      // 双手在胸腹之间来回推送线团：右手持线向左递，左手接住再推回，头随线团左右看。
      { t: 0, pose: { lean: 5, headX: 13, headY: -3, armRx: -24, armRz: -4, armRElbow: -40, armRElbowZ: 6, armLx: -24, armLz: 6, armLElbow: -40, armLElbowZ: -8, itemRot: -6 } },
      { t: 0.24, pose: { lean: 8, headX: 16, headY: 3, armRx: -26, armRz: 10, armRElbow: -42, armRElbowZ: 4, armLx: -22, armLz: 14, armLElbow: -34, armLElbowZ: -12, bob: -0.3, itemRot: 10 } },
      { t: 0.5, pose: { lean: 5, headX: 13, headY: -3, armRx: -22, armRz: -8, armRElbow: -36, armRElbowZ: 8, armLx: -26, armLz: 4, armLElbow: -44, armLElbowZ: -6, bob: 0.1, itemRot: -12 } },
      { t: 0.74, pose: { lean: 8, headX: 16, headY: 3, armRx: -22, armRz: 8, armRElbow: -34, armRElbowZ: 4, armLx: -24, armLz: 12, armLElbow: -38, armLElbowZ: -10, bob: -0.3, itemRot: 8 } },
      { t: 1, pose: { lean: 5, headX: 13, headY: -3, armRx: -24, armRz: -4, armRElbow: -40, armRElbowZ: 6, armLx: -24, armLz: 6, armLElbow: -40, armLElbowZ: -8, itemRot: -6 } },
    ],
  },
  work_campfire: {
    cycleMs: 1500,
    keys: [
      // 微弯腰，右手握木棍在身侧前方戳火堆，左手扶在左膝上；木棍不挡身体也不消失。
      { t: 0, pose: { lean: 14, headX: 20, legKnee: 8, legSpread: 4, armRx: -36, armRz: 20, armRElbow: -26, armRElbowZ: 0, armLx: -20, armLz: -8, armLElbow: -40, armLElbowZ: 4, itemRot: 62 } },
      { t: 0.24, pose: { lean: 20, headX: 26, legKnee: 11, legSpread: 4, armRx: -48, armRz: 18, armRElbow: -8, armRElbowZ: 0, armLx: -20, armLz: -8, armLElbow: -40, armLElbowZ: 4, bob: -1.0, itemRot: 72 } },
      { t: 0.46, pose: { lean: 15, headX: 21, legKnee: 8, legSpread: 4, armRx: -38, armRz: 20, armRElbow: -22, armRElbowZ: 0, armLx: -20, armLz: -8, armLElbow: -40, armLElbowZ: 4, bob: -0.3, itemRot: 58 } },
      { t: 0.68, pose: { lean: 19, headX: 25, legKnee: 10, legSpread: 4, armRx: -45, armRz: 18, armRElbow: -12, armRElbowZ: 0, armLx: -20, armLz: -8, armLElbow: -40, armLElbowZ: 4, bob: -0.8, itemRot: 68 } },
      { t: 0.86, pose: { lean: 15, headX: 21, legKnee: 8, legSpread: 4, armRx: -38, armRz: 20, armRElbow: -23, armRElbowZ: 0, armLx: -20, armLz: -8, armLElbow: -40, armLElbowZ: 4, itemRot: 64 } },
      { t: 1, pose: { lean: 14, headX: 20, legKnee: 8, legSpread: 4, armRx: -36, armRz: 20, armRElbow: -26, armRElbowZ: 0, armLx: -20, armLz: -8, armLElbow: -40, armLElbowZ: 4, itemRot: 62 } },
    ],
  },
  // 待机：手臂保持原版完全伸直（肘部 0°），外展摆动与持物前抬 18° 由 update() 按原版 HumanoidModel 公式叠加。
  idle: {
    cycleMs: 3600,
    keys: [
      { t: 0, pose: { bob: 0, breathe: 0 } },
      { t: 0.28, pose: { bob: 0.2, breathe: 1, headX: 1.5 } },
      { t: 0.55, pose: { bob: 0.45, breathe: 1.35, headX: 3, headY: 1.5 } },
      { t: 0.8, pose: { bob: 0.1, breathe: 0.4, headX: 0.5 } },
      { t: 1, pose: { bob: 0, breathe: 0 } },
    ],
  },
  // 抱起宠物：弯腰 → 双手前伸 → 合拢到胸前 → 起身。收尾姿态与 carry 对齐。
  pickup: {
    cycleMs: 1500,
    keys: [
      { t: 0, pose: { lean: 2, headX: 6, armLx: -3, armRx: -3, legKnee: 2, armLz: 2, armRz: -2 } },
      { t: 0.22, pose: { lean: 14, headX: 18, bob: -1.6, legKnee: 40, armRx: -50, armRz: 10, armRElbow: -18, armLx: -50, armLz: 10, armLElbow: -18 } },
      { t: 0.46, pose: { lean: 26, headX: 28, bob: -3.4, legKnee: 62, armRx: -66, armRz: 12, armRElbow: -10, armLx: -66, armLz: 12, armLElbow: -10 } },
      { t: 0.68, pose: { lean: 12, headX: 12, bob: -1.4, legKnee: 32, armRx: -64, armRz: 21, armRElbow: -58, armLx: -64, armLz: 21, armLElbow: -58 } },
      { t: 0.86, pose: { lean: 4, headX: 5, bob: -0.2, legKnee: 4, armRx: -62, armRz: 19, armRElbow: -52, armLx: -62, armLz: 19, armLElbow: -52 } },
      { t: 1, pose: { lean: 3, headX: 3, armRx: -62, armRz: 19, armRElbow: -52, armRElbowZ: 6, armLx: -62, armLz: 19, armLElbow: -52, armLElbowZ: 6, legKnee: 2 } },
    ],
  },
  // 放下宠物：弯腰 → 双臂向前展开 → 松手 → 起身。
  putdown: {
    cycleMs: 1300,
    keys: [
      { t: 0, pose: { lean: 3, headX: 3, armRx: -62, armRz: 19, armRElbow: -52, armLx: -62, armLz: 19, armLElbow: -52, legKnee: 2 } },
      { t: 0.24, pose: { lean: 16, headX: 16, bob: -1.8, legKnee: 38, armRx: -70, armRz: 20, armRElbow: -30, armLx: -70, armLz: 20, armLElbow: -30 } },
      { t: 0.5, pose: { lean: 28, headX: 26, bob: -3.6, legKnee: 60, armRx: -76, armRz: -4, armRElbow: -4, armLx: -76, armLz: -4, armLElbow: -4 } },
      { t: 0.72, pose: { lean: 20, headX: 20, bob: -2.4, legKnee: 44, armRx: -58, armRz: 2, armRElbow: -6, armLx: -58, armLz: 2, armLElbow: -6 } },
      { t: 1, pose: { lean: 1, headX: 6, armRx: -4, armLx: -3, legKnee: 2 } },
    ],
  },
  // 抱在怀里：双臂环在胸前，轻微呼吸；宠物由前景层单独渲染。
  carry: {
    cycleMs: 3200,
    keys: [
      { t: 0, pose: { lean: 3, headX: 3, armRx: -18, armRz: 6, armRElbow: -82, armRElbowZ: 8, armLx: -18, armLz: 6, armLElbow: -82, armLElbowZ: 8, legKnee: 2 } },
      { t: 0.5, pose: { lean: 4, headX: 5, bob: -0.24, armRx: -20, armRz: 7, armRElbow: -85, armRElbowZ: 8, armLx: -20, armLz: 7, armLElbow: -85, armLElbowZ: 8, legKnee: 3 } },
      { t: 1, pose: { lean: 3, headX: 3, armRx: -18, armRz: 6, armRElbow: -82, armRElbowZ: 8, armLx: -18, armLz: 6, armLElbow: -82, armLElbowZ: 8, legKnee: 2 } },
    ],
  },
  // 抱着走：手臂不摆，只交替迈腿，避免宠物在怀里上下晃。
  carry_walk: {
    cycleMs: 560,
    keys: [
      { t: 0, pose: { lean: 4, headX: 4, legLx: -20, legRx: 20, legKnee: 4, armRx: -18, armRz: 6, armRElbow: -82, armLx: -18, armLz: 6, armLElbow: -82, bob: 0 } },
      { t: 0.25, pose: { lean: 5, headX: 5, legLx: 0, legRx: 0, legKnee: 10, armRx: -18, armRz: 6, armRElbow: -82, armLx: -18, armLz: 6, armLElbow: -82, bob: -0.6 } },
      { t: 0.5, pose: { lean: 4, headX: 4, legLx: 20, legRx: -20, legKnee: 4, armRx: -18, armRz: 6, armRElbow: -82, armLx: -18, armLz: 6, armLElbow: -82, bob: 0 } },
      { t: 0.75, pose: { lean: 5, headX: 5, legLx: 0, legRx: 0, legKnee: 10, armRx: -18, armRz: 6, armRElbow: -82, armLx: -18, armLz: 6, armLElbow: -82, bob: -0.6 } },
      { t: 1, pose: { lean: 4, headX: 4, legLx: -20, legRx: 20, legKnee: 4, armRx: -18, armRz: 6, armRElbow: -82, armLx: -18, armLz: 6, armLElbow: -82, bob: 0 } },
    ],
  },
  // 喂食：半蹲、右手把食物递到宠物嘴边；食物仍显示在手里。
  feed_pet: {
    cycleMs: 1500,
    keys: [
      { t: 0, pose: { lean: 2, headX: 5, armLx: -3, armRx: -4, legKnee: 2 } },
      { t: 0.2, pose: { lean: 10, headX: 16, bob: -1.2, legKnee: 26, armRx: -46, armRz: 12, armRElbow: -14, armLx: -6, armLz: 2, armLElbow: -6 } },
      { t: 0.42, pose: { lean: 16, headX: 22, bob: -2.2, legKnee: 40, armRx: -54, armRz: 10, armRElbow: -16, armLx: -6, armLz: 2, armLElbow: -6 } },
      { t: 0.7, pose: { lean: 14, headX: 20, bob: -2.0, legKnee: 36, armRx: -50, armRz: 11, armRElbow: -14, armLx: -6, armLz: 2, armLElbow: -6 } },
      { t: 0.88, pose: { lean: 7, headX: 10, bob: -0.8, legKnee: 16, armRx: -30, armRz: 8, armRElbow: -10, armLx: -4, armLz: 2, armLElbow: -5 } },
      { t: 1, pose: { lean: 2, headX: 5, armLx: -3, armRx: -4, legKnee: 2 } },
    ],
  },
  // 摸头/撸下巴：蹲下，右手伸到宠物头顶来回抚两下。
  pet_head: {
    cycleMs: 1600,
    keys: [
      { t: 0, pose: { lean: 2, headX: 5, armLx: -3, armRx: -4, legKnee: 2 } },
      { t: 0.18, pose: { lean: 12, headX: 18, bob: -1.4, legKnee: 30, armRx: -24, armRz: 8, armRElbow: -10, armLx: -6, armLz: 2, armLElbow: -6 } },
      { t: 0.34, pose: { lean: 18, headX: 24, bob: -2.4, legKnee: 46, armRx: -46, armRz: 10, armRElbow: -30, armLx: -8, armLz: 2, armLElbow: -8 } },
      { t: 0.5, pose: { lean: 17, headX: 23, bob: -2.3, legKnee: 44, armRx: -42, armRz: 10, armRElbow: -24, armLx: -8, armLz: 2, armLElbow: -8 } },
      { t: 0.66, pose: { lean: 18, headX: 24, bob: -2.4, legKnee: 46, armRx: -46, armRz: 10, armRElbow: -30, armLx: -8, armLz: 2, armLElbow: -8 } },
      { t: 0.8, pose: { lean: 10, headX: 16, bob: -1.2, legKnee: 26, armRx: -28, armRz: 7, armRElbow: -12, armLx: -5, armLz: 2, armLElbow: -5 } },
      { t: 1, pose: { lean: 2, headX: 5, armLx: -3, armRx: -4, legKnee: 2 } },
    ],
  },
  // 猫坐在肩上：站直，手自然下垂，只留呼吸和轻微侧头。
  shoulder: {
    cycleMs: 3200,
    keys: [
      { t: 0, pose: { lean: 1, headX: 2, headY: 22, armLx: -3, armRx: -4, legKnee: 2 } },
      { t: 0.5, pose: { lean: 2, headX: 3, headY: 26, bob: -0.2, armLx: -4, armRx: -5, legKnee: 3 } },
      { t: 1, pose: { lean: 1, headX: 2, headY: 22, armLx: -3, armRx: -4, legKnee: 2 } },
    ],
  },
  blink: { cycleMs: 460, keys: [{ t: 0, pose: {} }, { t: 1, pose: {} }] },
  drag: {
    cycleMs: 900,
    keys: [
      { t: 0, pose: { bob: -1.2, lean: -5, roll: -2, armLz: -16, armRz: 18, armLElbow: -4, armRElbow: -4, legLx: -6, legRx: 6, legLz: 7, legRz: 5, legKnee: 10, legSpread: 2, headX: -4, headY: 4 } },
      { t: 0.33, pose: { bob: 0.1, lean: -2, roll: 1, armLz: -22, armRz: 24, armLElbow: -8, armRElbow: -8, legLx: 5, legRx: -4, legLz: -5, legRz: -7, legKnee: 16, legSpread: 3, headX: 2, headY: -3 } },
      { t: 0.66, pose: { bob: -1.4, lean: -6, roll: 2, armLz: -12, armRz: 14, armLElbow: -2, armRElbow: -2, legLx: -3, legRx: 4, legLz: 5, legRz: 3, legKnee: 8, legSpread: 2, headX: -6, headY: 2 } },
      { t: 1, pose: { bob: -1.2, lean: -5, roll: -2, armLz: -16, armRz: 18, armLElbow: -4, armRElbow: -4, legLx: -6, legRx: 6, legLz: 7, legRz: 5, legKnee: 10, legSpread: 2, headX: -4, headY: 4 } },
    ],
  },
  happy: {
    cycleMs: 1200,
    keys: [
      { t: 0, pose: {} },
      // 右腿向外踢起用负 legRz（模型右腿在 -X，向外是 -z），正值会向内插进左腿。
      { t: 0.16, pose: { bob: -1.4, armLz: 8, armRz: 35, armLElbow: -4, armRElbow: -8, legRz: -8, breathe: -1 } },
      { t: 0.42, pose: { bob: 2.6, armLz: 8, armRz: 100, armLElbow: -4, armRElbow: -12, legRz: -22, headX: -7, breathe: 2 } },
      { t: 0.62, pose: { bob: 2.2, armLz: 6, armRz: 110, armLElbow: -4, armRElbow: -6, legRz: -18, headX: -5, headY: 4 } },
      { t: 0.82, pose: { bob: 0.2, armLz: 4, armRz: 40, armLElbow: -3, armRElbow: -4, legRz: -6 } },
      { t: 1, pose: {} },
    ],
  },
  notify: {
    cycleMs: 1500,
    keys: [
      // 举右手提醒：armRz 必须为正才是向外上方抬；负值会把手臂折到胸前、横穿身体。
      { t: 0, pose: {} },
      { t: 0.16, pose: { bob: 0.5, armRz: 118, armRx: -18, armRElbow: -28, headX: -6, headY: -8 } },
      { t: 0.3, pose: { bob: 0.7, armRz: 96, armRx: -12, armRElbow: -18, headX: -4, headY: -4 } },
      { t: 0.45, pose: { bob: 0.6, armRz: 124, armRx: -22, armRElbow: -32, headX: -7, headY: -10 } },
      { t: 0.62, pose: { bob: 0.5, armRz: 100, armRx: -14, armRElbow: -20, headX: -5, headY: -4 } },
      { t: 0.84, pose: { bob: 0.1, armRz: 40, armRElbow: -8, headY: -1 } },
      { t: 1, pose: {} },
    ],
  },
  peek: {
    cycleMs: 1500,
    keys: [
      { t: 0, pose: {} },
      { t: 0.28, pose: { headY: 16, headX: 2, lean: 6, armLz: 22, bob: -0.2 } },
      { t: 0.52, pose: { headY: 21, headX: 3, lean: 8, armLz: 24, bob: -0.1 } },
      { t: 0.72, pose: { headY: 12, headX: 1, lean: 4, armLz: 12 } },
      { t: 0.88, pose: { headY: 4, lean: 1, armLz: 4 } },
      { t: 1, pose: {} },
    ],
  },
  // 挖矿 / 放置：不再自编“抬臂+转物品”关键帧，姿态完全交给原版 HumanoidModel.setupAttackAnimation
  // （attackTime 0→1 的一次挥臂：身体拧转、攻击臂从后上方抡到身前下方，物品只随手臂走，不额外转）。
  // 这里只保留周期与「放置到 68% 时方块离手」的 itemOverride 节点。
  mine: {
    cycleMs: 300,
    keys: [{ t: 0, pose: {} }],
  },
  place: {
    cycleMs: 300,
    // poseAt 的 itemOverride 取自区间起点键（或终点键显式覆写）：68% 之后方块才离手。
    keys: [
      { t: 0, pose: {} },
      { t: 0.68, pose: {} },
      { t: 0.84, pose: { itemOverride: null } },
      { t: 1, pose: { itemOverride: null } },
    ],
  },
  // 进食：原版第三人称没有专门的“举到嘴边”动作（ArmPose.ITEM 只是平持在身前），
  // 桌宠里看不到吃的感觉，所以自编「右手把食物举到嘴边 + 头部点头咬合」关键帧。
  // 周期 600ms = 一口；进食总时长 1800ms 时正好循环 3 口（v2.1.14）。
  eat: {
    cycleMs: 600,
    keys: [
      { t: 0, pose: { armRx: -52, armRz: 0, armRElbow: -70, headX: 4, headY: -4, bob: -0.1 } },
      { t: 0.15, pose: { armRx: -54, armRz: -1, armRElbow: -76, headX: 8, headY: -5, bob: -0.22 } },
      { t: 0.32, pose: { armRx: -56, armRz: -2, armRElbow: -80, headX: 16, headY: -6, bob: -0.4 } },
      { t: 0.5, pose: { armRx: -54, armRz: -1, armRElbow: -76, headX: 8, headY: -5, bob: -0.2 } },
      { t: 0.68, pose: { armRx: -53, armRz: 0, armRElbow: -73, headX: 5, headY: -4, bob: -0.12 } },
      { t: 0.84, pose: { armRx: -52, armRz: 0, armRElbow: -70, headX: 3, headY: -4, bob: -0.08 } },
      { t: 1, pose: { armRx: -52, armRz: 0, armRElbow: -70, headX: 4, headY: -4, bob: -0.1 } },
    ],
  },
  // 喝药：右手把药水举到嘴边、头略仰起吞咽；周期 750ms = 一口，1500ms 正好循环 2 口。
  drink: {
    cycleMs: 750,
    keys: [
      { t: 0, pose: { armRx: -52, armRz: 0, armRElbow: -70, headX: -3, headY: -4, lean: -1 } },
      { t: 0.22, pose: { armRx: -60, armRz: -2, armRElbow: -84, headX: -12, headY: -5, lean: -2.5, bob: 0.15 } },
      { t: 0.5, pose: { armRx: -64, armRz: -3, armRElbow: -90, headX: -18, headY: -5, lean: -3.5, bob: 0.2 } },
      { t: 0.72, pose: { armRx: -58, armRz: -1, armRElbow: -80, headX: -9, headY: -4, lean: -2, bob: 0.1 } },
      { t: 1, pose: { armRx: -52, armRz: 0, armRElbow: -70, headX: -3, headY: -4, lean: -1 } },
    ],
  },
  hurt: {
    cycleMs: 900,
    keys: [
      { t: 0, pose: {} },
      { t: 0.12, pose: { lean: -16, roll: -6, headX: -14, armLz: 42, armRz: -22, armLElbow: -30, armRElbow: -12, legLx: -8, legRz: -5 } },
      { t: 0.3, pose: { lean: -10, roll: -3, headX: -9, armLz: 24, armRz: -12, armLElbow: -18, armRElbow: -6, legLx: -4 } },
      { t: 0.62, pose: { lean: -2, roll: 0, headX: -1, armLz: 8, armRz: -3 } },
      { t: 1, pose: {} },
    ],
  },
  die: {
    cycleMs: 1800,
    keys: [
      { t: 0, pose: {} },
      { t: 0.2, pose: { lean: -18, roll: -14, headX: -18, armLz: 75, armRz: -40, legLx: -6 } },
      { t: 0.55, pose: { lean: -8, roll: -82, headX: -22, armLz: 100, armRz: -55, legLx: -3, bob: -4 } },
      { t: 0.82, pose: { lean: -4, roll: -90, headX: -20, armLz: 95, armRz: -48, legLx: -2, bob: -5.5 } },
      { t: 1, pose: { lean: -4, roll: -90, headX: -20, armLz: 95, armRz: -48, legLx: -2, bob: -5.5 } },
    ],
  },
  respawn: {
    cycleMs: 900,
    keys: [
      { t: 0, pose: { roll: -90, lean: -4, headX: -20, armLz: 95, armRz: -48, legLx: -2, bob: -5.5 } },
      { t: 0.45, pose: { roll: -20, lean: -10, headX: -12, armLz: 30, armRz: -16, legLx: 4, bob: -1.5 } },
      { t: 0.75, pose: { roll: 4, lean: 2, headX: 2, armLz: 6, armRz: -3 } },
      { t: 1, pose: {} },
    ],
  },
  sleep: {
    cycleMs: 5200,
    keys: [
      // 正 88° 让头顶朝向床的白色枕头一侧，脚落在红色床尾；
      // 负角度会把头压到红被上，和原版床的头尾方向相反。
      { t: 0, pose: { roll: 88, lean: -2, headX: -12, armLz: 22, armRz: -10, armLElbow: -10, armRElbow: -6, legLx: 3, bob: -5 } },
      { t: 0.5, pose: { roll: 90, lean: -2, headX: -13, armLz: 24, armRz: -11, armLElbow: -12, armRElbow: -7, legLx: 4, bob: -5.6, breathe: 1.2 } },
      { t: 1, pose: { roll: 88, lean: -2, headX: -12, armLz: 22, armRz: -10, armLElbow: -10, armRElbow: -6, legLx: 3, bob: -5 } },
    ],
  },
  wake: {
    cycleMs: 1200,
    keys: [
      { t: 0, pose: { roll: 88, headX: -12, armLz: 22, armRz: -10, legLx: 3, bob: -5 } },
      { t: 0.3, pose: { roll: 55, headX: -6, armLz: 18, armRz: -8, legLx: 2, bob: -3 } },
      { t: 0.58, pose: { roll: 12, headX: 4, armLz: 26, armLElbow: -20, armRz: -12, bob: -0.5 } },
      { t: 0.8, pose: { roll: 0, headX: 0, armLz: 12, armLElbow: -6, armRz: -4, breathe: 1 } },
      { t: 1, pose: {} },
    ],
  },
  ignite: {
    cycleMs: 1200,
    keys: [
      { t: 0, pose: { armRx: -20, armRz: -5, armRElbow: -12 } },
      { t: 0.2, pose: { armRx: -58, armRz: 10, armRElbow: -28, lean: 4 } },
      { t: 0.42, pose: { armRx: -78, armRz: 14, armRElbow: -40, lean: 14, headX: 10 } },
      { t: 0.58, pose: { armRx: -70, armRz: 12, armRElbow: -34, lean: 8, headX: 6 } },
      { t: 0.78, pose: { armRx: -28, armRz: 4, armRElbow: -16, lean: 2 } },
      { t: 1, pose: {} },
    ],
  },
  // 游泳：站立前倾的自由泳划水 + 打腿。双臂交替做“前伸入水 → 抱水下拉 → 侧推 → 提肘回臂”，
  // 左右相差半个周期；双腿交替前后打水，头部上半程向右换气、下半程回正偏左。
  // 旧版 armLx/armRx 用了正值把双臂甩到身后，lean 也只剩 10°，看起来像背手站着。
  swim: {
    cycleMs: 1400,
    keys: [
      { t: 0, pose: { lean: 48, headX: -18, headY: 7, roll: 3, bob: 0.3, armRx: -168, armRz: 14, armRElbow: -8, armLx: 30, armLz: -24, armLElbow: -18, legLx: -26, legRx: 22, legKnee: 6, legSpread: 3 } },
      { t: 0.125, pose: { lean: 48, headX: -16, headY: 4, roll: 1, bob: 0.9, armRx: -128, armRz: 34, armRElbow: -32, armLx: -40, armLz: -42, armLElbow: -58, legLx: 20, legRx: -24, legKnee: 10, legSpread: 3 } },
      { t: 0.25, pose: { lean: 50, headX: -18, headY: 0, roll: -1, bob: 0.6, armRx: -84, armRz: 44, armRElbow: -22, armLx: -106, armLz: -36, armLElbow: -72, legLx: -24, legRx: 18, legKnee: 6, legSpread: 3 } },
      { t: 0.375, pose: { lean: 48, headX: -16, headY: -4, roll: -3, bob: 0.1, armRx: -8, armRz: 30, armRElbow: -12, armLx: -160, armLz: -16, armLElbow: -24, legLx: 20, legRx: -24, legKnee: 10, legSpread: 3 } },
      { t: 0.5, pose: { lean: 48, headX: -18, headY: -7, roll: -3, bob: 0.3, armRx: 30, armRz: 24, armRElbow: -18, armLx: -168, armLz: -14, armLElbow: -8, legLx: 22, legRx: -26, legKnee: 6, legSpread: 3 } },
      { t: 0.625, pose: { lean: 48, headX: -16, headY: -4, roll: -1, bob: 0.9, armRx: -40, armRz: 42, armRElbow: -58, armLx: -128, armLz: -34, armLElbow: -32, legLx: -24, legRx: 20, legKnee: 10, legSpread: 3 } },
      { t: 0.75, pose: { lean: 50, headX: -18, headY: 0, roll: 1, bob: 0.6, armRx: -106, armRz: 36, armRElbow: -72, armLx: -84, armLz: -44, armLElbow: -22, legLx: 20, legRx: -24, legKnee: 6, legSpread: 3 } },
      { t: 0.875, pose: { lean: 48, headX: -16, headY: 4, roll: 3, bob: 0.1, armRx: -160, armRz: 16, armRElbow: -24, armLx: -8, armLz: -30, armLElbow: -12, legLx: -24, legRx: 20, legKnee: 10, legSpread: 3 } },
      { t: 1, pose: { lean: 48, headX: -18, headY: 7, roll: 3, bob: 0.3, armRx: -168, armRz: 14, armRElbow: -8, armLx: 30, armLz: -24, armLElbow: -18, legLx: -26, legRx: 22, legKnee: 6, legSpread: 3 } },
    ],
  },
  wave: {
    cycleMs: 1500,
    keys: [
      { t: 0, pose: { armRz: -18, armRx: -6, armRElbow: -4 } },
      { t: 0.18, pose: { armRz: 96, armRx: -6, armRElbow: -6, headY: -5, bob: 0.3 } },
      { t: 0.35, pose: { armRz: 112, armRx: -6, armRElbow: -10, headY: 4, bob: 0.5 } },
      { t: 0.52, pose: { armRz: 98, armRx: -6, armRElbow: -6, headY: -3, bob: 0.2 } },
      { t: 0.69, pose: { armRz: 112, armRx: -6, armRElbow: -10, headY: 4, bob: 0.5 } },
      { t: 0.86, pose: { armRz: 70, armRx: -6, armRElbow: -4, headY: 0 } },
      { t: 1, pose: { armRz: -18, armRx: -6, armRElbow: -4 } },
    ],
  },
  // 盘腿坐地：大腿朝前外展、膝盖弯曲（legKnee 为正才是小腿向后/向下折的生理方向），
  // 小腿横在身前地面交叉，双手搭在腿上。旧版 legKnee -168 把小腿反折朝天、腿向两侧摊成 W 形。
  sit: {
    cycleMs: 8000,
    keys: [
      { t: 0, pose: {} },
      { t: 0.14, pose: { bob: -8.8, lean: 5, headX: 4, legSpread: 37.8, legLx: -100, legLy: 27.3, legKnee: 149.9, kneeLz: -40, legRx: -100, legRy: -28.2, kneeRz: 39.9, armLx: -10, armLz: 10.9, armLElbow: -30, armLElbowZ: 12.8, armRx: -10, armRz: -10.9, armRElbow: -30, armRElbowZ: -12.8 } },
      { t: 0.38, pose: { bob: -9, lean: 5, headX: 5, headZ: 2, breathe: 1.2, legSpread: 37.8, legLx: -100, legLy: 27.3, legKnee: 149.9, kneeLz: -40, legRx: -100, legRy: -28.2, kneeRz: 39.9, armLx: -10, armLz: 10.9, armLElbow: -30, armLElbowZ: 12.8, armRx: -10, armRz: -10.9, armRElbow: -30, armRElbowZ: -12.8 } },
      { t: 0.72, pose: { bob: -8.8, lean: 5, headX: 4, headZ: -2, breathe: 0.5, legSpread: 37.8, legLx: -100, legLy: 27.3, legKnee: 149.9, kneeLz: -40, legRx: -100, legRy: -28.2, kneeRz: 39.9, armLx: -10, armLz: 10.9, armLElbow: -30, armLElbowZ: 12.8, armRx: -10, armRz: -10.9, armRElbow: -30, armRElbowZ: -12.8 } },
      { t: 0.9, pose: { bob: -8.9, lean: 5, headX: 4, legSpread: 37.8, legLx: -100, legLy: 27.3, legKnee: 149.9, kneeLz: -40, legRx: -100, legRy: -28.2, kneeRz: 39.9, armLx: -10, armLz: 10.9, armLElbow: -30, armLElbowZ: 12.8, armRx: -10, armRz: -10.9, armRElbow: -30, armRElbowZ: -12.8 } },
      { t: 1, pose: {} },
    ],
  },
  // 坐在窗口上沿：和盘腿坐姿同一套动作，只是脚底贴在别人窗口的顶边上。
  // 坐在窗口上沿：屁股压在这条沿上，大腿朝镜头前伸、膝盖弯曲，小腿垂到窗口外面。
  // 一直坐着，所以整圈都保持同一个姿态，只在呼吸幅度上起伏，不能在中途回到站姿。
  sit_edge: {
    cycleMs: 8000,
    keys: [
      { t: 0, pose: { bob: 0, lean: 4, legLx: -72, legRx: -72, legKnee: 78, legSpread: 3, kneeLz: 6, kneeRz: -6, armLx: -16, armRx: -16, armLz: -8, armRz: 8, armLElbow: -20, armRElbow: -20, headX: 3 } },
      { t: 0.5, pose: { bob: -0.6, lean: 5, legLx: -70, legRx: -72, legKnee: 80, legSpread: 3, kneeLz: 6, kneeRz: -6, armLx: -17, armRx: -17, armLz: -8, armRz: 8, armLElbow: -21, armRElbow: -21, headX: 3, breathe: 1.2 } },
      { t: 1, pose: { bob: 0, lean: 4, legLx: -72, legRx: -72, legKnee: 78, legSpread: 3, kneeLz: 6, kneeRz: -6, armLx: -16, armRx: -16, armLz: -8, armRz: 8, armLElbow: -20, armRElbow: -20, headX: 3 } },
    ],
  },
  // 从窗口上沿掉下去：双腿分开找落点，两臂向外张开保持平衡。
  fall: {
    cycleMs: 620,
    keys: [
      { t: 0, pose: { lean: 5, headX: 6, armLx: -26, armLz: -46, armRx: -26, armRz: 46, armLElbow: -14, armRElbow: -14, legLx: -8, legRx: 8, legKnee: 12 } },
      { t: 0.5, pose: { lean: 2, headX: 3, bob: -0.8, armLx: -32, armLz: -58, armRx: -32, armRz: 58, armLElbow: -18, armRElbow: -18, legLx: 8, legRx: -8, legKnee: 18 } },
      { t: 1, pose: { lean: 5, headX: 6, armLx: -26, armLz: -46, armRx: -26, armRz: 46, armLElbow: -14, armRElbow: -14, legLx: -8, legRx: 8, legKnee: 12 } },
    ],
  },
  // 落地缓冲：屈膝、身体前倾，再一口气站直。
  land: {
    cycleMs: 420,
    keys: [
      { t: 0, pose: { bob: -6.2, lean: 16, headX: 12, legKnee: 66, legSpread: 24, armLx: -32, armLz: -20, armRx: -32, armRz: 20, armLElbow: -18, armRElbow: -18 } },
      { t: 0.55, pose: { bob: -3.6, lean: 9, headX: 7, legKnee: 38, legSpread: 14, armLx: -18, armLz: -12, armRx: -18, armRz: 12, armLElbow: -8, armRElbow: -8 } },
      { t: 1, pose: { bob: -0.3, lean: 2, headX: 2, legKnee: 4 } },
    ],
  },
  // 蓄力重拳：先收拳摆架势（左手护脸、右拳收在胸前、后仰屈膝），再右拳沿正前方直拳打出（armRx≈-90 伸直），
  // 随后收拳回架再放下。旧版用 armRz 82 横抡，手臂被抬成侧平举（T 形侧伸），不是向前出拳。
  heavy_punch: {
    cycleMs: 1500,
    keys: [
      { t: 0, pose: {} },
      { t: 0.16, pose: { lean: -8, headX: -5, bob: -1.4, legKnee: 9, legSpread: 4, armLx: -71, armLz: 19, armLElbow: -78.3, armLElbowZ: -8.8, armRx: -30, armRz: -15, armRElbow: -70.3, armRElbowZ: 35 } },
      { t: 0.36, pose: { lean: -11, headX: -7, bob: -1.8, legKnee: 12, legSpread: 5, armLx: -73, armLz: 20, armLElbow: -80.3, armLElbowZ: -8.8, armRx: -34, armRz: -17, armRElbow: -76, armRElbowZ: 36 } },
      { t: 0.5, pose: { lean: 16, headX: 7, bob: -0.6, legKnee: 7, legSpread: 4, armLx: -71, armLz: 19, armLElbow: -78.3, armLElbowZ: -8.8, armRx: -90.9, armRz: -29, armRElbow: 0, armRElbowZ: 1.3 } },
      { t: 0.58, pose: { lean: 15, headX: 6, bob: -0.7, legKnee: 7, legSpread: 4, armLx: -71, armLz: 19, armLElbow: -78.3, armLElbowZ: -8.8, armRx: -88, armRz: -28, armRElbow: -4, armRElbowZ: 2 } },
      { t: 0.72, pose: { lean: 9, headX: 4, bob: -0.8, legKnee: 8, legSpread: 4, armLx: -71, armLz: 19, armLElbow: -78.3, armLElbowZ: -8.8, armRx: -76.5, armRz: -34, armRElbow: -15, armRElbowZ: 13.5 } },
      { t: 0.88, pose: { lean: 3, headX: 1, bob: -0.2, legKnee: 3, legSpread: 1, armLx: -35, armLz: 10, armLElbow: -40, armLElbowZ: -4, armRx: -30, armRz: -12, armRElbow: -35, armRElbowZ: 10 } },
      { t: 1, pose: {} },
    ],
  },
};

function poseAt(stateId: string, cycleProgress: number): Pose {
  const definition = STATES[stateId] ?? STATES.idle!;
  const keys = definition.keys;
  let from = keys[0]!;
  let to = keys[keys.length - 1]!;
  for (let index = 0; index < keys.length - 1; index += 1) {
    if (cycleProgress >= keys[index]!.t && cycleProgress <= keys[index + 1]!.t) {
      from = keys[index]!;
      to = keys[index + 1]!;
      break;
    }
  }
  const span = to.t - from.t || 1;
  const local = smooth(Math.max(0, Math.min(1, (cycleProgress - from.t) / span)));
  const pose: Pose = { ...ZERO };
  for (const key of ['bob', 'lean', 'roll', 'headX', 'headY', 'headZ', 'armLx', 'armLy', 'armLz', 'armLElbow', 'armLElbowZ', 'armRx', 'armRy', 'armRz', 'armRElbow', 'armRElbowZ', 'legLx', 'legLy', 'legLz', 'legRx', 'legRy', 'legRz', 'legKnee', 'kneeLz', 'kneeRz', 'legSpread', 'breathe', 'itemRot'] as const) {
    pose[key] = lerp(from.pose[key] ?? 0, to.pose[key] ?? 0, local);
  }
  pose.itemOverride = Object.prototype.hasOwnProperty.call(to.pose, 'itemOverride')
    ? to.pose.itemOverride
    : from.pose.itemOverride;
  return pose;
}

/** 把角度差折回 (-180, 180]：结束「驱魔人姿势」时 headY 停在 350°+，退回 idle 的 0° 要按最短方向收尾，不能再倒转一整圈。 */
function shortestAngleDeg(delta: number): number {
  let d = delta % 360;
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return d;
}

function blendPose(from: Pose, to: Pose, t: number): Pose {
  const result: Pose = { ...ZERO };
  for (const key of ['bob', 'lean', 'roll', 'headX', 'headY', 'headZ', 'armLx', 'armLy', 'armLz', 'armLElbow', 'armLElbowZ', 'armRx', 'armRy', 'armRz', 'armRElbow', 'armRElbowZ', 'legLx', 'legLy', 'legLz', 'legRx', 'legRy', 'legRz', 'legKnee', 'kneeLz', 'kneeRz', 'legSpread', 'breathe', 'itemRot'] as const) {
    if (key === 'headY') {
      result.headY = from.headY + shortestAngleDeg(to.headY - from.headY) * t;
    } else {
      result[key] = lerp(from[key], to[key], t);
    }
  }
  result.itemOverride = t >= 0.55 ? to.itemOverride : from.itemOverride;
  return result;
}

const textureCache = new Map<string, THREE.Texture>();

function textureFor(url: string | undefined): THREE.Texture | null {
  if (!url) return null;
  const cached = textureCache.get(url);
  if (cached) return cached;
  const texture = new THREE.TextureLoader().load(url);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  textureCache.set(url, texture);
  return texture;
}

let petTextureWarmupQueued = false;

/**
 * 首屏稳定后按空闲批次预热手持物品/方块贴图，避免第一次切换物品时闪白块，
 * 同时不把几百张贴图的解码压在启动主线程上。
 */
export function preloadPetTexturesWhenIdle(): void {
  if (petTextureWarmupQueued) return;
  petTextureWarmupQueued = true;
  const pending = [...new Set([
    ...Object.values(MC_ITEM_TEXTURES),
    ...Object.values(MC_BLOCK_TEXTURES),
  ])];
  let index = 0;
  function queue(): void {
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(run, { timeout: 1200 });
    } else {
      setTimeout(() => run(), 80);
    }
  }
  function run(deadline?: { timeRemaining(): number }): void {
    let batch = 0;
    while (index < pending.length && batch < 6) {
      if (deadline && batch > 0 && deadline.timeRemaining() < 2) break;
      const url = pending[index];
      if (!url) break;
      textureFor(url);
      index += 1;
      batch += 1;
    }
    if (index < pending.length) queue();
  }
  queue();
}

function itemTexture(id: string | null | undefined): THREE.Texture | null {
  if (!id) return null;
  const def = ITEM_CATALOG[id];
  if (!def) return null;
  const texture = `${def.texture}.png`;
  return textureFor(MC_ITEM_TEXTURES[texture] ?? MC_BLOCK_TEXTURES[texture] ?? MC_SKINS[texture]);
}

function blockTexture(id: string | null | undefined, face: 'top' | 'side' | 'bottom'): THREE.Texture | null {
  if (!id) return null;
  const def = BLOCK_DEFS.find((entry) => entry.id === id);
  if (!def) return itemTexture(id);
  const path = face === 'top' ? def.top : face === 'bottom' ? def.bottom : def.side;
  return textureFor(MC_BLOCK_TEXTURES[`${path}.png`]);
}

function armorTexture(layer: string, layerNumber: 1 | 2): THREE.Texture | null {
  return textureFor(MC_SKINS[`models/armor/${layer}_layer_${layerNumber}.png`]);
}

// 原版非方块物品不是一张永远正对镜头的贴纸：它有一层很薄的体素厚度。
// 这里按原版像素轮廓挤出真实几何，正面/背面保留原贴图，侧面用相邻像素颜色，
// 手持或挥动时会像原版物品模型一样出现遮挡和厚度。
function buildItemVoxelGeometry(
  image: HTMLImageElement | HTMLCanvasElement,
  itemSize: number,
): THREE.BufferGeometry | null {
  const width = 'naturalWidth' in image ? (image.naturalWidth || image.width) : image.width;
  const height = 'naturalHeight' in image ? (image.naturalHeight || image.height) : image.height;
  if (!width || !height) return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.imageSmoothingEnabled = false;
  context.drawImage(image, 0, 0, width, height);
  let pixels: Uint8ClampedArray;
  try {
    pixels = context.getImageData(0, 0, width, height).data;
  } catch {
    return null;
  }
  const pixel = itemSize / Math.max(width, height);
  // 原版 generated/handheld 物品模型的元素厚度固定 1 个模型像素（8.5−7.5），这里的世界尺寸也就是 1px。
  const depth = pixel;
  const halfWidth = width * pixel / 2;
  const halfHeight = height * pixel / 2;
  const alphaAt = (x: number, y: number): number => {
    if (x < 0 || y < 0 || x >= width || y >= height) return 0;
    return pixels[(y * width + x) * 4 + 3] ?? 0;
  };
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  let vertex = 0;
  const pushQuad = (
    points: Array<[number, number, number]>,
    coords: Array<[number, number]>,
    color: [number, number, number],
  ): void => {
    points.forEach((point, index) => {
      positions.push(point[0], point[1], point[2]);
      uvs.push(coords[index]![0]!, coords[index]![1]!);
      colors.push(color[0], color[1], color[2]);
    });
    indices.push(vertex, vertex + 2, vertex + 1, vertex + 1, vertex + 2, vertex + 3);
    vertex += 4;
  };

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (alphaAt(x, y) < 24) continue;
      const u0 = x / width;
      const u1 = (x + 1) / width;
      const v0 = 1 - y / height;
      const v1 = 1 - (y + 1) / height;
      const x0 = x * pixel - halfWidth;
      const x1 = x0 + pixel;
      const y1 = halfHeight - y * pixel;
      const y0 = y1 - pixel;
      const z0 = -depth / 2;
      const z1 = depth / 2;
      const faceUv: Array<[number, number]> = [[u0, v0], [u1, v0], [u0, v1], [u1, v1]];
      // 正面朝镜头，背面反向；正面和背面都使用原版像素的 UV。
      pushQuad([[x0, y1, z1], [x1, y1, z1], [x0, y0, z1], [x1, y0, z1]], faceUv, [1, 1, 1]);
      pushQuad([[x0, y1, z0], [x0, y0, z0], [x1, y1, z0], [x1, y0, z0]], [[u0, v0], [u0, v1], [u1, v0], [u1, v1]], [1, 1, 1]);
      // 只给轮廓外沿生成侧面，内部相邻像素不产生多余面，网格更轻也更干净。
      // 侧面取本像素中心点的贴图原色（顶点色留白，不再乘像素色/明暗），和原版一样不会二次变暗；
      // 采样点放在像素中心，避免落在像素边界上取到邻像素颜色出现杂边。
      const centerU = (u0 + u1) / 2;
      const centerV = (v0 + v1) / 2;
      const sideUv: Array<[number, number]> = [[centerU, centerV], [centerU, centerV], [centerU, centerV], [centerU, centerV]];
      const sideColor: [number, number, number] = [1, 1, 1];
      if (alphaAt(x, y - 1) < 24) {
        pushQuad([[x0, y1, z0], [x1, y1, z0], [x0, y1, z1], [x1, y1, z1]], sideUv, sideColor);
      }
      if (alphaAt(x, y + 1) < 24) {
        pushQuad([[x0, y0, z0], [x0, y0, z1], [x1, y0, z0], [x1, y0, z1]], sideUv, sideColor);
      }
      if (alphaAt(x - 1, y) < 24) {
        pushQuad([[x0, y1, z0], [x0, y0, z0], [x0, y1, z1], [x0, y0, z1]], sideUv, sideColor);
      }
      if (alphaAt(x + 1, y) < 24) {
        pushQuad([[x1, y1, z0], [x1, y1, z1], [x1, y0, z0], [x1, y0, z1]], sideUv, sideColor);
      }
    }
  }
  if (indices.length === 0) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  return geometry;
}

function itemSizeFor(id: string): number {
  const def = ITEM_CATALOG[id];
  if (def?.shield) return 10.8;
  if (def?.kind === 'tool' || def?.kind === 'weapon') return 13.6;
  return 8.8;
}

function croppedTexture(image: HTMLImageElement, x: number, y: number, width: number, height: number): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (context) {
    context.imageSmoothingEnabled = false;
    context.drawImage(image, x, y, width, height, 0, 0, width, height);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

const itemGeometryCache = new Map<string, THREE.BufferGeometry>();
const itemGeometryLoading = new Set<string>();


function itemKind(id: string | null | undefined): ItemDef['kind'] | 'none' {
  return id ? ITEM_CATALOG[id]?.kind ?? 'misc' : 'none';
}

export class PetModel {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  /** 前景宠物挂点：被抱起的猫狗和史蒂夫共用同一个 3D 场景，深度排序才正确。 */
  readonly companionRoot = new THREE.Group();
  private readonly foregroundPet = new ForegroundPet(this.companionRoot);
  private readonly camera: THREE.PerspectiveCamera;
  private skinTexture: THREE.Texture;
  private readonly skinMaterial: THREE.MeshBasicMaterial;
  private readonly faceExpressions: FaceExpressionSet;
  private faceExpressionsEnabled = true;
  private readonly bodyGroup = new THREE.Group();
  private readonly headPivot = new THREE.Group();
  private readonly armLeftPivot = new THREE.Group();
  private readonly armRightPivot = new THREE.Group();
  private readonly elbowLeftPivot = new THREE.Group();
  private readonly elbowRightPivot = new THREE.Group();
  private readonly legLeftPivot = new THREE.Group();
  private readonly legRightPivot = new THREE.Group();
  private readonly kneeLeftPivot = new THREE.Group();
  private readonly kneeRightPivot = new THREE.Group();
  private readonly sitChair = new THREE.Group();
  private readonly itemAnchor = new THREE.Group();
  private readonly offhandAnchor = new THREE.Group();

  private readonly cardMaterial: THREE.MeshBasicMaterial;
  private debugPoseOverride: Pose | null = null;
  private steveRefsCache: SteveRigRefs | undefined;
  private readonly cardMesh: THREE.Mesh;
  private readonly cardGroup = new THREE.Group();
  private readonly blockGroup = new THREE.Group();
  private readonly doorGroup = new THREE.Group();
  private readonly doorFaces: THREE.Mesh[] = [];
  private readonly blockMaterials: THREE.MeshBasicMaterial[] = [];
  private readonly offhandMaterial: THREE.MeshBasicMaterial;
  private readonly offhandMesh: THREE.Mesh;
  private readonly offhandBlockGroup = new THREE.Group();
  private readonly offhandBlockMaterials: THREE.MeshBasicMaterial[] = [];
  private readonly itemPlaceholderGeometry = new THREE.BoxGeometry(0.2, 0.2, 0.2);
  private readonly shieldBackMain: THREE.Mesh;
  private readonly shieldBackOffhand: THREE.Mesh;
  private readonly shieldGroupMain = new THREE.Group();
  private readonly shieldGroupOffhand = new THREE.Group();
  private readonly shieldPlateMain: THREE.Mesh;
  private readonly shieldPlateBackMain: THREE.Mesh;
  private readonly shieldPlateOffhand: THREE.Mesh;
  private readonly shieldPlateBackOffhand: THREE.Mesh;
  private shieldTextureLoading = false;

  private readonly armorMeshes: Record<'head' | 'chest' | 'legs' | 'feet', THREE.Mesh[]> = {
    head: [], chest: [], legs: [], feet: [],
  };
  private readonly armorMaterials: Record<'head' | 'chest' | 'legs' | 'feet', THREE.MeshBasicMaterial[]> = {
    head: [], chest: [], legs: [], feet: [],
  };

  private heldItemId: string | null = null;
  private offhandItemId: string | null = null;
  private actionItemId: string | null = null;
  private renderedItemKey = '__unset__';
  private renderedOffhandKey = '__unset__';
  private armorKey = '';
  private stateId = 'idle';
  /** 办公模式：只留一个头，身体、四肢、手持物、猫狗、椅子全部隐藏。 */
  private headOnly = false;
  /** 进入头形态前的可见性快照；退出时必须原样还原，否则身体会被永久留在隐藏状态。 */
  private headOnlyRestore: { object: THREE.Object3D; visible: boolean }[] | null = null;
  /** 贴身命中查询：等本帧渲染完读 alpha，才能知道光标像素有没有落在模型上。 */
  private hitQuery: { x: number; y: number; resolve: (hit: boolean) => void } | null = null;
  private stateStartedAt = 0;
  private cycleMs = 3600;
  /** 下一次眨眼结束的时间戳；3D 模型只切脸部贴图，不把 blink 当身体状态。 */
  private blinkUntil = 0;
  /** 3D 模型忽略过 blink 状态后，随后的 idle 回落不应重置待机循环。 */
  private blinkIgnored = false;
  private renderedPose: Pose = { ...ZERO };
  private transitionFrom: Pose | null = null;
  private transitionStartedAt = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas, alpha: true, antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: false,
    });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.camera = new THREE.PerspectiveCamera(30, 1, 1, 500);
    this.camera.position.set(0, 20.5, 92);
    this.camera.lookAt(0, 18, 0);

    this.skinTexture = textureFor(MC_SKINS['entity/player/wide/steve.png'])!;
    this.faceExpressions = new FaceExpressionSet(this.skinTexture);
    this.skinMaterial = new THREE.MeshBasicMaterial({ map: this.skinTexture, vertexColors: true });
    const skinMaterial = this.skinMaterial;
    const make = (w: number, h: number, d: number, uv: Record<string, Rect>) => new THREE.Mesh(skinBox(w, h, d, uv), skinMaterial);

    const body = make(8, 12, 4, BODY);
    body.position.y = 6;
    this.bodyGroup.position.y = 12;
    this.bodyGroup.add(body);

    this.headPivot.position.y = 12;
    const head = make(8, 8, 8, HEAD);
    head.position.y = 4;
    this.headPivot.add(head);
    this.bodyGroup.add(this.headPivot);

    for (const [side, pivot, elbow, uvBase] of [
      [-1, this.armLeftPivot, this.elbowLeftPivot, ARM_LEFT] as const,
      [1, this.armRightPivot, this.elbowRightPivot, ARM_RIGHT] as const,
    ]) {
      // 原版 HumanoidModel：手臂枢轴在 (±5, 22, 0)，比躯干顶低 2px；臂盒 4×12×4 占 x ±4..±8、y 12..24，
      // 即盒中心再向外 1px、上半段高出枢轴 2px。肘关节在 y=18（枢轴下 4px），前臂再往下 6px 到腕。
      pivot.position.set(-side * 5, 10, 0);
      const upper = make(4, 6, 4, armPartUv(uvBase, false));
      upper.position.set(-side * 1, -1, 0);
      elbow.position.y = -4;
      const lower = make(4, 6, 4, armPartUv(uvBase, true));
      lower.position.set(-side * 1, -3, 0);
      elbow.add(lower);
      pivot.add(upper);
      pivot.add(elbow);
      this.bodyGroup.add(pivot);
    }

    this.itemAnchor.position.set(0, 8, 2);
    this.bodyGroup.add(this.itemAnchor);
    this.offhandAnchor.position.set(0, 8, 2);
    this.bodyGroup.add(this.offhandAnchor);

    // 主手非方块物品：真正的体素挤出网格，正面/背面用原版物品像素，侧面有厚度。
    this.cardMaterial = new THREE.MeshBasicMaterial({
      transparent: false, alphaTest: 0.1, side: THREE.DoubleSide, depthTest: true, depthWrite: true, vertexColors: true,
    });
    this.cardMesh = new THREE.Mesh(this.itemPlaceholderGeometry, this.cardMaterial);
    this.cardMesh.renderOrder = 20;
    this.cardMesh.position.set(-9.0, -3.37, 0);
    this.cardMesh.visible = false;
    this.cardMesh.rotation.order = 'YXZ';
    this.cardGroup.add(this.cardMesh);
    // 物品原点落在原版手部锚点（右腕外侧 1px、腕底、朝前 2px），天然继承肩、肘的旋转。
    this.cardGroup.position.copy(HAND_RIGHT);
    this.elbowRightPivot.add(this.cardGroup);
    // 盾牌背面是一块深色木板；正面盾面有厚度，侧转时能看见木质背板和边缘。
    this.shieldBackMain = new THREE.Mesh(this.itemPlaceholderGeometry, new THREE.MeshBasicMaterial({ color: 0x6b4a2f, side: THREE.DoubleSide }));
    this.shieldBackMain.position.set(0, 0, -0.55);
    this.shieldBackMain.visible = false;
    this.cardMesh.add(this.shieldBackMain);

    // 门是两格高、一格薄的物品，不能塞进 7.4×7.4×7.4 的方块立方体。
    // 这里用上下两块真正的门板平面拼成 2 格高，背面加一块深色背板；
    // 手持时能看见门板的厚度和高度，而不是被压成一张正方形图标。
    for (let index = 0; index < 2; index += 1) {
      const face = new THREE.Mesh(
        new THREE.PlaneGeometry(7.2, 7.2),
        new THREE.MeshBasicMaterial({ transparent: false, side: THREE.DoubleSide }),
      );
      face.position.set(0, index === 0 ? 3.6 : -3.6, 0.55);
      const back = new THREE.Mesh(
        new THREE.PlaneGeometry(7.2, 7.2),
        new THREE.MeshBasicMaterial({ color: 0x6b4a2f, side: THREE.DoubleSide }),
      );
      back.position.set(0, index === 0 ? 3.6 : -3.6, -0.55);
      back.rotation.y = Math.PI;
      this.doorGroup.add(face, back);
      this.doorFaces.push(face);
    }
    this.doorGroup.position.set(0, -1.1, 2.2);
    this.doorGroup.visible = false;
    this.itemAnchor.add(this.doorGroup);

    // 主手方块：六个面使用原版方块顶/侧/底材质。
    for (let index = 0; index < 6; index += 1) {
      const material = new THREE.MeshBasicMaterial({
        transparent: false, side: THREE.DoubleSide,
        color: index === 2 ? 0xffffff : index === 3 ? 0x5c5c5c : index === 1 ? 0xb5b5b5 : 0xe2e2e2,
      });
      this.blockMaterials.push(material);
    }
    // 原版方块模型是 16px 立方体，第三人称显示缩放 0.375（成品 6px），由 blockGroup 统一做显示变换。
    const cube = new THREE.Mesh(new THREE.BoxGeometry(16, 16, 16), this.blockMaterials);
    cube.position.set(0, 0, 0);
    this.blockGroup.add(cube);
    this.blockGroup.visible = false;
    this.itemAnchor.add(this.blockGroup);

    this.offhandMaterial = new THREE.MeshBasicMaterial({
      transparent: false, alphaTest: 0.1, side: THREE.DoubleSide, depthTest: true, depthWrite: true, vertexColors: true,
    });
    this.offhandMesh = new THREE.Mesh(this.itemPlaceholderGeometry, this.offhandMaterial);
    this.offhandMesh.renderOrder = 20;
    this.offhandMesh.position.set(-0.2, -1.2, 2.0);
    this.offhandMesh.visible = false;
    this.offhandAnchor.add(this.offhandMesh);
    this.shieldBackOffhand = new THREE.Mesh(this.itemPlaceholderGeometry, new THREE.MeshBasicMaterial({ color: 0x6b4a2f, side: THREE.DoubleSide }));
    this.shieldBackOffhand.position.set(0, 0, -0.55);
    this.shieldBackOffhand.visible = false;
    this.offhandMesh.add(this.shieldBackOffhand);

    // 原版 ShieldModel：plate 是 12×22×1，handle 是 2×6×6；这里保留真正的竖向盾牌比例，
    // 用原版 entity/shield_base 图集裁正面/背面，而不是把物品栏图标当作盾牌贴纸。
    const makeShieldPlate = (color: number): THREE.Mesh => new THREE.Mesh(
      new THREE.PlaneGeometry(12, 22),
      new THREE.MeshBasicMaterial({ color, transparent: true, alphaTest: 0.1, side: THREE.DoubleSide }),
    );
    this.shieldPlateMain = makeShieldPlate(0xb08a5a);
    this.shieldPlateMain.position.set(0, 0, 0.5);
    this.shieldPlateBackMain = makeShieldPlate(0x846341);
    this.shieldPlateBackMain.position.set(0, 0, -0.5);
    this.shieldPlateBackMain.rotation.y = Math.PI;
    this.shieldPlateOffhand = makeShieldPlate(0xb08a5a);
    this.shieldPlateOffhand.position.set(0, 0, 0.5);
    this.shieldPlateBackOffhand = makeShieldPlate(0x846341);
    this.shieldPlateBackOffhand.position.set(0, 0, -0.5);
    this.shieldPlateBackOffhand.rotation.y = Math.PI;
    const makeShieldHandle = (): THREE.Mesh => {
      const handle = new THREE.Mesh(
        new THREE.BoxGeometry(2, 6, 6),
        new THREE.MeshBasicMaterial({ color: 0x4a3222, side: THREE.DoubleSide }),
      );
      handle.position.set(0, 0, -2.4);
      return handle;
    };
    this.shieldGroupMain.add(this.shieldPlateMain, this.shieldPlateBackMain, makeShieldHandle());
    this.shieldGroupOffhand.add(this.shieldPlateOffhand, this.shieldPlateBackOffhand, makeShieldHandle());
    this.shieldGroupMain.visible = false;
    this.shieldGroupOffhand.visible = false;
    this.itemAnchor.add(this.shieldGroupMain);
    this.offhandAnchor.add(this.shieldGroupOffhand);
    this.loadShieldModel();

    // 副手方块也使用真正的六面立方体；盾牌等非方块才走体素物品网格。
    for (let index = 0; index < 6; index += 1) {
      this.offhandBlockMaterials.push(new THREE.MeshBasicMaterial({
        transparent: false, side: THREE.DoubleSide,
        color: index === 2 ? 0xffffff : index === 3 ? 0x5c5c5c : index === 1 ? 0xb5b5b5 : 0xe2e2e2,
      }));
    }
    const offhandCube = new THREE.Mesh(new THREE.BoxGeometry(5.6, 5.6, 5.6), this.offhandBlockMaterials);
    offhandCube.position.set(-0.1, -1.0, 2.0);
    this.offhandBlockGroup.add(offhandCube);
    this.offhandBlockGroup.visible = false;
    this.offhandAnchor.add(this.offhandBlockGroup);

    // 原版 HumanoidModel：左腿枢轴在 (+1.9, 12, 0)、右腿在 (-1.9, 12, 0)（角色面朝 +Z，
// 角色左侧在 +X），腿盒 x 各占 ±0.1..±3.9，两腿在正中几乎贴合——不需要额外的假缝线。
    for (const [side, pivot, knee] of [[-1, this.legLeftPivot, this.kneeLeftPivot], [1, this.legRightPivot, this.kneeRightPivot]] as const) {
      pivot.position.set(-side * 1.9, 0, 0);
      const legUv = side < 0 ? LEG_LEFT : LEG_RIGHT;
      // 关节面：原版皮肤在腿"底面"上拍的是鞋底，只要弯膝就会把一块近黑的鞋底转到镜头前，
      // 看起来像膝盖破了个洞。膝盖处的断面按裤腿色取，弯曲时就是一道自然的折痕。
      const joint: Rect = legUv.top!;
      const upper = make(4, 6, 4, { ...armPartUv(legUv, false), bottom: joint });
      upper.position.y = -3;
      knee.position.y = -6;
      const lower = make(4, 6, 4, { ...armPartUv(legUv, true), top: joint });
      lower.position.y = -3;
      // 膝盖补块：原版腿是一整根 4×6×4 的方柱，弯膝时两段之间会露出一整面断面。
      // 在关节点塞一个略大 0.06 的裤腿色方块，直腿时完全藏在腿里，弯腿时它就成了膝盖本身。
      const kneeCap = make(4.06, 4.06, 4.06, {
        top: joint, bottom: joint, front: joint, back: joint, left: joint, right: joint,
      });
      knee.add(kneeCap);
      knee.add(lower);
      pivot.add(upper);
      pivot.add(knee);
      this.bodyGroup.add(pivot);
    }

    this.buildArmorMeshes();
    this.bodyGroup.position.y = 12;
    this.scene.add(this.bodyGroup);
    this.buildSitChair();
    this.scene.add(this.sitChair);

    this.scene.add(this.companionRoot);

    this.scene.add(new THREE.AmbientLight(0xffffff, 1.25));
    const key = new THREE.DirectionalLight(0xffffff, 0.9);
    key.position.set(4, 20, 14);
    this.scene.add(key);

    // 物品/方块贴图不再在构造时同步全量预解码：首个皮肤按需加载，
    // 其余贴图由 preloadPetTexturesWhenIdle() 在首屏后空闲分批预热。
  }

  private buildSitChair(): void {
    // 盘腿坐地不再需要椅子；保留空组让旧的 sit 状态显隐逻辑无副作用。
    this.sitChair.visible = false;
  }

  private buildArmorMeshes(): void {
    const addShell = (
      parent: THREE.Object3D,
      position: [number, number, number],
      size: [number, number, number],
      uv: Record<string, Rect>,
      slot: 'head' | 'chest' | 'legs' | 'feet',
      skipFaces: number[] = [],
    ) => {
      const material = new THREE.MeshBasicMaterial({
        transparent: true, alphaTest: 0.08, side: THREE.DoubleSide, depthWrite: true, vertexColors: true,
      });
      const mesh = new THREE.Mesh(skinBox(...size, uv, skipFaces, 32), material);
      mesh.position.set(...position);
      mesh.visible = false;
      parent.add(mesh);
      this.armorMeshes[slot].push(mesh);
      this.armorMaterials[slot].push(material);
    };

    // 原版盔甲层是 64×32 的旧版玩家皮肤布局：头部在左上、身体在中下、右腿在左下、右臂在右下。
    // 左臂/左腿在旧格式里由右侧镜像，不能再用 64×64 皮肤的 y=48 左肢区域。
    const armorArm = ARM_RIGHT;
    const armorLeg = LEG_RIGHT;

    // 头盔保留顶、两侧、后脑和正面：原版头盔贴图的正面只有额头/护目条是不透明的，
    // 眼睛和下半张脸本来就是透明区域，直接渲染不会把史蒂夫的脸盖住。
    addShell(this.headPivot, [0, 4, 0], [8.7, 8.7, 8.7], HEAD, 'head');
    // 胸甲
    addShell(this.bodyGroup, [0, 6, 0], [8.8, 12.35, 4.75], BODY, 'chest');
    // 胸甲覆盖上臂（对齐原版上臂盒：枢轴外侧 1px、高出枢轴 2px 的上半段）
    for (const [pivot, offsetX] of [[this.armLeftPivot, 1], [this.armRightPivot, -1]] as const) {
      addShell(pivot, [offsetX, -1, 0], [4.45, 6.15, 4.45], armorArm, 'chest');
    }
    // 护腿按膝盖拆成上下两段，坐下弯膝时不会整条腿变成一块斜板。
    for (const [pivot, knee] of [[this.legLeftPivot, this.kneeLeftPivot], [this.legRightPivot, this.kneeRightPivot]] as const) {
      addShell(pivot, [0, -3, 0], [4.5, 6.2, 4.5], armPartUv(armorLeg, false), 'legs');
      addShell(knee, [0, -3, 0], [4.5, 6.2, 4.5], armPartUv(armorLeg, true), 'legs');
    }
    // 靴子覆盖小腿下半段
    for (const knee of [this.kneeLeftPivot, this.kneeRightPivot]) {
      addShell(knee, [0, -4.7, 0], [4.62, 3.1, 4.62], armPartUv(armorLeg, true), 'feet');
    }
  }

  /** 换肤：传入 PNG data URL，空串表示回到原版史蒂夫皮肤。 */
  /**
   * 办公模式头形态：只渲染皮肤头（含头盔），相机拉近到头的尺寸。
   * 不做重建、不换场景，只切可见性与相机，退出立刻恢复全身。
   */
  setHeadOnly(on: boolean): void {
    this.setHeadMorph(on ? 1 : 0);
  }

  /**
   * 办公模式过渡：0 = 全身，1 = 办公头。
   * 相机按进度在两种取景之间插值，显隐在过半时切换，进退都是同一条曲线。
   */
  setHeadMorph(value: number): void {
    const progress = Math.max(0, Math.min(1, value));
    const wantHead = progress >= 0.5;
    if (wantHead !== this.headOnly) {
      this.headOnly = wantHead;
      if (wantHead) {
        // 进入前先记下每一项原本的显隐：坐姿、手持物、猫狗等并不都是常显，
        // 统一 true 会在退出时把本该隐藏的东西也翻出来。
        this.headOnlyRestore = [...this.bodyGroup.children, this.sitChair, this.companionRoot]
          .map((object) => ({ object, visible: object.visible }));
      } else if (this.headOnlyRestore) {
        for (const entry of this.headOnlyRestore) entry.object.visible = entry.visible;
        this.headOnlyRestore = null;
      }
    }
    // 用窄视场远相机取景：头约占画面高度七成，在任何 petScale 下都和
    // 全身模式的头部像素尺寸一致（旧实现 19.4 近距相机会把头透视放大 30–45%）。
    const eased = progress * progress * (3 - 2 * progress);
    const mix = (a: number, b: number) => a + (b - a) * eased;
    this.camera.position.set(0, mix(20.5, 28), mix(92, 80));
    this.camera.lookAt(0, mix(18, 28), 0);
    this.camera.fov = mix(30, 8.6);
    this.camera.updateProjectionMatrix();
    this.applyHeadOnlyVisibility();
  }

  private applyHeadOnlyVisibility(): void {
    if (!this.headOnly) return;
    for (const child of this.bodyGroup.children) child.visible = child === this.headPivot;
    this.sitChair.visible = false;
    this.companionRoot.visible = false;
  }

  /**
   * 贴身命中：光标（CSS 像素）是否落在模型渲染出的像素上。
   * 在 update() 渲染完同一帧内读绘制缓冲的 alpha（preserveDrawingBuffer=false，
   * 脱离渲染帧读会拿到空数据，所以做成请求式）。
   */
  requestHitTest(cssX: number, cssY: number): Promise<boolean> {
    return new Promise((resolve) => {
      this.hitQuery?.resolve(false);
      this.hitQuery = { x: cssX, y: cssY, resolve };
    });
  }

  hasPendingHitTest(): boolean {
    return this.hitQuery !== null;
  }

  private resolveHitQuery(): void {
    const query = this.hitQuery;
    if (!query) return;
    this.hitQuery = null;
    const rect = this.canvas.getBoundingClientRect();
    // 光标不在画布上（比如脚下的 HUD 条）一律算没命中。
    if (query.x < rect.left || query.x >= rect.right || query.y < rect.top || query.y >= rect.bottom) {
      query.resolve(false);
      return;
    }
    const gl = this.renderer.getContext();
    const ratio = this.renderer.getPixelRatio();
    const x = Math.min(Math.max(Math.round((query.x - rect.left) * ratio), 0), gl.drawingBufferWidth - 1);
    // readPixels 原点在左下角，CSS 坐标要上下翻转。
    const y = Math.min(Math.max(Math.round((rect.bottom - query.y) * ratio), 0), gl.drawingBufferHeight - 1);
    const pixel = new Uint8Array(4);
    gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    query.resolve((pixel[3] ?? 0) > 8);
  }

  setSkin(dataUrl: string): void {
    const url = dataUrl || MC_SKINS['entity/player/wide/steve.png'] || '';
    const texture = textureFor(url);
    if (!texture) return;
    this.skinTexture = texture;
    this.skinMaterial.map = texture;
    this.skinMaterial.needsUpdate = true;
    // 表情贴图是从旧皮肤副本改出来的，换肤后必须全部重建。
    this.faceExpressions.reset(texture);
  }

  /** 像素脸表情开关（小屋设置「动作表情」）；关闭后恢复原皮肤脸，眨眼和动作表情都不改贴图。 */
  setFaceExpressionsEnabled(enabled: boolean): void {
    this.faceExpressionsEnabled = Boolean(enabled);
  }
  setState(stateId: string, startedAt: number, durationMs?: number): void {
    // 眨眼只切换正脸贴图，不把 blink 当身体状态：
    // stateId 若离开 idle，持物时整条主手前抬的 18°（ArmPose.ITEM）和呼吸摆动会瞬间归零，
    // 眨眼结束再跳回 idle，待机主手就会每隔几秒抽搐一下；这里只记录闭眼截止时间。
    if (stateId === 'blink') {
      this.blinkUntil = startedAt + FACE_BLINK_MS;
      this.blinkIgnored = true;
      return;
    }
    // 眨眼结束 stateMachine 会回到 idle 并再调一次 setState('idle')：模型本来就没离开过 idle，
    // 不能重置待机循环，否则呼吸/摆臂相位被清零，同样是一次小抖动。
    if (stateId === 'idle' && this.stateId === 'idle' && this.blinkIgnored) {
      this.blinkIgnored = false;
      return;
    }
    this.blinkIgnored = false;
    this.transitionFrom = { ...this.renderedPose };
    this.transitionStartedAt = startedAt;
    this.stateId = stateId in STATES ? stateId : 'idle';
    this.stateStartedAt = startedAt;
    const definition = STATES[this.stateId]!;
    this.cycleMs = durationMs && durationMs > 0 && durationMs < definition.cycleMs ? durationMs : definition.cycleMs;
  }

  /** 互动前景宠物：由 pet 窗口收到主进程事件后驱动，和史蒂夫共用场景深度。
   *  placement 来自宠物在世界层的真实相对位置；startedAt 允许把动作定格到某一进度截图核对。 */
  showForegroundPet(
    species: 'wolf' | 'cat',
    tame: boolean,
    mode: ForegroundPetMode,
    durationMs = 0,
    placement?: PetPlacement,
    startedAt = performance.now(),
    catVariant?: CatVariant,
  ): void {
    const fallback: PetPlacement = {
      side: 1, offsetPx: 5 * this.unitsPerPixel(), facing: 1, sitting: false,
    };
    this.foregroundPet.begin(
      species, tame, mode, durationMs,
      placement ?? fallback,
      startedAt,
      this.unitsPerPixel(),
      catVariant,
    );
  }

  hideForegroundPet(): void {
    this.foregroundPet.hide();
  }

  /** 排障：隐藏宠物模型但保留互动姿态，用于单独核对史蒂夫的跪姿和手位。 */
  setForegroundVisible(visible: boolean): void {
    this.foregroundPet.setVisible(visible);
  }

  /** 互动排障读数：宠物根节点、锚点、两只手的实际位置与误差。 */
  debugInteraction(): Record<string, unknown> {
    const pet = this.foregroundPet.debugInfo();
    this.bodyGroup.updateMatrixWorld(true);
    const handOf = (elbow: THREE.Object3D): number[] => elbow.localToWorld(new THREE.Vector3(0, -6, 2))
      .toArray().map((n) => Math.round(n * 100) / 100);
    const toScreen = (point: THREE.Vector3): number[] => {
      const ndc = point.clone().project(this.camera);
      const w = this.canvas.clientWidth || 264;
      const h = this.canvas.clientHeight || 264;
      return [
        Math.round((ndc.x * 0.5 + 0.5) * w),
        Math.round((-ndc.y * 0.5 + 0.5) * h),
      ];
    };
    const headTopWorld = this.bodyGroup.localToWorld(new THREE.Vector3(0, 20, 0));
    const feetWorld = this.bodyGroup.localToWorld(new THREE.Vector3(0, -12, 0));
    const petHeadWorld = this.foregroundPet.anchors()?.headTop;
    return {
      pet,
      screen: {
        steveHeadTop: toScreen(headTopWorld),
        steveFeet: toScreen(feetWorld),
        petHead: petHeadWorld ? toScreen(petHeadWorld) : null,
        handLeft: toScreen(this.elbowLeftPivot.localToWorld(HAND_LEFT.clone())),
      },
      shoulders: {
        left: this.armLeftPivot.getWorldPosition(new THREE.Vector3()).toArray().map((n) => Math.round(n * 100) / 100),
        right: this.armRightPivot.getWorldPosition(new THREE.Vector3()).toArray().map((n) => Math.round(n * 100) / 100),
      },
      hands: { left: handOf(this.elbowLeftPivot), right: handOf(this.elbowRightPivot) },
      body: this.bodyGroup.position.toArray().map((n) => Math.round(n * 100) / 100),
      feet: {
        left: this.kneeLeftPivot.localToWorld(new THREE.Vector3(0, -6, 0)).toArray().map((n) => Math.round(n * 100) / 100),
        right: this.kneeRightPivot.localToWorld(new THREE.Vector3(0, -6, 0)).toArray().map((n) => Math.round(n * 100) / 100),
      },
    };
  }

  get foregroundActive(): boolean {
    return this.foregroundPet.isActive;
  }

  /** 场景单位 / 屏幕像素：世界层 1 格 64px，收进 3D 时不能按 64 个单位硬算。 */
  private unitsPerPixel(): number {
    const height = this.canvas.clientHeight || this.canvas.height || 264;
    const distance = this.camera.position.distanceTo(new THREE.Vector3(0, 18, 0));
    const visible = 2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * distance;
    return visible / Math.max(1, height);
  }

  private get steveRefs(): SteveRigRefs {
    this.steveRefsCache ??= {
      body: this.bodyGroup,
      head: this.headPivot,
      armLeft: this.armLeftPivot,
      elbowLeft: this.elbowLeftPivot,
      armRight: this.armRightPivot,
      elbowRight: this.elbowRightPivot,
      legLeft: this.legLeftPivot,
      kneeLeft: this.kneeLeftPivot,
      legRight: this.legRightPivot,
      kneeRight: this.kneeRightPivot,
    };
    return this.steveRefsCache;
  }

  private chestFrame(): ChestFrame {
    this.bodyGroup.updateWorldMatrix(true, false);
    return {
      position: this.bodyGroup.getWorldPosition(new THREE.Vector3()),
      quaternion: this.bodyGroup.getWorldQuaternion(new THREE.Quaternion()),
    };
  }

  /** 互动编排：跪姿 → 宠物落点/姿态 → 锚点 → 可达性收紧 → 看宠物 → 双臂 IK。
   *  全部基于同一帧的真实位置，不是预录动画。 */
  private applyInteraction(now: number): void {
    const pet = this.foregroundPet;
    if (!pet.isActive) return;
    const mode = pet.mode;
    if (!mode) return;
    const refs = this.steveRefs;
    const side = pet.side;
    const progress = pet.progress(now);

    // 1) 身体：摸头/喂食单膝跪地（腿钉在地面）；抱起/放下沿用原有弯腰曲线。
    if (mode === 'pet' || mode === 'feed') {
      stanceKneel(refs, side, 6.2);
    }
    this.bodyGroup.updateMatrixWorld(true);

    // 2) 接触点：由手该够到的高度反推——宠物被摆到头/嘴正好在手边，
    //    而不是先给宠物找个位置、再让它和手互相将就。
    const arm: 'left' | 'right' = mode === 'feed' ? 'right' : (side > 0 ? 'left' : 'right');
    const armSign = arm === 'left' ? 1 : -1;
    const shoulder = (arm === 'left' ? refs.armLeft : refs.armRight)
      .getWorldPosition(new THREE.Vector3());
    const contact = mode === 'pet'
      ? {
        point: new THREE.Vector3(shoulder.x + armSign * 4.0, 0, shoulder.z + 6.2),
        anchor: 'headTop' as const,
        yaw: armSign * 105 * Math.PI / 180,
      }
      : mode === 'feed'
        ? {
          // 喂食：让宠物侧身把嘴尖递到史蒂夫身前偏外侧，右手（持食物）从侧上方递过去。
          // z 要够前，否则狼身横在自己的膝盖上，画面里分不清是喂食还是蹭腿。
          point: new THREE.Vector3(-5.4, 0, shoulder.z + 7.4),
          anchor: 'mouth' as const,
          yaw: -104 * Math.PI / 180,
        }
        : undefined;

    // 3) 宠物落点 + 骨骼姿态（抱持时挂在躯干矩阵上）。
    const chest = (mode === 'carry' || mode === 'putdown') ? this.chestFrame() : undefined;
    const anchors: PetAnchors | undefined = pet.frame(now, chest, contact);
    if (!anchors) return;

    // 4) 头看宠物（喂食看嘴，其余看脸），双手落到锚点上。
    lookAtPet(refs, mode === 'feed' ? anchors.mouth : anchors.headCenter);
    const release = mode === 'putdown' ? Math.max(0, Math.min(1, (progress - 0.68) / 0.24)) : 0;
    solveArms(refs, armTargets(mode, anchors, side, release));
    this.bodyGroup.updateMatrixWorld(true);
  }

  /** 本地排障用：临时覆盖成任意姿势，不参与正式动作状态。 */
  setDebugPose(pose: Partial<Pose> | null): void {
    this.debugPoseOverride = pose ? { ...ZERO, ...pose } : null;
  }

  setHeldItem(id: string | null): void {
    this.heldItemId = id;
  }

  debugPose(): Pose {
    return { ...this.renderedPose };
  }

  debugLegs(): Record<string, number[]> {
    this.bodyGroup.updateMatrixWorld(true);
    const point = new THREE.Vector3();
    return {
      leftHip: this.legLeftPivot.getWorldPosition(point.clone()).toArray(),
      leftKnee: this.kneeLeftPivot.getWorldPosition(point.clone()).toArray(),
      leftFoot: this.kneeLeftPivot.localToWorld(new THREE.Vector3(0, -6, 0)).toArray(),
      rightHip: this.legRightPivot.getWorldPosition(point.clone()).toArray(),
      rightKnee: this.kneeRightPivot.getWorldPosition(point.clone()).toArray(),
      rightFoot: this.kneeRightPivot.localToWorld(new THREE.Vector3(0, -6, 0)).toArray(),
    };
  }

  setActionItem(id: string | null): void {
    this.actionItemId = id;
  }

  setOffhandItem(id: string | null): void {
    this.offhandItemId = id;
  }

  setArmor(armor: Array<ItemStack | null>): void {
    const key = armor.map((entry) => entry?.id ?? '').join('|');
    if (key === this.armorKey) return;
    this.armorKey = key;
    const slots = ['head', 'chest', 'legs', 'feet'] as const;
    slots.forEach((slot, index) => {
      const stack = armor[index];
      const def = stack ? ITEM_CATALOG[stack.id] : undefined;
      const layer = def?.armor?.layer;
      for (const mesh of this.armorMeshes[slot]) mesh.visible = Boolean(def?.armor);
      if (!layer) return;
      const layerNumber: 1 | 2 = slot === 'legs' ? 2 : 1;
      const material = armorTexture(layer, layerNumber);
      for (const entry of this.armorMaterials[slot]) {
        entry.map = material;
        // 皮革盔甲层是灰度图，原版会在运行时叠加默认皮革色；否则会显示成一套白甲。
        entry.color.setHex(layer === 'leather' ? 0xa06540 : 0xffffff);
        entry.needsUpdate = true;
      }
    });
  }

  private loadShieldModel(): void {
    if (this.shieldTextureLoading) return;
    const url = MC_SKINS['entity/shield_base.png'];
    if (!url) return;
    this.shieldTextureLoading = true;
    const image = new Image();
    image.onload = () => {
      this.shieldTextureLoading = false;
      // 原版 ShieldModel 的 plate UV：正面 12×22 在 (1,1)，背面用同一图集的另一块木板。
      const front = croppedTexture(image, 1, 1, 12, 22);
      const back = croppedTexture(image, 14, 1, 12, 22);
      for (const [mesh, texture] of [
        [this.shieldPlateMain, front],
        [this.shieldPlateOffhand, front],
        [this.shieldPlateBackMain, back],
        [this.shieldPlateBackOffhand, back],
      ] as Array<[THREE.Mesh, THREE.Texture]>) {
        const material = mesh.material as THREE.MeshBasicMaterial;
        material.map = texture;
        material.color.setHex(0xffffff);
        material.needsUpdate = true;
      }
    };
    image.onerror = () => { this.shieldTextureLoading = false; };
    image.src = url;
  }

  private ensureItemGeometry(id: string): void {
    if (itemGeometryCache.has(id) || itemGeometryLoading.has(id)) return;
    const def = ITEM_CATALOG[id];
    if (!def) return;
    // 原版物品模型以贴图中心为原点，物品原点（图标左下角）再通过显示变换落到手部锚点；
    // 居中几何 + 每类物品的固定旋转/位置偏移就是这套显示变换的等价写法。
    const textureKey = `${def.texture}.png`;
    const url = MC_ITEM_TEXTURES[textureKey] ?? MC_BLOCK_TEXTURES[textureKey] ?? MC_SKINS[textureKey];
    if (!url) return;
    itemGeometryLoading.add(id);
    const image = new Image();
    image.onload = () => {
      itemGeometryLoading.delete(id);
      const geometry = buildItemVoxelGeometry(image, itemSizeFor(id));
      if (!geometry) return;
      itemGeometryCache.set(id, geometry);
      // 贴图加载是异步的；如果玩家已经切到别的物品，不要把旧几何塞回当前手里的网格。
      if (this.renderedItemKey === id && this.cardGroup.visible) this.cardMesh.geometry = geometry;
      if (this.renderedOffhandKey === id && this.offhandMesh.visible) this.offhandMesh.geometry = geometry;
      if (this.renderedItemKey === id && this.shieldBackMain.visible) this.shieldBackMain.geometry = geometry;
      if (this.renderedOffhandKey === id && this.shieldBackOffhand.visible) this.shieldBackOffhand.geometry = geometry;
    };
    image.onerror = () => { itemGeometryLoading.delete(id); };
    image.src = url;
  }

  private applyHeldItem(id: string | null): void {
    const key = id ?? '';
    if (key === this.renderedItemKey) return;
    this.renderedItemKey = key;
    const def = id ? ITEM_CATALOG[id] : undefined;
    const kind = itemKind(id);
    if (!id || !def) {
      this.cardGroup.visible = false;
      this.blockGroup.visible = false;
      this.doorGroup.visible = false;
      this.shieldGroupMain.visible = false;
      this.shieldBackMain.visible = false;
      return;
    }
    const doorDef = def.block ? BLOCK_DEFS.find((entry) => entry.id === def.block && entry.shape === 'door') : undefined;
    if (doorDef) {
      this.cardGroup.visible = false;
      this.blockGroup.visible = false;
      this.doorGroup.visible = true;
      this.shieldGroupMain.visible = false;
      this.shieldBackMain.visible = false;
      const topTexture = textureFor(doorDef.doorTop ? MC_BLOCK_TEXTURES[`${doorDef.doorTop}.png`] : undefined);
      const bottomTexture = textureFor(doorDef.doorBottom ? MC_BLOCK_TEXTURES[`${doorDef.doorBottom}.png`] : undefined);
      [topTexture, bottomTexture].forEach((texture, index) => {
        const face = this.doorFaces[index];
        const material = face?.material as THREE.MeshBasicMaterial | undefined;
        if (!face || !material) return;
        material.map = texture;
        material.needsUpdate = true;
      });
      return;
    }
    if (kind === 'block' && id !== 'campfire') {
      this.doorGroup.visible = false;
      this.cardGroup.visible = false;
      this.blockGroup.visible = true;
      this.shieldGroupMain.visible = false;
      this.shieldBackMain.visible = false;
      const blockId = def.block ?? null;
      const faces: Array<'top' | 'side' | 'bottom'> = ['side', 'side', 'top', 'bottom', 'side', 'side'];
      faces.forEach((face, index) => {
        const material = this.blockMaterials[index]!;
        material.map = blockTexture(blockId, face);
        material.needsUpdate = true;
      });
      return;
    }
    if (def.shield) {
      this.cardGroup.visible = false;
      this.blockGroup.visible = false;
      this.doorGroup.visible = false;
      this.shieldGroupMain.visible = true;
      this.shieldBackMain.visible = false;
      this.loadShieldModel();
      return;
    }
    this.blockGroup.visible = false;
    this.doorGroup.visible = false;
    this.shieldGroupMain.visible = false;
    this.cardGroup.visible = true;
    this.cardMesh.visible = true;
    this.shieldBackMain.visible = false;
    this.cardMaterial.map = itemTexture(id);
    this.cardMaterial.needsUpdate = true;
    const cached = itemGeometryCache.get(id);
    if (cached) {
      this.cardMesh.geometry = cached;
      if (def.shield) this.shieldBackMain.geometry = cached;
    } else {
      this.cardMesh.geometry = this.itemPlaceholderGeometry;
      if (def.shield) this.shieldBackMain.geometry = this.itemPlaceholderGeometry;
      this.ensureItemGeometry(id);
    }
  }

  private applyOffhandItem(id: string | null): void {
    const key = id ?? '';
    if (key === this.renderedOffhandKey) return;
    this.renderedOffhandKey = key;
    const def = id ? ITEM_CATALOG[id] : undefined;
    const kind = itemKind(id);
    if (!id || !def) {
      this.offhandMesh.visible = false;
      this.offhandBlockGroup.visible = false;
      this.shieldGroupOffhand.visible = false;
      this.shieldBackOffhand.visible = false;
      return;
    }
    if (kind === 'block' && id !== 'campfire') {
      this.offhandMesh.visible = false;
      this.offhandBlockGroup.visible = true;
      this.shieldGroupOffhand.visible = false;
      this.shieldBackOffhand.visible = false;
      const blockId = def.block ?? null;
      const faces: Array<'top' | 'side' | 'bottom'> = ['side', 'side', 'top', 'bottom', 'side', 'side'];
      faces.forEach((face, index) => {
        const material = this.offhandBlockMaterials[index]!;
        material.map = blockTexture(blockId, face);
        material.needsUpdate = true;
      });
      return;
    }
    if (def.shield) {
      this.offhandMesh.visible = false;
      this.offhandBlockGroup.visible = false;
      this.shieldGroupOffhand.visible = true;
      this.shieldBackOffhand.visible = false;
      this.loadShieldModel();
      return;
    }
    this.offhandBlockGroup.visible = false;
    this.shieldGroupOffhand.visible = false;
    this.offhandMesh.visible = true;
    this.shieldBackOffhand.visible = false;
    this.offhandMaterial.map = itemTexture(id);
    this.offhandMaterial.needsUpdate = true;
    const cached = itemGeometryCache.get(id);
    if (cached) {
      this.offhandMesh.geometry = cached;
      if (def.shield) this.shieldBackOffhand.geometry = cached;
    } else {
      this.offhandMesh.geometry = this.itemPlaceholderGeometry;
      if (def.shield) this.shieldBackOffhand.geometry = this.itemPlaceholderGeometry;
      this.ensureItemGeometry(id);
    }
  }

  resize(width: number, height: number, pixelRatio: number): void {
    this.renderer.setPixelRatio(Math.min(pixelRatio, 2));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  update(now: number): void {
    const elapsed = now - this.stateStartedAt;
    const progress = this.cycleMs > 0 ? (elapsed % this.cycleMs) / this.cycleMs : 0;
    const target = poseAt(this.stateId, progress);
    let pose = target;
    if (this.transitionFrom) {
      const transitionMs = this.stateId === 'die' || this.stateId === 'respawn' ? 320 : 240;
      const t = Math.max(0, Math.min(1, (now - this.transitionStartedAt) / transitionMs));
      pose = blendPose(this.transitionFrom, target, easeOut(t));
      if (t >= 1) this.transitionFrom = null;
    }
    if (this.debugPoseOverride) pose = { ...this.debugPoseOverride };
    // 复用同一个对象，避免每帧展开生成新 Pose。
    Object.assign(this.renderedPose, pose);

    // 原版 HumanoidModel.setupAttackAnimation（1.20.1 fbs.java 306–333 行）：
    // attackTime 0→1 的一次挥臂，只有主手攻击臂（右臂）真挥，身体和另一条手臂跟着拧转/让位。
    // 挖矿 / 放置状态的整个动作就是这一条原版挥臂（关键帧已清空），progress 直接当 attackTime。
    const swingT = !this.foregroundPet.isActive && (this.stateId === 'mine' || this.stateId === 'place') ? progress : 0;
    const swingBodyYaw = swingT > 0 ? Math.sin(Math.sqrt(swingT) * Math.PI * 2) * 0.2 : 0;
    let swingArmX = 0;
    let swingArmZ = 0;
    if (swingT > 0) {
      // f = 1 - (1 - t)^4，f1 = sin(f·π)；f2 = sin(t·π)·-(head.xRot - 0.7)·0.75（head.xRot 弧度）
      const remain = 1 - swingT;
      const remain4 = remain * remain * remain * remain;
      const f1 = Math.sin((1 - remain4) * Math.PI);
      const f2 = Math.sin(swingT * Math.PI) * -(THREE.MathUtils.degToRad(pose.headX) - 0.7) * 0.75;
      swingArmX = -(f1 * 1.2 + f2); // 攻击臂 xRot 向前下方抡（弧度；项目系 xRot 与 java 同号）
      swingArmZ = Math.sin(swingT * Math.PI) * 0.4; // java zRot += sin(tπ)·(-0.4)，项目 zRot 取反
    }

    const override = this.stateId === 'sit' ? null : pose.itemOverride;
    const shownItem = EMOTE_HIDES_ITEMS.has(this.stateId) ? null : (override === undefined ? (this.actionItemId ?? this.heldItemId) : override);
    this.applyHeldItem(shownItem);
    this.applyOffhandItem(this.offhandItemId);
    const workState = this.stateId.startsWith('work_');
    this.offhandAnchor.visible = !EMOTE_HIDES_ITEMS.has(this.stateId) && !workState;
    const shownKind = itemKind(shownItem);
    const shownShield = Boolean(shownItem && ITEM_CATALOG[shownItem]?.shield);
    const offhandShield = Boolean(this.offhandItemId && ITEM_CATALOG[this.offhandItemId]?.shield);

    this.bodyGroup.position.y = 12 + pose.bob;
    this.bodyGroup.position.x = 0;
    this.bodyGroup.rotation.x = THREE.MathUtils.degToRad(pose.lean * 0.35);
    this.bodyGroup.rotation.z = THREE.MathUtils.degToRad(pose.roll);
    // 互动时会侧转身子对着宠物，退出后必须归零；挥臂时按原版 setupAttackAnimation 拧转身体（java yRot → 项目取反）。
    this.bodyGroup.rotation.y = -swingBodyYaw;
    this.headPivot.rotation.x = THREE.MathUtils.degToRad(pose.headX);
    this.headPivot.rotation.y = THREE.MathUtils.degToRad(pose.headY);
    this.headPivot.rotation.z = THREE.MathUtils.degToRad(pose.headZ);
    // 原版 HumanoidModel 待机细节（仅没有自定义手臂关键帧的状态生效：idle/walk/mine/place，且无互动 IK 覆盖）：
    // - 两臂随呼吸摆动（原版 AnimationUtils.bobModelPart）：zRot += ±(cos(age*0.09)*0.05+0.05)，xRot += ±sin(age*0.067)*0.05；
    // - 主/副手拿着物品时走 ArmPose.ITEM：整条手臂前抬 18°，摆臂幅度减半（xRot*0.5 - 18°）；
    // - mine/place 再叠加 setupAttackAnimation 算出的挥臂增量（见 update 开头的 swing* 变量）。
    // eat/drink 已有自编举到嘴边的关键帧，不再叠加这层原版基准（v2.1.14）。
    const vanillaBase = !this.foregroundPet.isActive
      && (this.stateId === 'idle' || this.stateId === 'walk' || this.stateId === 'mine'
        || this.stateId === 'place');
    const armSway = Math.cos((now / 50) * 0.09) * 0.05 + 0.05;
    const armSwayX = Math.sin((now / 50) * 0.067) * 0.05;
    const rightHoldsItem = Boolean(shownItem) && !shownShield;
    const leftHoldsItem = Boolean(this.offhandItemId) && !offhandShield && !workState
      && !EMOTE_HIDES_ITEMS.has(this.stateId);
    const leftArmX = vanillaBase && leftHoldsItem ? pose.armLx * 0.5 - 18 : pose.armLx;
    const rightArmX = vanillaBase && rightHoldsItem ? pose.armRx * 0.5 - 18 : pose.armRx;
    // 原版挥臂会改动两臂枢轴位置（java: 右臂 x=-cos(yaw)*5, z=sin(yaw)*5，左臂镜像）：
    // 枢轴基准本来就是 (±5,10,0)，所以每帧按 swingBodyYaw 写回，不挥臂时自然回到基准位。
    this.armRightPivot.position.set(-Math.cos(swingBodyYaw) * 5, 10, -Math.sin(swingBodyYaw) * 5);
    this.armLeftPivot.position.set(Math.cos(swingBodyYaw) * 5, 10, Math.sin(swingBodyYaw) * 5);

    this.armLeftPivot.rotation.x = THREE.MathUtils.degToRad(leftArmX)
      + (vanillaBase ? -armSwayX : 0) + swingBodyYaw;
    this.armLeftPivot.rotation.y = THREE.MathUtils.degToRad(pose.armLy) - swingBodyYaw;
    // 持盾时手臂略向外让开身体，物品才是“握在手里”，不是贴在胸口。
    // 盾牌不能跟着欢呼动作抬到头顶，否则会出画；有盾时这条手臂保持自然下垂。
    // 双手动作期间副手盾牌已经收起，左臂不能再按持盾状态锁死，否则 T 姿/耸肩会变成单手。
    const offhandCovered = offhandShield && !EMOTE_HIDES_ITEMS.has(this.stateId) && !workState;
    const cheerfulLeft = offhandCovered ? 0 : pose.armLz;
    const cheerfulRight = shownShield ? 0 : pose.armRz;
    this.armLeftPivot.rotation.z = THREE.MathUtils.degToRad(-cheerfulLeft + (offhandCovered ? 9 : 0))
      + (vanillaBase ? armSway : 0);
    this.elbowLeftPivot.rotation.x = THREE.MathUtils.degToRad(pose.armLElbow);
    this.elbowLeftPivot.rotation.z = THREE.MathUtils.degToRad(pose.armLElbowZ);
    this.armRightPivot.rotation.x = THREE.MathUtils.degToRad(rightArmX)
      + (vanillaBase ? armSwayX : 0) + swingArmX;
    // 原版挥臂：攻击臂 yRot 先 += bodyYaw（让位），最后再 += bodyYaw*2（java 共 3×）→ 项目系取反为 -3×。
    this.armRightPivot.rotation.y = THREE.MathUtils.degToRad(pose.armRy) - swingBodyYaw * 3;
    this.armRightPivot.rotation.z = THREE.MathUtils.degToRad(-cheerfulRight)
      - (vanillaBase ? armSway : 0) + swingArmZ;
    this.elbowRightPivot.rotation.x = THREE.MathUtils.degToRad(pose.armRElbow);
    this.elbowRightPivot.rotation.z = THREE.MathUtils.degToRad(pose.armRElbowZ);
    this.legLeftPivot.rotation.x = THREE.MathUtils.degToRad(pose.legLx);
    this.legLeftPivot.rotation.y = THREE.MathUtils.degToRad(pose.legLy);
    this.legRightPivot.rotation.x = THREE.MathUtils.degToRad(pose.legRx !== 0 ? pose.legRx : pose.legLx * -0.4);
    this.legRightPivot.rotation.y = THREE.MathUtils.degToRad(pose.legRy);
    this.kneeLeftPivot.rotation.x = THREE.MathUtils.degToRad(pose.legKnee);
    this.kneeRightPivot.rotation.x = THREE.MathUtils.degToRad(pose.legKnee);
    this.kneeLeftPivot.rotation.z = THREE.MathUtils.degToRad(pose.kneeLz);
    this.kneeRightPivot.rotation.z = THREE.MathUtils.degToRad(pose.kneeRz);
    this.legLeftPivot.visible = true;
    this.legRightPivot.visible = true;
    this.kneeLeftPivot.visible = true;
    this.kneeRightPivot.visible = true;
    // 角色左腿在 +X（画面右）、右腿在 -X（画面左）：向外展开分别是 +z / -z。
    this.legLeftPivot.rotation.z = THREE.MathUtils.degToRad(pose.legSpread + pose.legLz);
    this.legRightPivot.rotation.z = THREE.MathUtils.degToRad(-pose.legSpread + pose.legRz);

    // 方块/门/盾牌和副手物品只跟随手腕位置（itemAnchor 不继承前臂旋转）；
    // 扁平主手物品（工具/剑/食物/药水等）已挂在右手腕 cardGroup 上，随前臂一起摆动。
    this.bodyGroup.updateMatrixWorld(true);
    this.applyInteraction(now);
    HAND_POINT.copy(HAND_RIGHT);
    this.elbowRightPivot.localToWorld(HAND_POINT);
    this.bodyGroup.worldToLocal(HAND_POINT);
    this.itemAnchor.position.copy(HAND_POINT);
    HAND_POINT.copy(HAND_LEFT);
    this.elbowLeftPivot.localToWorld(HAND_POINT);
    this.bodyGroup.worldToLocal(HAND_POINT);
    this.offhandAnchor.position.copy(HAND_POINT);

    // 原版 block/block 第三人称显示：肩枢轴系里 Rx(75°)·Ry(45°) 的 6px 立方体（16×0.375），
    // 随整条手臂（肩+肘）一起摆；工作动作的方块道具也走这条正常持物路径。
    // blockGroup 挂在 itemAnchor（身体系腕点、无旋转）下，
    // 这里把“腕点→肩枢轴”的姿态链整体乘进去再分解回局部 TRS。
    HOLD_BLOCK_ARM.compose(this.armRightPivot.position, this.armRightPivot.quaternion, HOLD_ONE);
    HOLD_BLOCK_ELBOW.compose(this.elbowRightPivot.position, this.elbowRightPivot.quaternion, HOLD_ONE);
    HOLD_BLOCK_ANCHOR.makeTranslation(-this.itemAnchor.position.x, -this.itemAnchor.position.y, -this.itemAnchor.position.z);
    holdBasisMatrix(VANILLA_HOLD_BLOCK, HOLD_BASE, VANILLA_HOLD_BLOCK_SCALE);
    HOLD_LOCAL.copy(HOLD_BLOCK_ANCHOR)
      .multiply(HOLD_BLOCK_ARM)
      .multiply(HOLD_BLOCK_ELBOW)
      .multiply(HOLD_BLOCK_HANDPOINT)
      .multiply(HOLD_CARD_PIVOT_OFFSET)
      .multiply(HOLD_BASE);
    HOLD_LOCAL.decompose(this.blockGroup.position, this.blockGroup.quaternion, HOLD_SCALE);
    this.blockGroup.scale.copy(HOLD_SCALE);

    if (this.cardGroup.visible) {
      const handheld = shownKind === 'tool' || shownKind === 'weapon';
      // 原版第三人称主手（ItemInHandLayer + ItemTransform 的矩阵结果，见文件顶部常量注释）：
      //   handheld = 侧立的图标平面、剑尖/镐头朝前下方；generated = 图标平躺朝前；block 另算。
      // 进食/喝药/喂宠物也不再单独“锁脸朝向”——原版对 EAT/DRINK 同样回 ArmPose.ITEM，物品就按平持矩阵跟着手走。
      // cardGroup 在肘系里的位置 HAND_RIGHT(-1,-6,2) 相对枢轴系是 (-1,-10,2)，故本地矩阵左乘 T(1,10,-2) 换回枢轴系。
      // 自制动作帧的 itemRot 仍是在枢轴 z 轴上的转动（原版动作 idle/walk/mine/place/eat/drink 恒为 0）。
      HOLD_ROLL.makeRotationZ(THREE.MathUtils.degToRad(pose.itemRot));
      holdBasisMatrix(handheld ? VANILLA_HOLD_CARD.handheld : VANILLA_HOLD_CARD.generated, HOLD_BASE);
      HOLD_LOCAL.copy(HOLD_CARD_PIVOT_OFFSET).multiply(HOLD_ROLL).multiply(HOLD_BASE);
      HOLD_LOCAL.decompose(this.cardMesh.position, this.cardMesh.quaternion, HOLD_SCALE);
      this.cardMesh.scale.copy(HOLD_SCALE);
    }
    if (this.doorGroup.visible) {
      this.doorGroup.position.set(-0.3, -1.1, 2.15);
      this.doorGroup.rotation.set(0.04, -0.32, 0.12);
      this.doorGroup.scale.setScalar(0.76);
    }
    this.offhandMesh.position.set(offhandShield ? -0.8 : -0.2, offhandShield ? -2.3 : -1.2, offhandShield ? 2.1 : 2.0);
    this.offhandMesh.rotation.set(0.02, offhandShield ? -0.55 : 0.12, 0.06);
    this.offhandMesh.scale.set(offhandShield ? 0.78 : 1, offhandShield ? 0.78 : 1, 1);

    // 原版 ShieldModel：12×22 的竖向 plate，正面朝镜头并侧转，挂在左手外侧。
    this.shieldGroupMain.position.set(-1.2, 4.0, 2.35);
    this.shieldGroupMain.rotation.set(0.05, -0.45, -0.2);
    this.shieldGroupMain.scale.setScalar(0.58);
    this.shieldGroupOffhand.position.set(1.2, 4.0, 2.35);
    this.shieldGroupOffhand.rotation.set(0.05, 0.45, 0.2);
    this.shieldGroupOffhand.scale.setScalar(0.58);

    this.bodyGroup.scale.set(
      1 + pose.breathe * 0.004,
      1 + pose.breathe * 0.010,
      1 + pose.breathe * 0.004,
    );
    // 脸部表情：动作自带持续表情优先（睡/哭/怒/笑/打哈欠），否则在待机空档叠加一次短暂眨眼。
    // 只换正脸贴图，不改变任何骨骼角度，所以不会打断呼吸、持物或当前动作。
    let expression: FaceExpression = 'neutral';
    if (this.faceExpressionsEnabled) {
      const stateExpression = faceExpressionForState(this.stateId);
      if (stateExpression !== 'neutral') expression = stateExpression;
      else if (now < this.blinkUntil) expression = 'blink';
    }
    const faceMap = this.faceExpressions.textureFor(expression);
    if (this.skinMaterial.map !== faceMap) {
      this.skinMaterial.map = faceMap;
      this.skinMaterial.needsUpdate = true;
    }
    this.sitChair.visible = this.stateId === 'sit';
    if (this.foregroundPet.finished(now)) this.foregroundPet.hide();
    if (this.headOnly) this.applyHeadOnlyVisibility();
    this.renderer.render(this.scene, this.camera);
    this.resolveHitQuery();
  }
}
