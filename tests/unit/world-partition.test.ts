import test from 'node:test';
import assert from 'node:assert/strict';
import { partitionWorldObjects } from '../../src/renderer/world/world-partition';
import type { WorldObject } from '../../src/shared/mc-catalog';

function block(id: string, y: number, extra: Partial<WorldObject> = {}): WorldObject {
  return { id, kind: 'block', x: 0, y, size: 64, block: 'stone', ...extra };
}

function sortByY(objects: WorldObject[]): WorldObject[] {
  return [...objects].sort((a, b) => (a.y - b.y) || (a.x - b.x));
}

test('没有宠物时，所有桌面非流体物件都进静态层', () => {
  const top = block('top-1', 100, { layer: 'top' });
  const water: WorldObject = { id: 'water-1', kind: 'fluid', x: 0, y: 200, size: 64, fluid: 'water' };
  const stone = block('stone-1', 300);
  const part = partitionWorldObjects(sortByY([top, water, stone]));

  assert.deepEqual(part.top.map((item) => item.id), ['top-1']);
  assert.deepEqual(part.fluids.map((item) => item.id), ['water-1']);
  assert.deepEqual(part.staticObjects.map((item) => item.id).sort(), ['stone-1']);
  assert.equal(part.minPetY, Number.POSITIVE_INFINITY);
  assert.equal(part.hasPet, false);
  assert.equal(part.hasPrimedTnt, false);
});

test('宠物 y 以上的方块进静态层，宠物及以下的方块留在动态层', () => {
  const above = block('above', 100);
  const sameRow = block('same-row', 320);
  const below = block('below', 400);
  const wolf: WorldObject = {
    id: 'wolf-1', kind: 'pet', x: 128, y: 320, size: 64,
    pet: { species: 'wolf', hunger: 20, health: 20, affinity: 0, sitting: false, following: false } as unknown as WorldObject['pet'],
  };
  const part = partitionWorldObjects(sortByY([above, sameRow, wolf, below]));

  assert.equal(part.minPetY, 320);
  assert.equal(part.hasPet, true);
  assert.deepEqual(part.staticObjects.map((item) => item.id), ['above']);
  assert.deepEqual(part.dynamic.map((item) => item.id).sort(), ['below', 'same-row', 'wolf-1']);
});

test('点燃的 TNT 即使位于宠物上方也必须逐帧画（引信闪烁是动画）', () => {
  const primed = block('tnt-primed', 100, { kind: 'tnt', block: 'tnt', primedAt: 1000 });
  const idle = block('tnt-idle', 150, { kind: 'tnt', block: 'tnt' });
  const pet: WorldObject = {
    id: 'cat-1', kind: 'pet', x: 0, y: 500, size: 64,
    pet: { species: 'cat', hunger: 20, health: 20, affinity: 0, sitting: false, following: false } as unknown as WorldObject['pet'],
  };
  const part = partitionWorldObjects(sortByY([primed, idle, pet]));

  assert.equal(part.hasPrimedTnt, true);
  assert.deepEqual(part.staticObjects.map((item) => item.id), ['tnt-idle']);
  assert.deepEqual(part.dynamic.map((item) => item.id).sort(), ['cat-1', 'tnt-primed']);
});

test('静态层全部早于动态层：逐段绘制等于原来的整屏 y 排序', () => {
  const objects = sortByY([
    block('a', 10), block('b', 40), block('c', 90, { layer: 'top' }),
    { id: 'water', kind: 'fluid', x: 0, y: 60, size: 64, fluid: 'water' },
    block('d', 70), block('e', 30),
    {
      id: 'pet', kind: 'pet', x: 0, y: 50, size: 64,
      pet: { species: 'wolf', hunger: 20, health: 20, affinity: 0, sitting: false, following: false } as unknown as WorldObject['pet'],
    },
  ]);
  const part = partitionWorldObjects(objects);

  const originalNonFluid = objects.filter((item) => item.layer !== 'top' && item.kind !== 'fluid');
  const composed = [...part.staticObjects, ...part.dynamic];
  assert.deepEqual(composed.map((item) => item.id), originalNonFluid.map((item) => item.id));

  const staticIds = new Set(part.staticObjects.map((item) => item.id));
  const dynamicIds = new Set(part.dynamic.map((item) => item.id));
  assert.equal(staticIds.size + dynamicIds.size, new Set([...staticIds, ...dynamicIds]).size, '静态/动态不能有重叠');
  assert.equal(staticIds.size + dynamicIds.size, originalNonFluid.length, '每个物件必须被分到且只分到一层');
  for (const item of part.staticObjects) {
    for (const other of part.dynamic) assert.ok(item.y < other.y, '静态层的 y 必须严格小于动态层');
  }
});
