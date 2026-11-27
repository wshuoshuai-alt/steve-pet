import assert from 'node:assert/strict';
import test from 'node:test';
import { newBrain, stepBrain, PET_AI, type PetBrain } from '../../src/main/pet-ai';
import { petMaxHealth } from '../../src/shared/pet-stats';
import { WorldEngine } from '../../src/main/world';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ctx = (feetCol: number, occupied: (c: number, r: number) => boolean = () => false) => ({
  feetCol, minCol: 0, maxCol: 8, occupied,
});

function settle(brain: PetBrain, ctxValue: ReturnType<typeof ctx>, now: number, rng: () => number): number {
  brain.pauseUntil = 0;
  brain.nextStepAt = 0;
  stepBrain(brain, now, ctxValue, rng);
  return now;
}

test('新宠物初始状态：野生、满血满饥饿、静止', () => {
  const brain = newBrain('wolf', 4, 2, 1000);
  assert.equal(brain.tame, false);
  assert.equal(brain.health, 20);
  assert.equal(brain.hunger, 20);
  assert.equal(brain.col, 4);
});

test('血量上限按原版：狼 20、猫 10', () => {
  const wolf = newBrain('wolf', 4, 2, 1000);
  const cat = newBrain('cat', 4, 2, 1000);
  assert.equal(wolf.health, 20);
  assert.equal(cat.health, 10);
  assert.equal(petMaxHealth('wolf'), 20);
  assert.equal(petMaxHealth('cat'), 10);
});

test('驯服跟随：距离 > 1 就靠近，进入 1 格停下，不再游荡走开', () => {
  const brain = newBrain('cat', 0, 2, 0);
  brain.tame = true;
  brain.pauseUntil = 0;
  brain.nextStepAt = 0;
  // 距离 5，向右靠近
  stepBrain(brain, 1000, ctx(5), () => 0.5);
  assert.equal(brain.col, 1);
  assert.equal(brain.facing, 1);
  let now = 1000;
  for (let i = 0; i < 6; i += 1) {
    now += PET_AI.stepMs.cat;
    stepBrain(brain, now, ctx(5), () => 0.5);
  }
  assert.equal(brain.col, 4);
  // 距离 1 后，多次 tick 都不再移动——这是消除横跳的关键。
  for (let i = 0; i < 5; i += 1) {
    now += PET_AI.stepMs.cat;
    stepBrain(brain, now, ctx(5), () => 0.5);
  }
  assert.equal(brain.col, 4, '距离 1 内应稳定停留');
  // 史蒂夫走远到 col8，宠物恢复跟随
  now += 1000;
  stepBrain(brain, now, ctx(8), () => 0.5);
  assert.equal(brain.col, 5);
});

test('坐下后不移动，但驯服的会跟随史蒂夫转向', () => {
  const brain = newBrain('wolf', 4, 2, 0);
  brain.tame = true;
  brain.sitting = true;
  brain.pauseUntil = 0;
  brain.nextStepAt = 0;
  stepBrain(brain, 1000, ctx(0));
  assert.equal(brain.facing, -1);
  assert.equal(brain.col, 4);
  stepBrain(brain, 2000, ctx(8));
  assert.equal(brain.facing, 1);
  assert.equal(brain.col, 4);
});

test('野生坐下不转向', () => {
  const brain = newBrain('wolf', 4, 2, 0);
  brain.sitting = true;
  stepBrain(brain, 1000, ctx(0));
  assert.equal(brain.facing, 1);
});

test('互动反应期间定住', () => {
  const brain = newBrain('cat', 4, 2, 1000);
  brain.reactUntil = 5000;
  brain.pauseUntil = 0;
  brain.nextStepAt = 0;
  stepBrain(brain, 2000, ctx(0), () => 0.5);
  assert.equal(brain.col, 4);
});

test('饥饿归零后开始扣血，心情变 hungry', () => {
  const brain = newBrain('wolf', 4, 2, 0);
  brain.hunger = 0;
  stepBrain(brain, PET_AI.hungerTickMs * 2, ctx(4));
  assert.equal(brain.mood, 'hungry');
  assert.ok(brain.health < 20);
});

test('障碍格阻挡移动并进入停顿', () => {
  const brain = newBrain('wolf', 4, 2, 0);
  brain.tame = true;
  brain.pauseUntil = 0;
  brain.nextStepAt = 0;
  const blocked = (c: number) => c === 5;
  const before = brain.col;
  stepBrain(brain, 1000, ctx(8, blocked), () => 0.5);
  assert.equal(brain.col, before);
  assert.ok(brain.pauseUntil > 1000);
});

test('游荡不超过出生点 4 格', () => {
  const brain = newBrain('cat', 4, 2, 0);
  brain.pauseUntil = 0;
  brain.nextStepAt = 0;
  brain.col = 8;
  // stepsLeft=0 才会触发"选新的一段"逻辑，此时远离出生点应折返。
  brain.stepsLeft = 0;
  brain.pauseUntil = 0;
  brain.nextStepAt = 0;
  stepBrain(brain, 1000, ctx(4), () => 0.5);
  assert.equal(brain.facing, -1, '远离出生点时应折返');
});

test('抱起期间冻结 AI：不移动、不饥饿、不结算伤害', () => {
  const brain = newBrain('wolf', 2, 2, 0);
  brain.tame = true;
  brain.carried = true;
  brain.hunger = 1;
  brain.lastSurvivalAt = 0;
  brain.lastHungerAt = 0;
  brain.nextStepAt = 0;
  brain.pauseUntil = 0;
  const snapshot = { ...brain };
  stepBrain(brain, 1_000_000, ctx(8));
  assert.deepEqual(brain, snapshot);
});

function testWorld(): WorldEngine {
  return new WorldEngine(path.join(tmpdir(), `stevepet-interaction-test-${Date.now()}-${Math.random()}.json`),
    { x: 0, y: 0, width: 1024, height: 768 });
}

function tameWolf(engine: WorldEngine, id: string): void {
  for (let i = 0; i < 40; i += 1) {
    const result = engine.feedPet(id, 'bone');
    if (result?.tamed) return;
  }
  throw new Error('测试宠物未能驯服');
}

test('喂食/摸头/抱起的 interaction 状态机', () => {
  const engine = testWorld();
  const pet = engine.spawnPet('wolf', { col: 8, row: 6 });
  assert.ok(pet?.id);
  const id = pet!.id;
  assert.equal(engine.patPet(id), false, '野生宠物不能摸头');
  assert.equal(engine.setPetCarried(id, true), false, '野生宠物不能抱起');
  tameWolf(engine, id);
  assert.equal(engine.publicObjectById(id)?.pet?.interaction, 'feed');
  assert.equal(engine.patPet(id), true);
  assert.equal(engine.publicObjectById(id)?.pet?.interaction, 'pet');
  assert.equal(engine.setPetCarried(id, true), true);
  assert.equal(engine.publicObjectById(id)?.pet?.interaction, 'carry');
  // 抱着时喂食/摸头也按 carry 优先，不出现两个前景层。
  engine.feedPet(id, 'beef');
  assert.equal(engine.publicObjectById(id)?.pet?.interaction, 'carry');
  engine.releaseAllCarried();
  assert.equal(engine.publicObjectById(id)?.pet?.interaction, undefined);
});

test('stepBrain 不读系统时间：相同输入得相同输出', () => {
  const a = newBrain('wolf', 4, 2, 0);
  const b = newBrain('wolf', 4, 2, 0);
  a.tame = b.tame = true;
  const rng = () => 0.37;
  stepBrain(a, 5000, ctx(0), rng);
  stepBrain(b, 5000, ctx(0), rng);
  assert.deepEqual(a, b);
});
