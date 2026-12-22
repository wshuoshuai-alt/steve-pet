// 史蒂夫的互动姿态层：单膝跪地 + 头看宠物 + 双手 IK 到宠物锚点。
// 这一层不替换史蒂夫的动作系统：只覆盖腿、头和手臂，身体重心/呼吸仍用原有关键帧。
import * as THREE from 'three';
import type { PetAnchors } from './pet-anchors';
import { solveChain, aimPivot } from './chain-ik';
import type { ForegroundPetMode } from './foreground-pet';

export interface SteveRigRefs {
  body: THREE.Object3D;
  head: THREE.Object3D;
  armLeft: THREE.Object3D;
  elbowLeft: THREE.Object3D;
  armRight: THREE.Object3D;
  elbowRight: THREE.Object3D;
  legLeft: THREE.Object3D;
  kneeLeft: THREE.Object3D;
  legRight: THREE.Object3D;
  kneeRight: THREE.Object3D;
}

const D = Math.PI / 180;
const v = new THREE.Vector3();
const m = new THREE.Matrix4();
const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/** 单膝跪地：靠宠物那一侧的膝着地、另一条腿前脚掌撑地，重心压低 6 个单位。
 *  跪姿用两个固定 90° 关节，而不是让 IK 猜膝关节位置：髋高 5.8 + 大腿 6 = 膝盖正好贴地，
 *  前小腿 6 正好落到地面——四条边都是直角，才是"跪"该有的形状。
 *  腿的命名与原版 HumanoidModel 一致：legLeft 在 +X（角色左侧/画面右），legRight 在 -X。 */
export function stanceKneel(refs: SteveRigRefs, side: number, drop = 6.2): void {
  refs.body.position.y -= drop;
  // 单膝跪要弯腰探向宠物，否则只是"整体下沉"，看着像蹲马步。
  refs.body.rotation.x += 11 * D;
  // 身体侧转 1/4，侧脸对着宠物：正面镜头下跪姿会被前后压缩，转一点才看得出膝盖和手臂关系。
  refs.body.rotation.y = side * 22 * D;
  refs.body.updateMatrixWorld(true);

  const kneel = side > 0 ? refs.legLeft : refs.legRight;
  const kneelKnee = side > 0 ? refs.kneeLeft : refs.kneeRight;
  const front = side > 0 ? refs.legRight : refs.legLeft;
  const frontKnee = side > 0 ? refs.kneeRight : refs.kneeLeft;
  const bodyQuat = refs.body.getWorldQuaternion(new THREE.Quaternion());
  const dir = (x: number, y: number, z: number): THREE.Vector3 =>
    new THREE.Vector3(x, y, z).applyQuaternion(bodyQuat);

  // 后腿：大腿竖直向下（膝盖落地），小腿向后平放贴地。
  aimPivot(kneel, dir(0, -1, 0));
  aimPivot(kneelKnee, dir(0, 0, -1));
  // 前腿：大腿向前平伸，小腿竖直向下踩住地面。
  aimPivot(front, dir(0, 0, 1));
  aimPivot(frontKnee, dir(0, -1, 0));
  refs.body.updateMatrixWorld(true);
}

/** 头看宠物/食物：在身体局部坐标系里算偏航和俯仰，保留原动作的侧倾。
 *  史蒂夫模型朝 +Z（正对镜头），所以偏航用 atan2(x, z)；俯仰取负号才是"低头看"。 */
export function lookAtPet(refs: SteveRigRefs, target: THREE.Vector3): void {
  refs.body.updateWorldMatrix(true, false);
  const local = target.clone().applyMatrix4(m.copy(refs.body.matrixWorld).invert());
  const headLocal = refs.head.position;
  const dir = local.sub(headLocal);
  const horizontal = Math.hypot(dir.x, dir.z);
  const yaw = clamp(Math.atan2(dir.x, dir.z) * (180 / Math.PI), -48, 48);
  const pitch = clamp(-Math.atan2(dir.y, Math.max(0.001, horizontal)) * (180 / Math.PI), -22, 26);
  refs.head.rotation.set(pitch * D, yaw * D, 0);
}

export interface ArmTargets {
  left?: THREE.Vector3;
  right?: THREE.Vector3;
}

/** 手要落到的世界位置。gap 让手停在锚点外侧：摸头贴住，喂食留出食物厚度，抱持托在腹下。 */
export function armTargets(
  mode: ForegroundPetMode,
  anchors: PetAnchors,
  side: number,
  release = 0,
): ArmTargets {
  const leftShoulder = new THREE.Vector3(5, 22, 0);
  const rightShoulder = new THREE.Vector3(-5, 22, 0);
  const outward = (point: THREE.Vector3, shoulder: THREE.Vector3, gap: number): THREE.Vector3 => {
    const direction = shoulder.clone().sub(point);
    const length = direction.length();
    if (length < 1e-3) return point.clone();
    return point.clone().add(direction.multiplyScalar(gap / length));
  };

  if (mode === 'pet') {
    const target = outward(anchors.headTop, side > 0 ? leftShoulder : rightShoulder, 0.2);
    return side > 0 ? { left: target } : { right: target };
  }
  if (mode === 'feed') {
    // 食物在右手；嘴外留 1.0 个单位，食物卡片正好挡在口鼻前，不穿进嘴里。
    return { right: outward(anchors.mouth, rightShoulder, 1.0) };
  }
  if (mode === 'carry' || mode === 'putdown') {
    // 双手托臀：手落在宠物身体最低处（前腿/屁股一带），掌心朝上兜住它，
    // 而不是按在它背脊中段——那样看着像"抱相框"。
    const left = anchors.belly.clone().add(new THREE.Vector3(1.7, -2.9, -1.4));
    const right = anchors.belly.clone().add(new THREE.Vector3(-1.7, -2.9, -1.4));
    if (release > 0.01) {
      // 松手：手往身体两侧收回，不再按在宠物身上。
      left.lerp(new THREE.Vector3(7.4, 13, 3.4), release);
      right.lerp(new THREE.Vector3(-7.4, 13, 3.4), release);
    }
    return { left, right };
  }
  return {};
}

/** 把两只手 IK 到目标；返回每只手到目标的误差（调试/测试断言用）。 */
export function solveArms(refs: SteveRigRefs, targets: ArmTargets): { left?: number; right?: number } {
  const out: { left?: number; right?: number } = {};
  // 原版肩枢轴在 y=22、肘在 y=18：上臂段 4px，肘到腕底（手部锚点）6px。
  if (targets.left) out.left = solveChain(refs.armLeft, refs.elbowLeft, targets.left, new THREE.Vector3(0, -1, 0.2), 4, 6).error;
  if (targets.right) out.right = solveChain(refs.armRight, refs.elbowRight, targets.right, new THREE.Vector3(0, -1, 0.2), 4, 6).error;
  return out;
}

/** 肩到目标的距离：编排层据此决定要不要把宠物再拉近。 */
export function shoulderDistance(refs: SteveRigRefs, which: 'left' | 'right', target: THREE.Vector3): number {
  const shoulder = which === 'left' ? refs.armLeft : refs.armRight;
  refs.body.updateWorldMatrix(true, false);
  return shoulder.getWorldPosition(v.clone()).distanceTo(target);
}


