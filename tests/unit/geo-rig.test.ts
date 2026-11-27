import assert from 'node:assert/strict';
import test from 'node:test';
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
