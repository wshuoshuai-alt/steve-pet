// 跟随开关 + 动作预览：站立时"跟随 / 游荡"两种模式，坐姿不受影响。
import assert from 'node:assert/strict';
import test from 'node:test';
import { newBrain, stepBrain } from '../../src/main/pet-ai';
import { PET_AI } from '../../src/main/pet-ai';
import { WorldEngine } from '../../src/main/world';
import { tmpdir } from 'node:os';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const ctx = (feetCol: number, occupied: (c: number, r: number) => boolean = () => false) => ({
  feetCol, minCol: 0, maxCol: 20, occupied,
});

function walkBrain(col: number): ReturnType<typeof newBrain> {
  const brain = newBrain('wolf', col, 2, 0);
  brain.tame = true;
  brain.pauseUntil = 0;
  brain.nextStepAt = 0;
  brain.nextIdleAt = 1e12; // 本组测试只看走位，不插待机动作
  return brain;
}

test('跟随开：距离 > 1 时朝史蒂夫走一步', () => {
  const brain = walkBrain(4);
  brain.followEnabled = true;
  stepBrain(brain, 1_000, ctx(7), () => 0.9);
  assert.equal(brain.col, 5, '玩家在右边，应该向右一步');
});

test('跟随开：贴近（≤1 格）就原地待着，不自己游荡', () => {
  const brain = walkBrain(4);
  brain.followEnabled = true;
  brain.homeCol = 0; // 故意把"家"放在左边，诱使游荡
  stepBrain(brain, 1_000, ctx(5), () => 0.1);
  assert.equal(brain.col, 4, '跟着人站着不动');
});

test('跟随关：贴在人身边也会自己游荡，方向由 homeCol 决定', () => {
  const brain = walkBrain(4);
  brain.followEnabled = false;
  brain.homeCol = 9; // 家在右边
  brain.stepsLeft = 0;
  stepBrain(brain, 1_000, ctx(2), () => 0.1);
  assert.equal(brain.col, 5, '关掉跟随后应该朝家走（向右），而不是追人（向左）');
});

test('跟随关：距离再远也不会朝玩家靠', () => {
  const brain = walkBrain(4);
  brain.followEnabled = false;
  brain.homeCol = 0;
  brain.stepsLeft = 0;
  stepBrain(brain, 1_000, ctx(9), () => 0.9);
  assert.equal(brain.col, 3, '家在左边就继续往左，不追玩家');
});

test('坐姿：切换跟随不改坐姿，也不移动', () => {
  const brain = walkBrain(4);
  brain.sitting = true;
  brain.followEnabled = false;
  const col = brain.col;
  stepBrain(brain, 1_000, ctx(9), () => 0.9);
  assert.equal(brain.sitting, true, '坐姿固定不变');
  assert.equal(brain.col, col, '坐着不移动');
  assert.equal(brain.facing, 1, '仍朝玩家（滞回区内不改朝向）');
});

test('世界层：野生不听跟随指令，驯服后可切且写进快照', () => {
  const engine = new WorldEngine(
    path.join(tmpdir(), `stevepet-follow-${Date.now()}-${Math.random()}.json`),
    { x: 0, y: 0, width: 1024, height: 768 },
  );
  const cat = engine.spawnPet('cat', { col: 6, row: 4 });
  assert.ok(cat?.id);
  const id = cat!.id;
  assert.equal(engine.setPetFollow(id, false), false, '野生不跟随');
  let tamed = false;
  for (let i = 0; i < 60 && !tamed; i += 1) tamed = Boolean(engine.feedPet(id, 'cod')?.tamed);
  assert.equal(tamed, true);
  assert.equal(engine.publicObjectById(id)?.pet?.followEnabled, true, '默认跟随');
  assert.equal(engine.setPetFollow(id, false), true);
  assert.equal(engine.publicObjectById(id)?.pet?.followEnabled, false, '快照应立刻反映关闭');
  assert.equal(engine.setPetFollow(id, true), true);
  assert.equal(engine.publicObjectById(id)?.pet?.followEnabled, true);
});

test('跟随开关写进 world.json，重建世界后原样读回', async () => {
  const file = path.join(tmpdir(), `stevepet-follow-persist-${Date.now()}-${Math.random()}.json`);
  const engine = new WorldEngine(file, { x: 0, y: 0, width: 1024, height: 768 });
  const cat = engine.spawnPet('cat', { col: 5, row: 5 });
  const id = cat!.id;
  let tamed = false;
  for (let i = 0; i < 60 && !tamed; i += 1) tamed = Boolean(engine.feedPet(id, 'cod')?.tamed);
  assert.equal(tamed, true);
  assert.equal(engine.setPetFollow(id, false), true);
  await new Promise((resolve) => setTimeout(resolve, 600));
  const saved = JSON.parse(await readFile(file, 'utf8')) as { objects: Array<{ id: string; pet?: { followEnabled?: boolean } }> };
  assert.equal(saved.objects.find((item) => item.id === id)?.pet?.followEnabled, false);
  const reloaded = new WorldEngine(file, { x: 0, y: 0, width: 1024, height: 768 });
  await reloaded.restore();
  assert.equal(reloaded.publicObjectById(id)?.pet?.followEnabled, false, '重建后仍是游荡模式');
  assert.equal(PET_AI.followLeave, 1, '贴近判定阈值不变');
});
