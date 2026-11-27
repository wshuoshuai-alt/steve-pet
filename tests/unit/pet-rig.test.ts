import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { buildPetRig } from '../../src/renderer/pet/geo-rig';
import { PET_GEOMETRY } from '../../src/shared/pet-geo';

/** Minecraft 实体模型约定：cube 世界坐标 = 骨骼 pivot + cube.origin（局部偏移）。
 *  骨架故意平铺（各 pivot 独立挂 root），避免父子链重复平移导致散架。 */
for (const species of ['wolf', 'cat'] as const) {
  test(`${species}: cube 世界坐标 = pivot + origin`, () => {
    const rig = buildPetRig(species, new THREE.Texture());
    rig.root.updateMatrixWorld(true);
    for (const bone of PET_GEOMETRY[species].bones) {
      const group = rig.bones.get(bone.name)!;
      const expectedParent = species === 'cat' && bone.name === 'tail2'
        ? rig.bones.get('tail1')! : rig.root;
      assert.equal(group.parent, expectedParent, `${species}/${bone.name} 父节点不对`);
      bone.cubes.forEach((cube, index) => {
        const mesh = group.children[index] as THREE.Mesh | undefined;
        assert.ok(mesh, `${species}/${bone.name} 缺第 ${index} 个 cube`);
        const box = new THREE.Box3().setFromObject(mesh);
        for (let i = 0; i < 3; i += 1) {
          const min = cube.origin[i]!;
          const max = min + cube.size[i]!;
          assert.ok(Math.abs(box.min.getComponent(i) - min) < 0.01,
            `${species}/${bone.name} 第${i}轴最小值 ${box.min.getComponent(i)} != ${min}`);
          assert.ok(Math.abs(box.max.getComponent(i) - max) < 0.01,
            `${species}/${bone.name} 第${i}轴最大值 ${box.max.getComponent(i)} != ${max}`);
        }
      });
    }
  });
}

test('猫尾第二节挂在第一节下，旋转第一节时第二节自动跟随', () => {
  const rig = buildPetRig('cat', new THREE.Texture());
  const tail1 = rig.bones.get('tail1')!;
  const tail2 = rig.bones.get('tail2')!;
  assert.equal(tail2.parent, tail1, '猫尾必须用父子链，否则弯不成一条尾巴');
  // 其余骨骼仍平铺
  assert.equal(rig.bones.get('body')!.parent, rig.root);
  assert.equal(rig.bones.get('head')!.parent, rig.root);
  // 旋转第一节，第二节世界位置应改变
  rig.root.updateMatrixWorld(true);
  const before = new THREE.Vector3();
  tail2.getWorldPosition(before);
  tail1.rotation.x = -0.9;
  rig.root.updateMatrixWorld(true);
  const after = new THREE.Vector3();
  tail2.getWorldPosition(after);
  assert.ok(before.distanceTo(after) > 1, '旋转 tail1 应带动 tail2');
});
