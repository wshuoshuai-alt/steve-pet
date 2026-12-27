import type { Pose } from './model3d';

/**
 * v2.1.29 新增动作关键帧：从原版骨骼（头/躯干/双臂/双腿）角度出发编排，
 * 与 Quark 表情同用“未写字段向后继承、最后一帧回零”的格式，避免把大量数据塞进 model3d.ts。
 */
type ExtraKey = { t: number; pose: Partial<Pose> };
export interface ExtraActionState {
  cycleMs: number;
  keys: ExtraKey[];
}

const state = (cycleMs: number, keys: ExtraKey[]): ExtraActionState => {
  let carried: Partial<Pose> = {};
  const normalized = keys.map((key, index) => {
    if (index === keys.length - 1) return { t: key.t, pose: { ...key.pose } };
    carried = { ...carried, ...key.pose };
    return { t: key.t, pose: { ...carried } };
  });
  return { cycleMs, keys: normalized };
};

// 双手叉腰：上臂略外展后收，肘部弯曲把前臂压向腰侧。
const HANDS_ON_HIPS: Partial<Pose> = {
  armLx: 8, armLz: -24, armLElbow: -20, armLElbowZ: -65,
  armRx: 8, armRz: 24, armRElbow: -20, armRElbowZ: 65,
};

const STRETCH_KEYS: ExtraKey[] = [
  { t: 0, pose: {} },
  { t: 0.18, pose: { armLx: -70, armRx: -70, armLz: -20, armRz: 20, armLElbow: -18, armRElbow: -18, headX: -4 } },
  { t: 0.42, pose: { bob: 1.6, lean: -10, headX: -16, armLx: -172, armRx: -172, armLz: -26, armRz: 26, armLElbow: -10, armRElbow: -10, legKnee: 3 } },
  { t: 0.58, pose: { bob: 1.9, lean: -12, headX: -18, armLx: -176, armRx: -176, armLz: -28, armRz: 28, armLElbow: -8, armRElbow: -8 } },
  { t: 0.76, pose: { bob: 0.8, lean: -5, headX: -8, armLx: -110, armRx: -110, armLz: -34, armRz: 34, armLElbow: -16, armRElbow: -16 } },
  { t: 0.88, pose: { armLx: -30, armRx: -30, armLz: -12, armRz: 12, armLElbow: -8, armRElbow: -8 } },
  { t: 1, pose: {} },
];

const YAWN_KEYS: ExtraKey[] = [
  { t: 0, pose: {} },
  { t: 0.16, pose: { armRx: -34, armRz: -20, armRElbow: -85, armRElbowZ: 6, headX: -8, lean: -3, bob: 0.4 } },
  { t: 0.34, pose: { armRx: -48, armRz: -28, armRElbow: -112, armRElbowZ: 8, headX: -16, headZ: 3, lean: -5, bob: 0.8 } },
  { t: 0.54, pose: { armRx: -50, armRz: -28, armRElbow: -114, armRElbowZ: 8, headX: -18, headZ: 4, lean: -6, bob: 0.9 } },
  { t: 0.72, pose: { armRx: -42, armRz: -24, armRElbow: -100, armRElbowZ: 8, headX: -8, headZ: 2, lean: -3, bob: 0.5 } },
  { t: 0.88, pose: { armRx: -20, armRz: -10, armRElbow: -40, armRElbowZ: 4, headX: -2, headZ: 0, lean: 0, bob: 0.1 } },
  { t: 1, pose: {} },
];

export const EXTRA_ACTION_DEFINITIONS: Record<string, ExtraActionState> = {
  // 鞠躬：身体前倾、低头，双手自然垂向身前；停一下再起身。
  bow: state(1700, [
    { t: 0, pose: {} },
    { t: 0.14, pose: { lean: 8, headX: 8, armLx: -8, armRx: -8, armLz: -6, armRz: 6 } },
    { t: 0.38, pose: { lean: 38, headX: 26, bob: -1.2, armLx: 12, armRx: 12, armLz: -4, armRz: 4, armLElbow: -8, armRElbow: -8, legKnee: 6 } },
    { t: 0.58, pose: { lean: 40, headX: 28, bob: -1.4, armLx: 14, armRx: 14, armLz: -4, armRz: 4, armLElbow: -8, armRElbow: -8, legKnee: 6 } },
    { t: 0.8, pose: { lean: 18, headX: 12, bob: -0.4, armLx: 4, armRx: 4, armLz: -2, armRz: 2, legKnee: 2 } },
    { t: 1, pose: {} },
  ]),

  // 敬礼：右臂抬到额侧、肘部折叠，停稳片刻再放下。
  salute: state(1500, [
    { t: 0, pose: {} },
    { t: 0.16, pose: { headX: -3, armRx: -96, armRz: 32, armRElbow: -128, armRElbowZ: 18 } },
    { t: 0.38, pose: { headX: -4, armRx: -99, armRz: 30, armRElbow: -132, armRElbowZ: 20 } },
    { t: 0.72, pose: { headX: -3, armRx: -96, armRz: 32, armRElbow: -128, armRElbowZ: 18 } },
    { t: 0.88, pose: { armRx: -44, armRz: 18, armRElbow: -55, armRElbowZ: 8 } },
    { t: 1, pose: {} },
  ]),

  // 叉腰生气：双手叉腰、身体前压，左右脚轮流跺地。
  angry: state(2400, [
    { t: 0, pose: {} },
    { t: 0.12, pose: { lean: 10, headX: 12, headZ: 4, legSpread: 8, legKnee: 6, bob: -0.8, ...HANDS_ON_HIPS } },
    { t: 0.24, pose: { lean: 12, headX: 14, legSpread: 8, legKnee: 16, bob: -1.5, legRx: -26, ...HANDS_ON_HIPS } },
    { t: 0.36, pose: { lean: 10, headX: 10, legSpread: 8, legKnee: 4, bob: 0, legRx: 0, ...HANDS_ON_HIPS } },
    { t: 0.5, pose: { lean: 12, headX: 13, legSpread: 8, legKnee: 16, bob: -1.5, legLx: -26, ...HANDS_ON_HIPS } },
    { t: 0.64, pose: { lean: 10, headX: 10, legSpread: 8, legKnee: 4, bob: 0, legLx: 0, ...HANDS_ON_HIPS } },
    { t: 0.8, pose: { lean: 8, headX: 8, legSpread: 6, legKnee: 2, bob: -0.3, ...HANDS_ON_HIPS } },
    { t: 1, pose: {} },
  ]),

  // 叉腰得意：双手叉腰、上身后仰、下巴抬高，脑袋轻轻左右晃。
  smug: state(2200, [
    { t: 0, pose: {} },
    { t: 0.15, pose: { lean: -9, headX: -12, headZ: 4, bob: 0.4, ...HANDS_ON_HIPS } },
    { t: 0.36, pose: { lean: -11, headX: -14, headZ: 8, bob: 0.8, ...HANDS_ON_HIPS } },
    { t: 0.58, pose: { lean: -9, headX: -11, headZ: -6, bob: 0.4, ...HANDS_ON_HIPS } },
    { t: 0.78, pose: { lean: -6, headX: -8, headZ: 2, bob: 0, ...HANDS_ON_HIPS } },
    { t: 1, pose: {} },
  ]),

  // 原地起跳：下蹲蓄力 → 腾空举臂 → 落地屈膝缓冲。
  jump: state(1100, [
    { t: 0, pose: {} },
    { t: 0.16, pose: { lean: 10, headX: 8, bob: -3.2, legKnee: 34, armLx: 20, armRx: 20, armLz: -10, armRz: 10 } },
    { t: 0.3, pose: { lean: -6, headX: -8, bob: 6.2, legKnee: 4, legLx: -8, legRx: -8, armLx: -150, armRx: -150, armLz: -24, armRz: 24, armLElbow: -12, armRElbow: -12 } },
    { t: 0.44, pose: { lean: -2, headX: -4, bob: 7.4, legKnee: 2, legLx: -12, legRx: -12, armLx: -160, armRx: -160, armLz: -28, armRz: 28 } },
    { t: 0.6, pose: { lean: 4, headX: 4, bob: 2.2, legKnee: 10, legLx: -4, legRx: -4, armLx: -80, armRx: -80, armLz: -18, armRz: 18 } },
    { t: 0.74, pose: { lean: 14, headX: 14, bob: -3.6, legKnee: 40, legLx: 0, legRx: 0, armLx: -30, armRx: -30, armLz: -8, armRz: 8 } },
    { t: 0.88, pose: { lean: 6, headX: 6, bob: -1.2, legKnee: 14, armLx: -8, armRx: -8 } },
    { t: 1, pose: {} },
  ]),

  // 伸懒腰：双臂向上举过头顶、上身后仰。
  stretch: state(2600, STRETCH_KEYS),
  // 打哈欠：右手掩嘴、仰头。
  yawn: state(2600, YAWN_KEYS),

  // 站着打盹：头一点点垂下去，最后猛地惊醒抬头，再慢慢回正。
  doze: state(3600, [
    { t: 0, pose: {} },
    { t: 0.14, pose: { headX: 8, lean: 2, bob: -0.3 } },
    { t: 0.3, pose: { headX: 18, lean: 5, bob: -0.8, headZ: 4 } },
    { t: 0.46, pose: { headX: 28, lean: 8, bob: -1.3, headZ: 7, armLx: -4, armRx: -4 } },
    { t: 0.6, pose: { headX: 36, lean: 11, bob: -1.7, headZ: 9, armLx: -6, armRx: -6 } },
    { t: 0.7, pose: { headX: -7, lean: -4, bob: 1.4, headZ: -2, armLx: -22, armRx: -22, armLz: -10, armRz: 10 } },
    { t: 0.82, pose: { headX: 6, lean: 1, bob: 0.2, headZ: 1, armLx: -6, armRx: -6, armLz: -2, armRz: 2 } },
    { t: 0.92, pose: { headX: 1, lean: 0, bob: 0 } },
    { t: 1, pose: {} },
  ]),

  // 待机小动作：左右张望 / 换重心 / 挠头（不隐藏手持物，不打断空闲节奏）。
  idle_look: state(1800, [
    { t: 0, pose: {} },
    { t: 0.14, pose: { headY: -6, headX: -2, headZ: -2 } },
    { t: 0.36, pose: { headY: -28, headX: -4, headZ: -3 } },
    { t: 0.5, pose: { headY: -24, headX: -3, headZ: -2 } },
    { t: 0.7, pose: { headY: 26, headX: -4, headZ: 3 } },
    { t: 0.84, pose: { headY: 16, headX: -2, headZ: 2 } },
    { t: 1, pose: {} },
  ]),
  idle_weight: state(2000, [
    { t: 0, pose: {} },
    { t: 0.18, pose: { roll: 3, lean: 1, bob: -0.5, legSpread: 2, armLz: -5, armRz: 5, headZ: -3 } },
    { t: 0.42, pose: { roll: 4.5, lean: 1.5, bob: -0.9, legSpread: 3, armLz: -7, armRz: 7, headZ: -4, legKnee: 4 } },
    { t: 0.62, pose: { roll: 0, lean: 0, bob: 0.3, legSpread: 0, armLz: 0, armRz: 0, headZ: 0, legKnee: 0 } },
    { t: 0.8, pose: { roll: -4, lean: 1.2, bob: -0.6, legSpread: 2.5, armLz: -6, armRz: 6, headZ: 3, legKnee: 3 } },
    { t: 1, pose: {} },
  ]),
  idle_scratch: state(1900, [
    { t: 0, pose: {} },
    { t: 0.16, pose: { armRx: -128, armRz: 38, armRElbow: -108, armRElbowZ: 10, headZ: 6, headX: 2, lean: 2 } },
    { t: 0.34, pose: { armRElbow: -100, armRElbowZ: 4, headZ: 8, headX: 4 } },
    { t: 0.52, pose: { armRElbow: -112, armRElbowZ: 12, headZ: 5, headX: 1 } },
    { t: 0.7, pose: { armRElbow: -102, armRElbowZ: 6, headZ: 7, headX: 3 } },
    { t: 0.86, pose: { armRx: -50, armRz: 18, armRElbow: -48, armRElbowZ: 0, headZ: 2 } },
    { t: 1, pose: {} },
  ]),
  idle_stretch: state(2600, STRETCH_KEYS),
  idle_yawn: state(2600, YAWN_KEYS),

  // 点击随机反馈：小跳 / 点头（由脚本按表情动作直接播放，不占动作菜单）。
  click_hop: state(900, [
    { t: 0, pose: {} },
    { t: 0.18, pose: { bob: -2.2, legKnee: 26, lean: 5, armLx: 10, armRx: 10, armLz: -8, armRz: 8 } },
    { t: 0.42, pose: { bob: 4.8, legKnee: 2, lean: -3, headX: -4, armLx: -36, armRx: -36, armLz: -18, armRz: 18 } },
    { t: 0.64, pose: { bob: 1.2, legKnee: 10, lean: 2, headX: 2, armLx: -10, armRx: -10, armLz: -8, armRz: 8 } },
    { t: 0.82, pose: { bob: -1.8, legKnee: 22, lean: 4, armLx: 6, armRx: 6, armLz: -4, armRz: 4 } },
    { t: 1, pose: {} },
  ]),
  click_nod: state(1000, [
    { t: 0, pose: {} },
    { t: 0.16, pose: { headX: 14, headZ: 3, bob: 0.5, armLx: -4, armRx: -4 } },
    { t: 0.34, pose: { headX: -5, headZ: 2, bob: 0.1 } },
    { t: 0.52, pose: { headX: 12, headZ: -2, bob: 0.4 } },
    { t: 0.7, pose: { headX: -2, headZ: -1 } },
    { t: 0.85, pose: { headX: 5, headZ: 0 } },
    { t: 1, pose: {} },
  ]),
};