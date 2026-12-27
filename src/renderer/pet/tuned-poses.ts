// 用户固化姿态：四套数据逐字来自用户调好的编辑器导出（狗_站立/狗_坐姿/猫_站姿/猫_坐姿.txt）。
// 禁止再按"原版动画"二次推导或微调——用户已明确要求所见即所得、不擅自改动。
//
// 编辑器渲染语义（pet-pose-editor/index.html applyState）：
//   group.position = p（模型空间绝对坐标），group.rotation = r（三轴，度），
//   cube.position = base + off（base = origin + size/2 - pivot），
//   cube.rotation = rot（三轴，度），cube.scale = scale。
// 这里原样固化，运行时逐帧复现；动画只作为小幅增量叠加（见 applyTunedPose 的 delta）。
import * as THREE from 'three';
import { PET_GEOMETRY } from '../../shared/pet-geo';
import type { PetRig } from './geo-rig';
import type { RigPose } from './pet-pose';

export type Vec3 = [number, number, number];
export type TunedSpecies = 'wolf' | 'cat';
export type TunedSlot = 'stand' | 'sit';
export interface TunedCube { off: Vec3; rot: Vec3; scale: Vec3; hidden: boolean }
export interface TunedBone { p: Vec3; r: Vec3; hidden: boolean; cubes: TunedCube[] }
export type TunedPose = Record<string, TunedBone>;

/** 旧格式（每骨骼 {p,r,meshRot,hidden}）→ 统一结构。
 *  r 是骨骼节点绕 X 的角度；meshRot 落到该骨骼每块 cube 的 rot.x。 */
function fromOld(
  species: TunedSpecies,
  map: Record<string, { p: Vec3; r: number; meshRot: number; hidden?: boolean }>,
): TunedPose {
  const out: TunedPose = {};
  for (const b of PET_GEOMETRY[species].bones) {
    const o = map[b.name] ?? { p: [...b.pivot] as Vec3, r: 0, meshRot: 0 };
    out[b.name] = {
      p: [...o.p] as Vec3,
      r: [o.r, 0, 0],
      hidden: !!o.hidden,
      cubes: b.cubes.map(() => ({
        off: [0, 0, 0] as Vec3,
        rot: [o.meshRot, 0, 0] as Vec3,
        scale: [1, 1, 1] as Vec3,
        hidden: false,
      })),
    };
  }
  return out;
}

// ---- 狗 / 狼（旧格式，逐字来自 狗_站立.txt / 狗_坐姿.txt）----
const WOLF_STAND = fromOld('wolf', {
  head:      { p: [-1.5, 10.5, -7],   r: 0, meshRot: 0 },
  body:      { p: [-0.5, 12.5, -0.5], r: 0, meshRot: 90 },
  upperBody: { p: [-1.5, 10, 2],      r: 0, meshRot: 0 },
  leg0:      { p: [-2.5, 8, 7],       r: 0, meshRot: 0 },
  leg1:      { p: [0.5, 8, 7],        r: 0, meshRot: 0 },
  leg2:      { p: [-2.5, 8, -4],      r: 0, meshRot: 0 },
  leg3:      { p: [0.5, 8, -4],       r: 0, meshRot: 0 },
  tail:      { p: [-1, 13, 7],        r: -24.5, meshRot: -22.5 },
});
const WOLF_SIT = fromOld('wolf', {
  head:      { p: [-1.5, 10.5, -7],   r: 0, meshRot: 0 },
  body:      { p: [-0.5, 10.5, -3],   r: 0, meshRot: 123.5 },
  upperBody: { p: [-1.5, 4.5, 2],     r: 0, meshRot: 31.5 },
  leg0:      { p: [-3, 5, 0],         r: 3, meshRot: 87 },
  leg1:      { p: [0, 5, 0],          r: 0, meshRot: 87 },
  leg2:      { p: [-3, 8, -6],        r: 0, meshRot: 0 },
  leg3:      { p: [0, 8, -6],         r: 0, meshRot: 0 },
  tail:      { p: [-1.5, 7, 9.5],     r: 0, meshRot: 96 },
});

// ---- 猫（站姿：来自 猫_站姿.txt，尾巴两节按工作台导出 v2 姿态重调）----
const CAT_STAND = fromOld('cat', {
  body:      { p: [0, 7, 1],        r: 0, meshRot: 90 },
  head:      { p: [0, 9, -9],       r: 0, meshRot: 0 },
  tail1:     { p: [0, 10.5, 11],    r: 0, meshRot: -50.5 },
  tail2:     { p: [0, 2.5, 17.5],   r: 180, meshRot: 48.5 },
  backLegL:  { p: [1.1, 6, 7],      r: 0, meshRot: 0 },
  backLegR:  { p: [-1.1, 6, 7],     r: 0, meshRot: 0 },
  frontLegL: { p: [1.2, 10, -4],    r: 0, meshRot: 0 },
  frontLegR: { p: [-1.2, 10, -4],   r: 0, meshRot: 0 },
});

// ---- 猫坐姿：v2 格式，逐字来自 猫_坐姿.txt（含 body 的 off/scale、尾节 rot）----
const cube = (rot: Vec3, off: Vec3 = [0, 0, 0], scale: Vec3 = [1, 1, 1]): TunedCube =>
  ({ off, rot, scale, hidden: false });
const CAT_SIT: TunedPose = {
  body: {
    p: [0, 6, 0.5], r: [40, 0, 0], hidden: false,
    cubes: [cube([90, 0, 0], [0, 0, -1], [1, 0.9, 1])],
  },
  head: {
    p: [0, 12, -7], r: [0, 0, 0], hidden: false,
    cubes: [cube([0, 0, 0]), cube([0, 0, 0]), cube([0, 0, 0]), cube([0, 0, 0])],
  },
  tail1: { p: [0, -1, 8], r: [-135, 0, 0], hidden: false, cubes: [cube([69, 0, 0])] },
  tail2: { p: [0, 0.5, 18], r: [152, 0, 0], hidden: false, cubes: [cube([62.5, 0, 0])] },
  backLegL:  { p: [1.1, 1, 4],  r: [90, 0, 0], hidden: false, cubes: [cube([0, 0, 0])] },
  backLegR:  { p: [-1.1, 1, 4], r: [90, 0, 0], hidden: false, cubes: [cube([0, 0, 0])] },
  frontLegL: { p: [2, 10, -4],  r: [0, 0, 0],  hidden: false, cubes: [cube([0, 0, 0])] },
  frontLegR: { p: [-2, 10, -4], r: [0, 0, 0],  hidden: false, cubes: [cube([0, 0, 0])] },
};

const TABLE: Record<TunedSpecies, Record<TunedSlot, TunedPose>> = {
  wolf: { stand: WOLF_STAND, sit: WOLF_SIT },
  cat:  { stand: CAT_STAND,  sit: CAT_SIT },
};
export function tunedPose(species: TunedSpecies, slot: TunedSlot): TunedPose {
  return TABLE[species][slot];
}

/** 骨骼在模型空间的 cube 基准局部中心（= origin + size/2 - pivot），与 geo-rig 一致。 */
function cubeBase(species: TunedSpecies, boneName: string, index: number): Vec3 {
  const b = PET_GEOMETRY[species].bones.find((x) => x.name === boneName)!;
  const c = b.cubes[index]!;
  return [
    c.origin[0] + c.size[0] / 2 - b.pivot[0],
    c.origin[1] + c.size[1] / 2 - b.pivot[1],
    c.origin[2] + c.size[2] / 2 - b.pivot[2],
  ];
}

const D = Math.PI / 180;
function applyCubes(species: TunedSpecies, boneName: string, group: THREE.Group, bone: TunedBone, d: RigPose[string] | undefined): void {
  // bone:true 的动画增量绕骨骼节点（group），bone:false 的绕 cube 自身。
  const meshX = d && !d.bone ? (d.x ?? 0) : 0;
  const meshY = d && !d.bone ? (d.y ?? 0) : 0;
  const meshZ = d && !d.bone ? (d.z ?? 0) : 0;
  // 只驱动恢复表里的基础皮肤 cube；羊毛外层等附加 mesh（isWool）不参与逐块摆位，只跟随骨骼整体旋转。
  for (let i = 0; i < bone.cubes.length; i += 1) {
    const c = bone.cubes[i];
    const mesh = group.children[i] as THREE.Mesh | undefined;
    if (!mesh || !c) continue;
    const base = cubeBase(species, boneName, i);
    mesh.position.set(
      base[0] + c.off[0] + (d?.dx ?? 0),
      base[1] + c.off[1] + (d?.dy ?? 0),
      base[2] + c.off[2] + (d?.dz ?? 0),
    );
    mesh.rotation.set(c.rot[0] * D + meshX, c.rot[1] * D + meshY, c.rot[2] * D + meshZ);
    mesh.scale.set(c.scale[0], c.scale[1], c.scale[2]);
    mesh.visible = !bone.hidden && !c.hidden && !d?.hidden;
  }
}

/** 逐帧复现固化姿态 + 叠加动画增量。
 *  delta 来自 pet-pose.ts 的 samplePose（纯动画增量，不含静态基准）。
 *  猫尾2 在骨架里挂在 tail1 下：位置用 worldToLocal 还原绝对坐标，
 *  旋转用「世界目标角 - 父世界角」换算成局部角，才能和编辑器的平铺渲染一致。 */
export function applyTunedPose(rig: PetRig, species: TunedSpecies, pose: TunedPose, delta: RigPose): void {
  rig.root.updateMatrixWorld(true);
  // 1) root 直属骨骼
  for (const [name, group] of rig.bones) {
    if (species === 'cat' && name === 'tail2') continue;
    const bone = pose[name];
    if (!bone) continue;
    const d = delta[name];
    const bx = d?.bone ? (d.x ?? 0) : 0;
    const by = d?.bone ? (d.y ?? 0) : 0;
    const bz = d?.bone ? (d.z ?? 0) : 0;
    group.position.set(bone.p[0], bone.p[1], bone.p[2]);
    group.rotation.set(bone.r[0] * D + bx, bone.r[1] * D + by, bone.r[2] * D + bz);
    group.visible = !bone.hidden;
    applyCubes(species, name, group, bone, d);
  }
  // 2) 猫尾2：第一节尾梢甩到哪，第二节就从那儿接着长。
  //    位置全部在"尾1 局部坐标"里算（尾1 方块末端 - 尾2 方块接头）：
  //    父节点怎么甩尾/整只怎么缩放都不会把两节拉开，这就是工作台里看到的那条连续尾巴。
  if (species === 'cat') {
    const group = rig.bones.get('tail2');
    const bone = pose['tail2'];
    const first = pose['tail1'];
    const c1 = first?.cubes[0];
    const c2 = bone?.cubes[0];
    if (group && group.parent && bone && first && c1 && c2) {
      const d = delta['tail2'];
      const d1 = delta['tail1'];
      const half1 = PET_GEOMETRY.cat.bones.find((b) => b.name === 'tail1')!.cubes[0]!.size[1] / 2;
      const half2 = PET_GEOMETRY.cat.bones.find((b) => b.name === 'tail2')!.cubes[0]!.size[1] / 2;
      const meshX1 = d1 && !d1.bone ? (d1.x ?? 0) : 0;
      const meshX2 = d && !d.bone ? (d.x ?? 0) : 0;
      // 尾2 的朝向仍是"绝对姿态角 + 增量"，换算成父节点下的局部四元数。
      const want = new THREE.Quaternion().setFromEuler(new THREE.Euler(
        bone.r[0] * D + (d?.bone ? (d.x ?? 0) : 0),
        bone.r[1] * D + (d?.bone ? (d.y ?? 0) : 0),
        bone.r[2] * D + (d?.bone ? (d.z ?? 0) : 0),
        'XYZ',
      ));
      const parentQuat = group.parent.getWorldQuaternion(new THREE.Quaternion());
      const localQuat = parentQuat.invert().multiply(want);
      group.quaternion.copy(localQuat);
      const tipLocal = new THREE.Vector3(...cubeBase('cat', 'tail1', 0))
        .add(new THREE.Vector3(c1.off[0], c1.off[1], c1.off[2]))
        .add(new THREE.Vector3(0, -half1, 0).applyEuler(new THREE.Euler(c1.rot[0] * D + meshX1, c1.rot[1] * D, c1.rot[2] * D, 'XYZ')));
      const startLocal = new THREE.Vector3(...cubeBase('cat', 'tail2', 0))
        .add(new THREE.Vector3(c2.off[0] + (d?.dx ?? 0), c2.off[1] + (d?.dy ?? 0), c2.off[2] + (d?.dz ?? 0)))
        .add(new THREE.Vector3(0, half2, 0).applyEuler(new THREE.Euler(c2.rot[0] * D + meshX2, c2.rot[1] * D, c2.rot[2] * D, 'XYZ')));
      group.position.copy(tipLocal.sub(startLocal.applyQuaternion(localQuat)));
      group.visible = !bone.hidden;
      applyCubes(species, 'tail2', group, bone, d);
    }
  }
}
