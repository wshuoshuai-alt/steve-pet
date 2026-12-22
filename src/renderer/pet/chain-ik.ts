// 两段链解析 IK：史蒂夫的手（原版肩枢轴 y=22 → 肘 y=18 → 腕底 y=12，即 4 + 6）和腿（6 + 6）都按这套解。
// 关键点：直接把世界朝向写进 pivot 四元数，而不是反推欧拉角——欧拉角受轴序限制，
// 反推会在大幅抬臂时解不出来，手永远差一截，退化成"各站各的"。
import * as THREE from 'three';

const DOWN = new THREE.Vector3(0, -1, 0);

export interface ChainSolution {
  /** 链末端实际到达的世界点（已受臂展限制）。 */
  end: THREE.Vector3;
  /** 链末端到目标点的剩余误差（单位：模型像素）。 */
  error: number;
  /** 肩/髋到目标点的原始距离，调用方用它判断"够不够得着"。 */
  rawDistance: number;
  /** 实际使用的距离（夹在 [min, max] 内）。 */
  usedDistance: number;
}

function worldQuatOf(object: THREE.Object3D, target: THREE.Quaternion): THREE.Quaternion {
  const parent = object.parent;
  if (!parent) return target.identity();
  parent.getWorldQuaternion(target);
  return target;
}

/** 把 object 局部 -Y 指到世界方向 dirWorld 上（保留父级朝向）。 */
function aimAt(object: THREE.Object3D, dirWorld: THREE.Vector3): void {
  const parentWorld = worldQuatOf(object, new THREE.Quaternion());
  const current = DOWN.clone().applyQuaternion(parentWorld);
  const delta = new THREE.Quaternion().setFromUnitVectors(current.normalize(), dirWorld.clone().normalize());
  const desiredWorld = delta.multiply(parentWorld);
  object.quaternion.copy(parentWorld.invert().multiply(desiredWorld));
  object.updateWorldMatrix(false, false);
}

function endOfMid(mid: THREE.Object3D, segB: number): THREE.Vector3 {
  return mid.localToWorld(new THREE.Vector3(0, -segB, 0));
}

/** 解两段链。
 * @param root 肩/髋 pivot（局部 -Y 指向下一段）
 * @param mid  肘/膝 pivot（同样局部 -Y 指向末端）
 * @param target 末端的世界目标点
 * @param pole 弯曲极点方向（世界向量，膝/肘朝这个方向折）
 */
export function solveChain(
  root: THREE.Object3D,
  mid: THREE.Object3D,
  target: THREE.Vector3,
  pole: THREE.Vector3,
  segA = 6,
  segB = 6,
): ChainSolution {
  root.updateWorldMatrix(true, false);
  const rootPos = root.getWorldPosition(new THREE.Vector3());
  const raw = target.clone().sub(rootPos);
  const rawDistance = raw.length();
  const maxDistance = segA + segB - 0.2;
  const minDistance = Math.abs(segA - segB) + 0.5;
  const usedDistance = Math.min(maxDistance, Math.max(minDistance, rawDistance));
  const dir = raw.lengthSq() > 1e-6
    ? raw.clone().normalize()
    : new THREE.Vector3(0, -1, 0);

  // 肘/膝方向：极点在垂直于目标方向上的分量；退化时取"朝镜头"兜底，避免 NaN。
  const poleDir = pole.clone().normalize();
  const off = poleDir.clone().sub(dir.clone().multiplyScalar(poleDir.dot(dir)));
  if (off.lengthSq() < 1e-6) {
    off.set(0, 0, 1).sub(dir.clone().multiplyScalar(dir.z));
    if (off.lengthSq() < 1e-6) off.set(0, 0, 1);
  }
  off.normalize();

  const cosA = (segA * segA + usedDistance * usedDistance - segB * segB) / (2 * segA * usedDistance);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  const elbow = rootPos.clone()
    .add(dir.clone().multiplyScalar(segA * cosA))
    .add(off.multiplyScalar(segA * sinA));

  aimAt(root, elbow.clone().sub(rootPos));
  mid.updateWorldMatrix(true, false);
  const elbowActual = mid.getWorldPosition(new THREE.Vector3());
  const toEnd = target.clone().sub(elbowActual);
  if (toEnd.lengthSq() < 1e-6) toEnd.copy(elbowActual.clone().sub(rootPos));
  aimAt(mid, toEnd);

  mid.updateWorldMatrix(true, false);
  const end = endOfMid(mid, segB);
  return {
    end,
    error: end.distanceTo(target),
    rawDistance,
    usedDistance,
  };
}

/** 只改一个 pivot 的世界朝向（用于手腕/脚踝的朝向微调）。 */
export function aimPivot(object: THREE.Object3D, dirWorld: THREE.Vector3): void {
  aimAt(object, dirWorld);
}
