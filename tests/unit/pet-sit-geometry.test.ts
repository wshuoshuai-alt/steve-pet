// 验证用户固化姿态被逐帧如实复现——测的就是运行时真实路径 applyTunedPose，
// 不再测已被替换的 sit-layout.ts（死代码）。四套数值逐字来自用户导出的四份 txt，
// 任何偏差都会在这里被抓住（用户明确要求所见即所得、不得擅自改动）。
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { buildPetRig } from '../../src/renderer/pet/geo-rig';
import { PET_GEOMETRY } from '../../src/shared/pet-geo';
import { applyTunedPose, tunedPose, type TunedSlot, type TunedSpecies, type TunedPose } from '../../src/renderer/pet/tuned-poses';

const D = Math.PI / 180;
const near = (a: number, b: number, eps = 1e-3) =>
  assert.ok(Math.abs(a - b) < eps, `期望 ${b}，实际 ${a}`);

function rigFor(species: TunedSpecies, slot: TunedSlot, pose: TunedPose) {
  const rig = buildPetRig(species, new THREE.Texture());
  applyTunedPose(rig, species, pose, {});          // 空动画增量 = 纯静态固化姿态
  rig.root.updateMatrixWorld(true);
  return rig;
}
const worldPos = (o: THREE.Object3D) => { const v = new THREE.Vector3(); o.getWorldPosition(v); return v; };

// 猫尾咬合点：第二节尾骨的节点位置由第一节尾梢反推（与 tuned-poses 里的实现各自独立算一遍）。
const rotXv = (v: number[], a: number): number[] =>
  [v[0]!, v[1]! * Math.cos(a) - v[2]! * Math.sin(a), v[1]! * Math.sin(a) + v[2]! * Math.cos(a)];
const geoBone = (name: string) => PET_GEOMETRY.cat.bones.find((b) => b.name === name)!;
const cubeCenter = (name: string): number[] => {
  const b = geoBone(name); const c = b.cubes[0]!;
  return [c.origin[0] + c.size[0] / 2 - b.pivot[0], c.origin[1] + c.size[1] / 2 - b.pivot[1], c.origin[2] + c.size[2] / 2 - b.pivot[2]];
};
function catTailJoint(pose: TunedPose): [number, number, number] {
  const first = pose['tail1']!; const second = pose['tail2']!;
  const half1 = geoBone('tail1').cubes[0]!.size[1] / 2;
  const half2 = geoBone('tail2').cubes[0]!.size[1] / 2;
  const b1 = cubeCenter('tail1'); const b2 = cubeCenter('tail2');
  const off1 = rotXv([0, -half1, 0], first.cubes[0]!.rot[0] * D);
  const tip1 = rotXv([b1[0]! + off1[0]!, b1[1]! + off1[1]!, b1[2]! + off1[2]!], first.r[0] * D);
  const joint = [first.p[0] + tip1[0]!, first.p[1] + tip1[1]!, first.p[2] + tip1[2]!] as [number, number, number];
  const off2 = rotXv([0, half2, 0], second.cubes[0]!.rot[0] * D);
  const top2 = rotXv([b2[0]! + off2[0]!, b2[1]! + off2[1]!, b2[2]! + off2[2]!], second.r[0] * D);
  return [joint[0] - top2[0]!, joint[1] - top2[1]!, joint[2] - top2[2]!];
}

for (const species of ['wolf', 'cat'] as const) {
  for (const slot of ['stand', 'sit'] as const) {
    test(`${species}/${slot}：固化姿态的骨骼节点位置/旋转逐字复现`, () => {
      const pose = tunedPose(species, slot);
      const rig = rigFor(species, slot, pose);
      for (const [name, bone] of Object.entries(pose)) {
        const g = rig.bones.get(name)!;
        // 猫尾2 用 worldToLocal 换算到父节点下，局部 rotation 是「世界角−父角」，
        // 因此校验世界坐标 + 世界朝向；其余骨骼直接校验局部值。
        if (species === 'cat' && name === 'tail2') {
          // 尾2 的位置不再取自姿态里的 p，而是咬住尾1 的尾梢（保证两节不断开），朝向仍按姿态。
          const joint = catTailJoint(pose);
          const w = worldPos(g);
          near(w.x, joint[0]); near(w.y, joint[1]); near(w.z, joint[2]);
          const we = new THREE.Euler().setFromQuaternion(g.getWorldQuaternion(new THREE.Quaternion()), 'XYZ');
          near(we.x, bone.r[0] * D, 1e-6);
          near(we.y, bone.r[1] * D, 1e-6);
          near(we.z, bone.r[2] * D, 1e-6);
        } else {
          near(g.position.x, bone.p[0]); near(g.position.y, bone.p[1]); near(g.position.z, bone.p[2]);
          near(g.rotation.x, bone.r[0] * D, 1e-6);
          near(g.rotation.y, bone.r[1] * D, 1e-6);
          near(g.rotation.z, bone.r[2] * D, 1e-6);
        }
        assert.equal(g.visible, !bone.hidden, `${name} 骨骼可见性不符`);
      }
    });

    test(`${species}/${slot}：每块 cube 的 off/rot/scale/hidden 逐字复现`, () => {
      const pose = tunedPose(species, slot);
      const rig = rigFor(species, slot, pose);
      for (const [name, bone] of Object.entries(pose)) {
        const geoBone = PET_GEOMETRY[species].bones.find((b) => b.name === name)!;
        const group = rig.bones.get(name)!;
        bone.cubes.forEach((c, i) => {
          const mesh = group.children[i] as THREE.Mesh;
          const g = geoBone.cubes[i]!;
          const base: [number, number, number] = [
            g.origin[0] + g.size[0] / 2 - geoBone.pivot[0],
            g.origin[1] + g.size[1] / 2 - geoBone.pivot[1],
            g.origin[2] + g.size[2] / 2 - geoBone.pivot[2],
          ];
          near(mesh.position.x, base[0] + c.off[0]);
          near(mesh.position.y, base[1] + c.off[1]);
          near(mesh.position.z, base[2] + c.off[2]);
          near(mesh.rotation.x, c.rot[0] * D, 1e-6);
          near(mesh.rotation.y, c.rot[1] * D, 1e-6);
          near(mesh.rotation.z, c.rot[2] * D, 1e-6);
          near(mesh.scale.x, c.scale[0]); near(mesh.scale.y, c.scale[1]); near(mesh.scale.z, c.scale[2]);
          assert.equal(mesh.visible, !bone.hidden && !c.hidden, `${name} cube${i} 可见性不符`);
        });
      }
    });
  }
}

test('猫坐姿 v2 的 body 微调（off z=-1、scale y=0.9、rot90）确实生效', () => {
  const pose = tunedPose('cat', 'sit');
  const rig = rigFor('cat', 'sit', pose);
  const mesh = rig.bones.get('body')!.children[0] as THREE.Mesh;
  const g = PET_GEOMETRY.cat.bones.find((b) => b.name === 'body')!.cubes[0]!;
  near(mesh.position.z, g.origin[2] + g.size[2] / 2 - PET_GEOMETRY.cat.bones[0]!.pivot[2] + (-1));
  near(mesh.scale.y, 0.9);
  near(mesh.rotation.x, 90 * D, 1e-6);
});

test('动画增量只叠加、不破坏固化基准；连续多帧不累积', () => {
  for (const species of ['wolf', 'cat'] as const) {
    const pose = tunedPose(species, 'sit');
    const rig = buildPetRig(species, new THREE.Texture());
    const tail = species === 'wolf' ? 'tail' : 'tail1';
    const baseline = pose[tail]!.r[2] * D;
    const delta = { [tail]: { x: 0, y: 0, z: 10 * D, bone: true } };
    applyTunedPose(rig, species, pose, delta);
    near(rig.bones.get(tail)!.rotation.z, baseline + 10 * D, 1e-6);
    // 连续多帧同样输入必须得到同样结果（禁止 += 漂移）
    const first = worldPos(rig.bones.get(tail)!);
    for (let i = 0; i < 5; i += 1) applyTunedPose(rig, species, pose, delta);
    const later = worldPos(rig.bones.get(tail)!);
    near(first.x, later.x, 1e-6); near(first.y, later.y, 1e-6); near(first.z, later.z, 1e-6);
  }
});

test('站/坐切换后不残留：每帧对所有骨骼与 cube 绝对赋值', () => {
  for (const species of ['wolf', 'cat'] as const) {
    const rig = buildPetRig(species, new THREE.Texture());
    applyTunedPose(rig, species, tunedPose(species, 'sit'), {});
    applyTunedPose(rig, species, tunedPose(species, 'stand'), {});
    rig.root.updateMatrixWorld(true);
    const stand = tunedPose(species, 'stand');
    for (const [name, bone] of Object.entries(stand)) {
      const g = rig.bones.get(name)!;
      if (species === 'cat' && name === 'tail2') {
        const joint = catTailJoint(stand);
        const w = worldPos(g);
        near(w.x, joint[0]); near(w.y, joint[1]); near(w.z, joint[2]);
      } else {
        near(g.position.x, bone.p[0]); near(g.position.y, bone.p[1]); near(g.position.z, bone.p[2]);
      }
    }
  }
});

// 所见即所得门禁：exe 的运行时骨架（猫尾2 父子链）与编辑器的平铺渲染，应用同一份固化数据后，
// 每块 cube 的世界矩阵必须完全一致。防止"编辑器调好了、exe 里却是另一副样子"再次发生。
test('exe 与编辑器所见即所得：四套姿态每块 cube 世界矩阵一致', () => {
  for (const species of ['wolf', 'cat'] as const) {
    for (const slot of ['stand', 'sit'] as const) {
      const pose = tunedPose(species, slot);
      const game = rigFor(species, slot, pose);
      const ref = new THREE.Group();
      const refBones = new Map<string, THREE.Group>();
      for (const gb of PET_GEOMETRY[species].bones) {
        const g = new THREE.Group(); ref.add(g); refBones.set(gb.name, g);
        gb.cubes.forEach(() => g.add(new THREE.Mesh()));
      }
      for (const [name, bone] of Object.entries(pose)) {
        const g = refBones.get(name)!;
        const pos = species === 'cat' && name === 'tail2' ? catTailJoint(pose) : bone.p;
        g.position.set(pos[0], pos[1], pos[2]);
        g.rotation.set(bone.r[0] * D, bone.r[1] * D, bone.r[2] * D);
        const geoBone = PET_GEOMETRY[species].bones.find((b) => b.name === name)!;
        bone.cubes.forEach((c, i) => {
          const m = g.children[i] as THREE.Mesh;
          const gc = geoBone.cubes[i]!;
          m.position.set(
            gc.origin[0] + gc.size[0] / 2 - geoBone.pivot[0] + c.off[0],
            gc.origin[1] + gc.size[1] / 2 - geoBone.pivot[1] + c.off[1],
            gc.origin[2] + gc.size[2] / 2 - geoBone.pivot[2] + c.off[2],
          );
          m.rotation.set(c.rot[0] * D, c.rot[1] * D, c.rot[2] * D);
          m.scale.set(c.scale[0], c.scale[1], c.scale[2]);
        });
      }
      ref.updateMatrixWorld(true);
      for (const gb of PET_GEOMETRY[species].bones) {
        gb.cubes.forEach((_c, i) => {
          const a = (game.bones.get(gb.name)!.children[i] as THREE.Mesh).matrixWorld.elements;
          const b = (refBones.get(gb.name)!.children[i] as THREE.Mesh).matrixWorld.elements;
          for (let k = 0; k < 16; k += 1) near(a[k]!, b[k]!, 1e-4);
        });
      }
    }
  }
});

// 用户明确要求：猫的两节尾巴不许断开——第二节的起点必须落进第一节的尾梢。
test('猫尾两节必须咬合：尾1 尾梢与尾2 起点世界坐标重合', () => {
  for (const slot of ['stand', 'sit'] as const) {
    const pose = tunedPose('cat', slot);
    const rig = rigFor('cat', slot, pose);
    const tail1 = rig.bones.get('tail1')!.children[0] as THREE.Mesh;
    const tail2 = rig.bones.get('tail2')!.children[0] as THREE.Mesh;
    // 各自方块的「接缝端点」：尾1 取本地 (0,-half) 那头，尾2 取 (0,+half) 那头。
    const half1 = geoBone('tail1').cubes[0]!.size[1] / 2;
    const half2 = geoBone('tail2').cubes[0]!.size[1] / 2;
    const tip1 = tail1.localToWorld(new THREE.Vector3(0, -half1, 0));
    const start2 = tail2.localToWorld(new THREE.Vector3(0, half2, 0));
    assert.ok(tip1.distanceTo(start2) < 1e-4, `${slot}：两节尾巴错开 ${tip1.distanceTo(start2)} 个单位`);
  }
});

// 走动时世界层会给 tail1 叠一个 Z 甩尾增量——这时两节尾巴也必须咬住（打包含 3D 精灵渲染）。
test('猫尾带社交/游荡增量（tail1 绕 Z 甩）也不许断开', () => {
  for (const slot of ['stand', 'sit'] as const) {
    for (const deg of [10, -10]) {
      const pose = tunedPose('cat', slot);
      const rig = buildPetRig('cat', new THREE.Texture());
      applyTunedPose(rig, 'cat', pose, { tail1: { x: 0, y: 0, z: deg * D, bone: true } });
      rig.root.updateMatrixWorld(true);
      const tail1 = rig.bones.get('tail1')!.children[0] as THREE.Mesh;
      const tail2 = rig.bones.get('tail2')!.children[0] as THREE.Mesh;
      const half1 = geoBone('tail1').cubes[0]!.size[1] / 2;
      const half2 = geoBone('tail2').cubes[0]!.size[1] / 2;
      const tip1 = tail1.localToWorld(new THREE.Vector3(0, -half1, 0));
      const start2 = tail2.localToWorld(new THREE.Vector3(0, half2, 0));
      assert.ok(tip1.distanceTo(start2) < 1e-4, `${slot}/甩尾${deg}° 错开 ${tip1.distanceTo(start2)} 个单位`);
    }
  }
});

// 世界层精灵会把整只模型缩到 0.61/0.64 再渲染——缩放开在 rig.root 上时尾巴也必须咬住
// （曾经的 bug：咬合点在世界空间里算，缩放一开两节就错开半个尾巴宽）。
test('猫尾在精灵缩放（0.61/0.64）下也不许断开', () => {
  for (const slot of ['stand', 'sit'] as const) {
    for (const scale of [0.61, 0.64]) {
      const pose = tunedPose('cat', slot);
      const rig = buildPetRig('cat', new THREE.Texture());
      rig.root.scale.setScalar(scale);
      applyTunedPose(rig, 'cat', pose, { tail1: { x: 0, y: 0, z: 0.12, bone: true } });
      rig.root.updateMatrixWorld(true);
      const tail1 = rig.bones.get('tail1')!.children[0] as THREE.Mesh;
      const tail2 = rig.bones.get('tail2')!.children[0] as THREE.Mesh;
      const tip1 = tail1.localToWorld(new THREE.Vector3(0, -geoBone('tail1').cubes[0]!.size[1] / 2, 0));
      const start2 = tail2.localToWorld(new THREE.Vector3(0, geoBone('tail2').cubes[0]!.size[1] / 2, 0));
      assert.ok(tip1.distanceTo(start2) < 1e-4, `${slot}/缩放${scale} 错开 ${tip1.distanceTo(start2)} 个单位`);
    }
  }
});

// 用户指定：狼站立尾巴骨骼 r.x = -24.5°（cube 自转 -22.5° 保持不变）。
test('狼站立尾巴角度为用户指定值（骨骼 -24.5°、cube -22.5°）', () => {
  const tail = tunedPose('wolf', 'stand').tail!;
  near(tail.r[0], -24.5, 1e-6);
  near(tail.cubes[0]!.rot[0], -22.5, 1e-6);
});
