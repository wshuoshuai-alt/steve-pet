import type { Pose } from './model3d';

/**
 * Quark 4.0 的内置表情数据是“section / move / yoyo / pause”式的骨骼关键帧，
 * 不是逐帧贴图。这里把其中 16 个默认表情转成史蒂夫 3D rig 的归一化关键帧。
 * 挥手和敬礼已经由 model3d 中的现有动作覆盖，不在这里重复。
 */
type EmoteKey = { t: number; pose: Partial<Pose> };
type EmoteState = { cycleMs: number; keys: EmoteKey[] };

const state = (cycleMs: number, keys: EmoteKey[]): EmoteState => {
  // Quark 的关键帧是“改动量”，不是完整姿势快照。若某个中间关键帧没有重复写手臂/腿，
  // 原版会继续保持上一段姿态；这里把未写的字段向后继承，最后一个关键帧仍回到零。
  let carried: Partial<Pose> = {};
  const normalized = keys.map((key, index) => {
    if (index === keys.length - 1) return { t: key.t, pose: { ...key.pose } };
    carried = { ...carried, ...key.pose };
    return { t: key.t, pose: { ...carried } };
  });
  return { cycleMs, keys: normalized };
};

export const QUARK_EMOTES: Record<string, EmoteState> = {
  // 摇头：只动头部，左右小幅摆动。
  no: state(1200, [
    { t: 0, pose: { headY: 0 } },
    { t: 0.18, pose: { headY: 14, headX: 2 } },
    { t: 0.38, pose: { headY: -14, headX: 2 } },
    { t: 0.58, pose: { headY: 12, headX: 1 } },
    { t: 0.76, pose: { headY: -8, headX: 0 } },
    { t: 1, pose: { headY: 0, headX: 0 } },
  ]),

  // 点头：下巴上下点。
  yes: state(1100, [
    { t: 0, pose: { headX: 0 } },
    { t: 0.2, pose: { headX: 13, headY: 0 } },
    { t: 0.4, pose: { headX: -7 } },
    { t: 0.6, pose: { headX: 12 } },
    { t: 0.8, pose: { headX: -4 } },
    { t: 1, pose: { headX: 0 } },
  ]),

  // 欢呼：双臂向斜上方举成 V 字，连续弹动。
  cheer: state(2400, [
    { t: 0, pose: { bob: 0, lean: 0 } },
    { t: 0.12, pose: { bob: -1, lean: -4, headX: -8, armLx: -138, armRx: -138, armLz: -32, armRz: 32, armLElbow: -12, armRElbow: -12 } },
    { t: 0.22, pose: { bob: 1.4, lean: -8, headX: -10, armLx: -126, armRx: -126, armLz: -30, armRz: 30, armLElbow: -8, armRElbow: -8 } },
    { t: 0.34, pose: { bob: -1, lean: -4, headX: -8, armLx: -138, armRx: -138, armLz: -32, armRz: 32, armLElbow: -12, armRElbow: -12 } },
    { t: 0.46, pose: { bob: 1.4, lean: -8, headX: -10, armLx: -126, armRx: -126, armLz: -30, armRz: 30, armLElbow: -8, armRElbow: -8 } },
    { t: 0.58, pose: { bob: -1, lean: -4, headX: -8, armLx: -138, armRx: -138, armLz: -32, armRz: 32, armLElbow: -12, armRElbow: -12 } },
    { t: 0.7, pose: { bob: 1.2, lean: -7, headX: -9, armLx: -130, armRx: -130, armLz: -30, armRz: 30 } },
    { t: 0.86, pose: { bob: 0, lean: -2, armLx: -55, armRx: -55, armLz: -12, armRz: 12, armLElbow: -4, armRElbow: -4 } },
    { t: 1, pose: { bob: 0, lean: 0 } },
  ]),

  // 鼓掌：上臂内收到胸前，前臂向前伸，再靠内收幅度开合拍手。
  clap: state(2200, [
    { t: 0, pose: {} },
    { t: 0.16, pose: { armLx: -10, armRx: -10, armLz: 46, armRz: -46, armLElbow: -60, armRElbow: -60, headX: 3 } },
    { t: 0.3, pose: { armLz: 34, armRz: -34, armLElbow: -48, armRElbow: -48 } },
    { t: 0.42, pose: { armLz: 52, armRz: -52, armLElbow: -68, armRElbow: -68, headX: 2 } },
    { t: 0.54, pose: { armLz: 34, armRz: -34, armLElbow: -48, armRElbow: -48 } },
    { t: 0.66, pose: { armLz: 52, armRz: -52, armLElbow: -68, armRElbow: -68, headX: 3 } },
    { t: 0.84, pose: { armLx: -4, armRx: -4, armLz: 14, armRz: -14, armLElbow: -28, armRElbow: -28 } },
    { t: 1, pose: {} },
  ]),

  // 思考：右手托下巴，头向一侧歪。
  think: state(3000, [
    { t: 0, pose: { armRx: 0, armRy: 0, headZ: 0 } },
    { t: 0.16, pose: { armRx: -28, armRy: -12, armRz: 22, armRElbow: -118, headX: 5, headY: -4, headZ: 12 } },
    { t: 0.36, pose: { headZ: 20, headX: 7, armRx: -32, armRElbow: -124 } },
    { t: 0.52, pose: { headZ: 8, headY: 4, armRx: -26, armRElbow: -112 } },
    { t: 0.68, pose: { headZ: 18, headX: 6, armRx: -30, armRElbow: -120 } },
    { t: 0.84, pose: { headZ: 0, headY: 0, armRx: -14, armRElbow: -42 } },
    { t: 1, pose: {} },
  ]),

  // 向前指：右臂抬到肩高后向正前方伸出，不是向身体侧面平举。
  point: state(1500, [
    { t: 0, pose: { armRx: 0, armRz: 0 } },
    { t: 0.16, pose: { armRx: -92, armRz: 5, armRElbow: -2, headX: -2, lean: 1 } },
    { t: 0.72, pose: { armRx: -90, armRz: 4, armRElbow: -3, headX: -2, lean: 1 } },
    { t: 0.9, pose: { armRx: -44, armRz: 3, armRElbow: -2, headX: 0, lean: 0 } },
    { t: 1, pose: {} },
  ]),

  // 耸肩：双臂向外翻，肩膀抬起。
  shrug: state(1600, [
    { t: 0, pose: { bob: 0 } },
    { t: 0.18, pose: { bob: 1.4, armLx: -40, armRx: -40, armLz: -40, armRz: 40, armLElbow: -8, armRElbow: -8, headX: -5, headZ: 6 } },
    { t: 0.42, pose: { bob: 1.8, headX: -6, headZ: -4 } },
    { t: 0.68, pose: { bob: 1.4, headX: -5, headZ: 3 } },
    { t: 0.86, pose: { bob: 0.4, armLx: -12, armRx: -12, armLz: -18, armRz: 18 } },
    { t: 1, pose: {} },
  ]),

  // 甩头：右手抬起，头随节奏前后甩。
  headbang: state(4200, [
    { t: 0, pose: { armRx: 0, headX: 0 } },
    { t: 0.1, pose: { armRx: -178, armRz: 10, armRElbow: -6, headX: 0, lean: 0 } },
    { t: 0.18, pose: { headX: 28, lean: 3, bob: 1.2 } },
    { t: 0.27, pose: { headX: 66, lean: 7, bob: -0.8 } },
    { t: 0.36, pose: { headX: 8, lean: 1, bob: 0.2 } },
    { t: 0.45, pose: { headX: 62, lean: 6, bob: -0.6 } },
    { t: 0.54, pose: { headX: 5, lean: 1 } },
    { t: 0.63, pose: { headX: 60, lean: 5, bob: -0.5 } },
    { t: 0.72, pose: { headX: 4, lean: 1 } },
    { t: 0.84, pose: { armRx: -55, armRElbow: -3, headX: 0 } },
    { t: 1, pose: {} },
  ]),

  // 哭泣：双手抬到脸侧，头低下去抽泣。
  weep: state(5200, [
    { t: 0, pose: { headX: 0 } },
    { t: 0.1, pose: { armRx: -58, armRz: -32, armRElbow: -140, armLx: -10, armLz: -6, armLElbow: -30, headX: 22, bob: -1 } },
    { t: 0.22, pose: { headX: 34, headZ: -5, bob: -1.6 } },
    { t: 0.32, pose: { headX: 40, headZ: 4, bob: -1.2, armRx: -24, armRz: -12, armRElbow: -64 } },
    { t: 0.42, pose: { headX: 24, headZ: -4, bob: -1.4, armRx: -58, armRz: -32, armRElbow: -140 } },
    { t: 0.52, pose: { headX: 38, headZ: 5, bob: -1.8, armLx: -58, armLz: 32, armLElbow: -140 } },
    { t: 0.62, pose: { headX: 26, headZ: -3, bob: -1.2, armLx: -24, armLz: 12, armLElbow: -64 } },
    { t: 0.74, pose: { headX: 34, headZ: 3, bob: -1.4, armLx: -42, armLz: 24, armLElbow: -96 } },
    { t: 0.9, pose: { headX: 0, headZ: 0, armLx: -28, armRx: -28, armLz: 6, armRz: -6, armLElbow: -18, armRElbow: -18 } },
    { t: 1, pose: {} },
  ]),

  // 捂脸：右手盖到脸前，头低下去。
  facepalm: state(3400, [
    { t: 0, pose: { armRx: 0, headX: 0, headY: 0 } },
    { t: 0.16, pose: { armRx: -62, armRz: -30, armRElbow: -135, headX: 15, headY: 22, bob: -0.6 } },
    { t: 0.36, pose: { headY: 28, headX: 18, armRx: -68, armRElbow: -142 } },
    { t: 0.46, pose: { headY: 16, headX: 15 } },
    { t: 0.56, pose: { headY: 26, headX: 18 } },
    { t: 0.68, pose: { headY: 12, headX: 14 } },
    { t: 0.84, pose: { armRx: -40, armRElbow: -30, headX: 0, headY: 0 } },
    { t: 1, pose: {} },
  ]),

  // 跳舞：左右手交替举起，双腿跟着节奏交替抬膝。
  dance: state(2800, [
    { t: 0, pose: { bob: 0 } },
    { t: 0.12, pose: { bob: 1.2, armLx: -166, armRx: 0, armLz: -44, armRz: 2, armLElbow: -8, armRElbow: -2 } },
    { t: 0.24, pose: { bob: 1.8, armLx: 0, armRx: -166, armLz: 2, armRz: 44, legRx: -30, legRy: -10, headX: -5 } },
    { t: 0.36, pose: { bob: 1.2, armLx: -166, armRx: 0, armLz: -44, armRz: 2, legRx: 0, legRy: 0, headX: 0 } },
    { t: 0.48, pose: { bob: 1.8, armLx: 0, armRx: -166, armLz: 2, armRz: 44, legLx: -30, legLy: 10, headX: 5 } },
    { t: 0.6, pose: { bob: 1.2, armLx: -166, armRx: 0, armLz: -44, armRz: 2, legLx: 0, legLy: 0, headX: 0 } },
    { t: 0.72, pose: { bob: 1.6, armLx: 0, armRx: -166, armLz: 2, armRz: 44, legRx: -24, headX: -4 } },
    { t: 0.86, pose: { bob: 0.2, armLx: -45, armRx: -45, armLz: -6, armRz: 6, legRx: 0, legRy: 0, headX: 0 } },
    { t: 1, pose: {} },
  ]),

  // 嘻哈超人手势：左臂上抬、肘抬到脸侧，前臂横过眼前；右臂斜向上伸。
  dab: state(2600, [
    { t: 0, pose: { bob: 0, lean: 0 } },
    { t: 0.18, pose: { bob: 0.8, lean: 4, roll: -5, headX: 8, headY: 8, headZ: -16, armLx: -48, armLz: -132, armLElbow: 0, armLElbowZ: 138, armRx: 0, armRz: 128, armRElbow: 0 } },
    { t: 0.5, pose: { bob: 0.9, lean: 5, roll: -6, headX: 10, headY: 10, headZ: -18, armLx: -52, armLz: -136, armLElbowZ: 142, armRx: 0, armRz: 134 } },
    { t: 0.72, pose: { bob: 0.8, lean: 4, roll: -5, headX: 8, headY: 8, headZ: -16, armLx: -48, armLz: -132, armLElbowZ: 138, armRx: 0, armRz: 128 } },
    { t: 0.9, pose: { armLx: -10, armLz: -24, armLElbowZ: -18, armRz: 46, headX: 2, headY: 2, headZ: 0, lean: 2, bob: 0.2 } },
    { t: 1, pose: {} },
  ]),

  // T 型姿势：双臂向两侧平举。
  tpose: state(8000, [
    { t: 0, pose: { armLz: 0, armRz: 0 } },
    { t: 0.08, pose: { armLx: 0, armRx: 0, armLz: -90, armRz: 90, armLElbow: 0, armRElbow: 0, headX: 0 } },
    { t: 0.9, pose: { armLz: -90, armRz: 90 } },
    { t: 1, pose: {} },
  ]),

  // 模仿僵尸：双臂向前伸到胸口高度、略向外张，身体僵硬，头歪向一侧缓慢晃动。
  zombie: state(6000, [
    { t: 0, pose: { headZ: 0, armLx: 0, armRx: 0 } },
    { t: 0.1, pose: { armLx: -45, armRx: -45, armLz: -24, armRz: 24, armLElbow: -8, armRElbow: -8, headZ: 28, headX: 12, lean: 9, bob: -0.5 } },
    { t: 0.3, pose: { armLx: -40, armRx: -50, armLz: -22, armRz: 26, headZ: 32, lean: 10, bob: 0.2 } },
    { t: 0.45, pose: { armLx: -50, armRx: -40, armLz: -26, armRz: 22, headZ: 22, lean: 8, bob: -0.2 } },
    { t: 0.65, pose: { armLx: -45, armRx: -47, armLz: -24, armRz: 24, headZ: 30, lean: 10, bob: 0.1 } },
    { t: 0.82, pose: { armLx: -22, armRx: -24, armLz: -12, armRz: 12, headZ: 12, lean: 4 } },
    { t: 1, pose: { headZ: 0, armLx: 0, armRx: 0 } },
  ]),

  // 驱魔人姿势：头连续转一圈，身体保持不动。
  exorcist: state(8000, [
    { t: 0, pose: { headY: 0, headX: 0 } },
    { t: 0.1, pose: { headY: 0, headX: 3 } },
    { t: 0.3, pose: { headY: 90, headX: 3 } },
    { t: 0.5, pose: { headY: 180, headX: 3 } },
    { t: 0.7, pose: { headY: 270, headX: 3 } },
    { t: 0.9, pose: { headY: 360, headX: 3 } },
    { t: 1, pose: { headY: 360, headX: 0 } },
  ]),

  // 冲天姿势：双臂向斜上方举起，头向后仰，连续小幅弹动。
  jet: state(4200, [
    { t: 0, pose: { bob: 0, headX: 0 } },
    { t: 0.1, pose: { bob: 1, lean: -4, headX: -52, armLx: -168, armRx: -168, armLz: -48, armRz: 48, armLElbow: -8, armRElbow: -8 } },
    { t: 0.2, pose: { headX: -60, armLx: -174, armRx: -174 } },
    { t: 0.3, pose: { headX: -56, armLx: -170, armRx: -170 } },
    { t: 0.4, pose: { headX: -60, armLx: -174, armRx: -174 } },
    { t: 0.5, pose: { headX: -56, armLx: -170, armRx: -170 } },
    { t: 0.82, pose: { headX: -14, armLx: -58, armRx: -58, armLz: -10, armRz: 10 } },
    { t: 1, pose: {} },
  ]),
};
