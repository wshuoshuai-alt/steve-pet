import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { faceRects, cubeCenterInBone, boneOffset, buildPetRig } from '../../src/renderer/pet/geo-rig';
import { PET_GEOMETRY } from '../../src/shared/pet-geo';

test('faceRects 按 Java 版 box UV 展开，六面不重叠', () => {
  const r = faceRects([4, 16, 6], [20, 0]);
  assert.deepEqual(r, {
    right: { x: 20, y: 6, w: 6, h: 16 },
    front: { x: 26, y: 6, w: 4, h: 16 },
    left: { x: 30, y: 6, w: 6, h: 16 },
    back: { x: 36, y: 6, w: 4, h: 16 },
    top: { x: 26, y: 0, w: 4, h: 6 },
    bottom: { x: 30, y: 0, w: 4, h: 6 },
  });
  // 狼头胡须 uv [0,10] size [3,3,4]：top 落在 (3,10)，不越过 front。
  const head = faceRects([3, 3, 4], [0, 10]);
  assert.deepEqual(head.top, { x: 4, y: 10, w: 3, h: 4 });
  assert.deepEqual(head.bottom, { x: 7, y: 10, w: 3, h: 4 });
});

test('cube 局部中心 = 绝对中心 - pivot', () => {
  // cat head: origin [-2.5,7,-12] size [5,4,5] pivot [0,9,-9]
  assert.deepEqual(cubeCenterInBone(
    { origin: [-2.5, 7, -12], size: [5, 4, 5], uv: [0, 0] },
    [0, 9, -9],
  ), [0, 0, -0.5]);
  // wolf body: origin [-3,3,-1] size [6,9,6] pivot [0,10,2]
  assert.deepEqual(cubeCenterInBone(
    { origin: [-3, 3, -1], size: [6, 9, 6], uv: [18, 14] },
    [0, 10, 2],
  ), [0, -2.5, 0]);
});

test('骨骼位移：根骨骼落在自身 pivot，子骨骼 = 子 pivot - 父 pivot', () => {
  const data = PET_GEOMETRY.cat;
  const body = data.bones.find((b) => b.name === 'body')!;
  const head = data.bones.find((b) => b.name === 'head')!;
  assert.deepEqual(boneOffset(body, undefined), [0, 7, 1], '根骨骼必须放在 pivot 上');
  assert.deepEqual(boneOffset(head, body), [0, 2, -10]);
});

test('官方骨架数据完整：狼 8 骨骼 / 猫 8 骨骼，UV 均在 64x32 内', () => {
  for (const species of ['wolf', 'cat'] as const) {
    const data = PET_GEOMETRY[species];
    assert.equal(data.textureWidth, 64);
    assert.equal(data.textureHeight, 32);
    assert.equal(data.bones.length, 8);
    let cubeCount = 0;
    for (const bone of data.bones) {
      for (const cube of bone.cubes) {
        cubeCount += 1;
        const rects = faceRects(cube.size, cube.uv);
        for (const rect of Object.values(rects)) {
          assert.ok(rect.x >= 0 && rect.y >= 0, `${species}/${bone.name} uv 越界`);
          assert.ok(rect.x + rect.w <= 64, `${species}/${bone.name} UV 右溢出`);
          assert.ok(rect.y + rect.h <= 32, `${species}/${bone.name} UV 下溢出`);
        }
      }
    }
    assert.ok(cubeCount >= 8, `${species} cube 数量异常: ${cubeCount}`);
  }
});

test('羊羊毛外层按膨胀前的原始尺寸展开 UV（对应原版 CubeDeformation）', () => {
  const overlay = PET_GEOMETRY.sheep.overlay;
  assert.ok(overlay, '羊必须带羊毛外层');
  const expectedUvSizes: Record<string, [number, number, number]> = {
    head: [6, 6, 6],
    body: [8, 16, 6],
  };
  for (const bone of overlay.bones) {
    for (const cube of bone.cubes) {
      assert.ok(cube.uvSize, `${bone.name} 羊毛 cube 缺少 uvSize`);
      const want = expectedUvSizes[bone.name] ?? [4, 6, 4];
      assert.deepEqual(cube.uvSize, want, `${bone.name} 羊毛 uvSize 必须是膨胀前尺寸`);
      const rects = faceRects(cube.uvSize, cube.uv);
      for (const rect of Object.values(rects)) {
        assert.ok(rect.x >= 0 && rect.y >= 0, `羊羊毛 ${bone.name} UV 越界`);
        assert.ok(rect.x + rect.w <= 64, `羊羊毛 ${bone.name} UV 右溢出`);
        assert.ok(rect.y + rect.h <= 32, `羊羊毛 ${bone.name} UV 下溢出`);
      }
    }
  }
  // 实际生成的 mesh 也必须用原始 UV 布局：羊毛头最大 U = 24/64，身体最大 U = 56/64。
  const rig = buildPetRig('sheep', new THREE.Texture(), new THREE.Texture());
  const woolMeshes: THREE.Mesh[] = [];
  rig.root.traverse((object) => {
    if ((object as THREE.Mesh).isMesh && (object as THREE.Mesh).userData.isWool) woolMeshes.push(object as THREE.Mesh);
  });
  assert.equal(woolMeshes.length, 6);
  for (const mesh of woolMeshes) {
    const uv = mesh.geometry.getAttribute('uv');
    let maxU = 0;
    let maxV = 0;
    for (let i = 0; i < uv.count; i += 1) {
      maxU = Math.max(maxU, uv.getX(i));
      maxV = Math.max(maxV, uv.getY(i));
    }
    if (mesh.name.startsWith('head:')) {
      assert.ok(Math.abs(maxU - 24 / 64) < 1e-6, `羊毛头 UV 最大 U 应为 24/64，实际 ${maxU}`);
    } else if (mesh.name.startsWith('body:')) {
      assert.ok(Math.abs(maxU - 56 / 64) < 1e-6, `羊毛身体 UV 最大 U 应为 56/64，实际 ${maxU}`);
    } else {
      assert.ok(maxU <= 16 / 64 + 1e-6, `羊毛腿 UV 最大 U 不应超过 16/64，实际 ${maxU}`);
    }
    assert.ok(maxV >= 0 && maxV <= 1 + 1e-6);
  }
});
