// 亲密度与待机小动作的纯逻辑测试：所有时间都通过 now 注入，不碰系统时钟。
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PET_AI, newBrain, stepBrain, grantAffinity, patAffinity, feedAffinity, carryAffinity, tameAffinity,
  pickIdleAction, type PetBrain,
} from '../../src/main/pet-ai';
import {
  PET_AFFINITY_MAX, PET_AFFINITY_RULES, PET_IDLE_ACTIONS, PET_STEP_MS,
} from '../../src/shared/pet-stats';
import { WorldEngine } from '../../src/main/world';
import { tmpdir } from 'node:os';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const ctx = (feetCol: number, occupied: (c: number, r: number) => boolean = () => false) => ({
  feetCol, minCol: 0, maxCol: 20, occupied,
});

function idleBrain(species: 'wolf' | 'cat', now = 0): PetBrain {
  const brain = newBrain(species, 4, 2, now);
  brain.pauseUntil = 0;
  brain.nextStepAt = 0;
  brain.nextIdleAt = 0;
  return brain;
}

test('亲密度初始 0，驯服 +15，上限 100 不越界', () => {
  const brain = newBrain('wolf', 4, 2, 0);
  assert.equal(brain.affinity, 0);
  tameAffinity(brain, 0);
  assert.equal(brain.affinity, PET_AFFINITY_RULES.tameBonus);
  grantAffinity(brain, 500);
  assert.equal(brain.affinity, PET_AFFINITY_MAX);
  grantAffinity(brain, -500);
  assert.equal(brain.affinity, 0);
});

test('摸头 +3，同一只 60 秒内只算一次', () => {
  const brain = newBrain('cat', 4, 2, 0);
  assert.equal(patAffinity(brain, 1_000), true);
  assert.equal(brain.affinity, PET_AFFINITY_RULES.patBonus);
  assert.equal(patAffinity(brain, 2_000), false, '冷却内的第二次不加');
  assert.equal(patAffinity(brain, 1_000 + PET_AFFINITY_RULES.patCooldownMs), true, '冷却过后恢复');
  assert.equal(brain.affinity, PET_AFFINITY_RULES.patBonus * 2);
});

test('喂食每份 +1，每分钟最多 +5', () => {
  const brain = newBrain('wolf', 4, 2, 0);
  assert.equal(feedAffinity(brain, 3, 1_000), 3);
  assert.equal(feedAffinity(brain, 5, 2_000), 2, '同一分钟只剩 2 点额度');
  assert.equal(brain.affinity, 5);
  const nextWindow = 1_000 + PET_AFFINITY_RULES.feedBonusWindowMs;
  assert.equal(feedAffinity(brain, 5, nextWindow), 5, '新的一分钟额度恢复');
  assert.equal(brain.affinity, 10);
});

test('抱起 / 放下各 +2，10 分钟内各只算一次', () => {
  const brain = newBrain('wolf', 4, 2, 0);
  assert.equal(carryAffinity(brain, 1_000, true), true);
  assert.equal(carryAffinity(brain, 2_000, true), false);
  assert.equal(carryAffinity(brain, 3_000, false), true, '放下是另一条冷却');
  assert.equal(brain.affinity, PET_AFFINITY_RULES.carryBonus * 2);
  assert.equal(carryAffinity(brain, 1_000 + PET_AFFINITY_RULES.carryCooldownMs, true), true);
});

test('饿到 0 每 2 分钟 -1', () => {
  const brain = newBrain('wolf', 4, 2, 0);
  brain.affinity = 20;
  brain.hunger = 0;
  brain.lastAffinityDecayAt = 0;
  brain.lastTouchAt = PET_AFFINITY_RULES.starveDecayMs * 2; // 排除"6 小时没人理"的干扰
  // 先让饥饿结算不覆盖（hunger 保持 0），4 分钟 = 2 个衰减周期。
  stepBrain(brain, PET_AFFINITY_RULES.starveDecayMs * 2, ctx(4));
  assert.equal(brain.affinity, 18);
});

test('6 小时没有任何互动 -5，且按 6 小时逐段结算', () => {
  const brain = newBrain('cat', 4, 2, 0);
  brain.affinity = 30;
  brain.tame = false;
  brain.lastTouchAt = 0;
  // 隔离饥饿衰减：保持满饥饿、并把衰减计时推到当前时刻。
  brain.lastSurvivalAt = 0;
  brain.lastAffinityDecayAt = PET_AFFINITY_RULES.neglectMs * 2;
  stepBrain(brain, PET_AFFINITY_RULES.neglectMs, ctx(4));
  assert.equal(brain.affinity, 25);
  stepBrain(brain, PET_AFFINITY_RULES.neglectMs * 2, ctx(4));
  assert.equal(brain.affinity, 20);
});

test('陪伴每 5 分钟 +1，每天封顶 20', () => {
  const brain = newBrain('wolf', 4, 2, 0);
  brain.tame = true;
  brain.lastCompanyAt = 0;
  brain.companyDayAt = 0;
  brain.pauseUntil = 1e12;
  brain.nextStepAt = 1e12;
  brain.nextIdleAt = 1e12;
  // 隔离衰减：满饥饿、刚被摸过、上限计时清零。
  brain.lastSurvivalAt = 0;
  brain.hunger = 20;
  brain.lastAffinityDecayAt = PET_AFFINITY_RULES.companyIntervalMs * 2;
  brain.lastTouchAt = PET_AFFINITY_RULES.companyIntervalMs * 2;
  // 10 分钟 => 2 点
  stepBrain(brain, PET_AFFINITY_RULES.companyIntervalMs * 2, ctx(4));
  assert.equal(brain.affinity, 2);
  // 一整天（1440 分钟）封顶 20
  brain.lastCompanyAt = PET_AFFINITY_RULES.companyIntervalMs * 2;
  brain.lastSurvivalAt = PET_AFFINITY_RULES.companyDayMs - 1;
  brain.lastAffinityDecayAt = PET_AFFINITY_RULES.companyDayMs - 1;
  brain.lastTouchAt = PET_AFFINITY_RULES.companyDayMs - 1;
  stepBrain(brain, PET_AFFINITY_RULES.companyDayMs - 1, ctx(4));
  assert.equal(brain.affinity, PET_AFFINITY_RULES.companyDailyCap);
});

test('待机动作只剩抖毛/张望/甩尾三个，低亲密度也能抽到全部', () => {
  assert.equal(PET_IDLE_ACTIONS.length, 3);
  assert.deepEqual(PET_IDLE_ACTIONS.map((spec) => spec.id), ['shake', 'look', 'tailswing']);
  const low = newBrain('wolf', 4, 2, 0);
  low.affinity = 0;
  const seen = new Set<string>();
  for (let i = 0; i < 30; i += 1) {
    const spec = pickIdleAction(low, 4, () => i / 30);
    assert.ok(spec, '总能挑到动作');
    seen.add(spec.id);
  }
  assert.equal(seen.size, 3, `三个动作都应能抽到，实际 ${[...seen].join('/')}`);
});

test('待机动作播放期间不移动，播完清标记', () => {
  const brain = idleBrain('wolf', 0);
  brain.tame = false;
  stepBrain(brain, 0, ctx(8), () => 0.1);
  assert.ok(brain.idleAction, '空闲到点应开始一个待机动作');
  assert.ok(brain.idleUntil > 0);
  const col = brain.col;
  stepBrain(brain, 100, ctx(8), () => 0.1);
  assert.equal(brain.col, col, '动作播放期间定住');
  stepBrain(brain, brain.idleUntil + 10, ctx(8), () => 0.1);
  assert.equal(brain.idleAction, undefined, '演完清掉标记');
});

test('迈步会记下起点格与起步时间，供渲染层补间', () => {
  const brain = newBrain('cat', 0, 2, 0);
  brain.tame = true;
  brain.pauseUntil = 0;
  brain.nextStepAt = 0;
  brain.nextIdleAt = 1e12;
  stepBrain(brain, 1_000, ctx(8), () => 0.5);
  assert.equal(brain.col, 1);
  assert.equal(brain.moveFromCol, 0);
  assert.equal(brain.moveStartedAt, 1_000);
  assert.equal(PET_AI.stepMs.cat, PET_STEP_MS.cat);
});

test('世界层：驯服奖励写进快照并持久化', () => {
  const engine = new WorldEngine(
    path.join(tmpdir(), `stevepet-affinity-${Date.now()}-${Math.random()}.json`),
    { x: 0, y: 0, width: 1024, height: 768 },
  );
  const pet = engine.spawnPet('wolf', { col: 6, row: 4 });
  assert.ok(pet?.id);
  const id = pet!.id;
  assert.equal(engine.publicObjectById(id)?.pet?.affinity, 0);
  let tamed = false;
  for (let i = 0; i < 60 && !tamed; i += 1) {
    tamed = Boolean(engine.feedPet(id, 'bone')?.tamed);
  }
  assert.equal(tamed, true);
  const affinity = engine.publicObjectById(id)?.pet?.affinity ?? 0;
  assert.ok(affinity >= PET_AFFINITY_RULES.tameBonus, '驯服至少 +15');
  // 摸头再 +3（world 里冷却 60 秒，测试只摸一次）。
  assert.equal(engine.patPet(id), true);
  const after = engine.publicObjectById(id)?.pet?.affinity ?? 0;
  assert.ok(after >= affinity + PET_AFFINITY_RULES.patBonus - 1);
});

test('亲密度写进 world.json，重建世界后原样读回', async () => {
  const file = path.join(tmpdir(), `stevepet-aff-persist-${Date.now()}-${Math.random()}.json`);
  const engine = new WorldEngine(file, { x: 0, y: 0, width: 1024, height: 768 });
  const cat = engine.spawnPet('cat', { col: 5, row: 5 });
  assert.ok(cat?.id);
  const id = cat!.id;
  let tamed = false;
  for (let i = 0; i < 60 && !tamed; i += 1) tamed = Boolean(engine.feedPet(id, 'cod')?.tamed);
  assert.equal(tamed, true);
  const live = engine.publicObjectById(id)?.pet?.affinity ?? 0;
  assert.ok(live >= PET_AFFINITY_RULES.tameBonus);
  // schedulePersist 是 300ms 防抖，等它真的落盘再读。
  await new Promise((resolve) => setTimeout(resolve, 600));
  const saved = JSON.parse(await readFile(file, 'utf8')) as { objects: Array<{ id: string; pet?: { affinity?: number } }> };
  const stored = saved.objects.find((item) => item.id === id)?.pet?.affinity;
  assert.equal(stored, live, '存档里的亲密度应与内存一致');
  const reloaded = new WorldEngine(file, { x: 0, y: 0, width: 1024, height: 768 });
  await reloaded.restore();
  const back = reloaded.publicObjectById(id)?.pet;
  assert.ok(back, '重建后宠物应还在');
  assert.equal(back!.affinity, live, '重建世界后亲密度应保留');
  assert.equal(back!.tame, true);
});
