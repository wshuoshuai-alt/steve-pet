// 喂食一次到底该喂几份：差多少饥饿吃多少份；饿满但没好利索补一份；都满不吃。
import assert from 'node:assert/strict';
import test from 'node:test';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { bitesToFill, planFeed } from '../../src/shared/pet-feeding';
import { PET_BITE_HUNGER, PET_MAX_HUNGER } from '../../src/shared/pet-stats';
import { InventoryStore } from '../../src/main/inventory';
import { WorldEngine } from '../../src/main/world';

test('喂饱份数：差多少饥饿就吃几份（每份 +2）', () => {
  assert.equal(bitesToFill(0, 10, 10), Math.ceil(20 / PET_BITE_HUNGER));
  assert.equal(bitesToFill(6, 10, 10), 7);
  assert.equal(bitesToFill(19, 10, 10), 1);
  assert.equal(bitesToFill(20, 10, 10), 0, '又饱又没伤就不该再吃');
  assert.equal(bitesToFill(20, 4, 10), 1, '饿满了但掉血：只补一份');
  assert.equal(bitesToFill(-3, 10, 10), 10, '异常饥饿值不能算出负份数');
});

test('喂食计划：食物够就吃到饱，多出来的不动', () => {
  const plan = planFeed([{ id: 'cod', count: 12 }], 0, 10, 10);
  assert.equal(plan.needed, 10);
  assert.equal(plan.short, false);
  assert.deepEqual(plan.eat, [{ id: 'cod', count: 10 }], '只吃够饱的 10 条，不多吃');
});

test('喂食计划：食物不够就把能吃的全吃光（不重复点也能喂满背包）', () => {
  const plan = planFeed([{ id: 'cod', count: 3 }, { id: 'salmon', count: 2 }], 0, 10, 10);
  assert.equal(plan.needed, 10);
  assert.equal(plan.short, true);
  assert.deepEqual(plan.eat, [{ id: 'cod', count: 3 }, { id: 'salmon', count: 2 }], '先吃 cod 再吃 salmon，一共 5 份');
});

test('喂食计划：又饱又没伤 → 一口都不吃', () => {
  const plan = planFeed([{ id: 'cod', count: 9 }], 20, 10, 10);
  assert.equal(plan.needed, 0);
  assert.deepEqual(plan.eat, []);
});

test('背包按物品整批扣减：跨格子、含副手，扣完清空', () => {
  const store = new InventoryStore(path.join(tmpdir(), `stevepet-inv-${Date.now()}.json`));
  store.add('cod', 5);
  assert.equal(store.consumeById('cod', 3), 3);
  const left = store.snapshot().main.reduce((sum, stack) => (stack?.id === 'cod' ? sum + stack.count : sum), 0);
  assert.equal(left, 2);
  assert.equal(store.consumeById('cod', 9), 2, '不够就扣剩下的');
  assert.equal(store.snapshot().main.some((stack) => stack?.id === 'cod'), false);
  assert.equal(store.consumeById('cod', 1), 0, '没有就不扣');
});

test('世界层一次喂多份：份数照算、饥饿封顶、血量封顶', () => {
  const engine = new WorldEngine(path.join(tmpdir(), `stevepet-feed-${Date.now()}-${Math.random()}.json`),
    { x: 0, y: 0, width: 1024, height: 768 });
  const cat = engine.spawnPet('cat', { col: 4, row: 4 })!;
  const fed = engine.feedPet(cat.id, 'cod', 8);
  assert.equal(fed?.ate, true);
  assert.equal(fed?.used, 8, '喂了几份就吃几份');
  const pet = engine.publicObjectById(cat.id)?.pet!;
  assert.equal(pet.hunger, PET_MAX_HUNGER, '饥饿封顶');
  assert.equal(pet.health, 10, '猫血量封顶 10');
});
