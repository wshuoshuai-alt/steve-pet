// 宠物接触锚点：头顶、嘴、前胸、腹下、臀部、背，全部从 geo cube 的真实几何盒算出来。
// 不手写死坐标——头一抬、身一弓，锚点自动跟着骨骼走，史蒂夫的手才可能"始终贴在头上"。
import * as THREE from 'three';
import type { PetSpecies } from '../../shared/mc-catalog';
import type { PetRig } from './geo-rig';

export type AnchorKey = 'headTop' | 'headCenter' | 'mouth' | 'chest' | 'belly' | 'rear' | 'back' | 'bodyCenter';

/** 各物种的关键 cube 索引（索引即 geo 数据里的 cubes[i]，与 ModelStudio 的部件编号一致）。 */
const PARTS: Record<PetSpecies, { head: number; muzzle: number; body: number }> = {
  wolf: { head: 0, muzzle: 3, body: 0 },
  cat: { head: 0, muzzle: 1, body: 0 },
  cow: { head: 0, muzzle: 0, body: 0 },
  sheep: { head: 0, muzzle: 0, body: 0 },
  chicken: { head: 0, muzzle: 0, body: 0 },
  pig: { head: 0, muzzle: 1, body: 0 },
};

const box = new THREE.Box3();
const matrix = new THREE.Matrix4();
const vec = new THREE.Vector3();

/** cube 在 rig.root 局部坐标系里的包围盒（模型单位，脚底 y=0）。 */
function localBox(rig: PetRig, bone: string, index: number): THREE.Box3 | undefined {
  const group = rig.bones.get(bone);
  const mesh = group?.children[index] as THREE.Mesh | undefined;
  if (!mesh) return undefined;
  mesh.geometry.computeBoundingBox();
  const geometryBox = mesh.geometry.boundingBox;
  if (!geometryBox) return undefined;
  box.copy(geometryBox);
  matrix.copy(rig.root.matrixWorld).invert().multiply(mesh.matrixWorld);
  return box.applyMatrix4(matrix).clone();
}

function point(b: THREE.Box3, x: number, y: number, z: number): THREE.Vector3 {
  const min = b.min;
  const max = b.max;
  return new THREE.Vector3(
    min.x + (max.x - min.x) * x,
    min.y + (max.y - min.y) * y,
    min.z + (max.z - min.z) * z,
  );
}

export interface PetAnchors {
  headTop: THREE.Vector3;
  headCenter: THREE.Vector3;
  mouth: THREE.Vector3;
  chest: THREE.Vector3;
  belly: THREE.Vector3;
  rear: THREE.Vector3;
  back: THREE.Vector3;
  bodyCenter: THREE.Vector3;
}

/** 计算 rig.root 局部坐标下的锚点（调用前请先 updateMatrixWorld）。 */
export function computePetAnchors(rig: PetRig, species: PetSpecies): PetAnchors {
  rig.root.updateMatrixWorld(true);
  const parts = PARTS[species];
  const head = localBox(rig, 'head', parts.head);
  const muzzle = localBox(rig, 'head', parts.muzzle);
  const body = localBox(rig, 'body', parts.body);
  const upper = species === 'wolf' ? localBox(rig, 'upperBody', 0) : undefined;

  const headCenter = head ? point(head, 0.5, 0.5, 0.5) : new THREE.Vector3(0, 11, 0);
  const headTop = head ? point(head, 0.5, 1, 0.5) : headCenter.clone().add(new THREE.Vector3(0, 3, 0));
  const mouth = muzzle
    ? point(muzzle, 0.5, 0.45, 0)   // 口鼻 cube 的 -Z 面 = 嘴
    : headCenter.clone().add(new THREE.Vector3(0, -1.5, -3.5));

  const bodyBox = body ?? upper;
  const belly = bodyBox ? point(bodyBox, 0.5, 0, 0.35) : new THREE.Vector3(0, 4, 0);
  const chest = bodyBox ? point(bodyBox, 0.5, 0.45, 0) : belly.clone();
  const rear = bodyBox ? point(bodyBox, 0.5, 0.55, 1) : belly.clone();
  const back = bodyBox ? point(bodyBox, 0.5, 1, 0.5) : belly.clone();
  const bodyCenter = bodyBox ? point(bodyBox, 0.5, 0.5, 0.5) : belly.clone();

  // 胸口挂点拆成"腹下前/腹下后"两个，抱持时两只手分别托住。
  return { headTop, headCenter, mouth, chest, belly, rear, back, bodyCenter };
}

/** 把 root 局部锚点转到场景世界坐标。 */
export function anchorsToWorld(rig: PetRig, anchors: PetAnchors): PetAnchors {
  rig.root.updateMatrixWorld(true);
  const out = {} as PetAnchors;
  for (const key of Object.keys(anchors) as AnchorKey[]) {
    out[key] = rig.root.localToWorld(anchors[key].clone());
  }
  return out;
}

/** 取锚点的世界坐标（单项，避免整包转换）。 */
export function anchorToWorld(rig: PetRig, local: THREE.Vector3): THREE.Vector3 {
  return rig.root.localToWorld(local.clone());
}

/** 调试/测试用：读锚点时顺手算一个向外的方向（从身体中轴指向该点）。 */
export function outwardFrom(anchors: PetAnchors, key: AnchorKey): THREE.Vector3 {
  const target = anchors[key];
  const center = anchors.bodyCenter;
  return vec.copy(target).sub(center).normalize().clone();
}
