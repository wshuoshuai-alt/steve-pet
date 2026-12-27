// 宠物水平移动（1.20.1 原版地面生物只走水平）：跟随/游荡只改列，不改行；撞墙/撞栅栏/撞东西就停顿。
import assert from 'node:assert/strict';
import test from 'node:test';
import { newBrain, stepBrain, PET_AI } from '../../src/main/pet-ai';
import { walkProgress } from '../../src/shared/pet-walk';
import { PET_DIAG_FACTOR, PET_STEP_MS } from '../../src/shared/pet-stats';

type Ctx2D = {
  feetCol: number; minCol: number; maxCol: number;
  feetRow: number; minRow: number; maxRow: number;
  occupied: (col: number, row: number) => boolean;
};

const ctx2d = (
  feetCol: number,
  feetRow: number,
  options: { minCol?: number; maxCol?: number; minRow?: number; maxRow?: number; occupied?: (c: number, r: number) => boolean } = {},
): Ctx2D => ({
  feetCol, minCol: options.minCol ?? 0, maxCol: options.maxCol ?? 20,
  feetRow, minRow: options.minRow ?? 0, maxRow: options.maxRow ?? 12,
  occupied: options.occupied ?? (() => false),
});

function walkBrain(col: number, row: number): ReturnType<typeof newBrain> {
  const brain = newBrain('wolf', col, row, 0);
  brain.tame = true;
  brain.followEnabled = true;
  brain.pauseUntil = 0;
  brain.nextStepAt = 0;
  brain.nextIdleAt = 1e12;
  return brain;
}

test('跟随：史蒂夫正上方时不往上走，只保持所在行', () => {
  const brain = walkBrain(4, 6);
  stepBrain(brain, 1_000, ctx2d(4, 2), () => 0.9);
  assert.equal(brain.col, 4);
  assert.equal(brain.row, 6, '动物只能水平移动');
  assert.equal(brain.moveFromCol, 4, '已对齐同一列就不再多走');
  assert.equal(brain.pauseUntil, 0, '安静待在原行');
});

test('跟随：斜上方只水平走一格，不做斜向步', () => {
  const brain = walkBrain(4, 6);
  stepBrain(brain, 1_000, ctx2d(7, 3), () => 0.9);
  assert.equal(brain.col, 5);
  assert.equal(brain.row, 6);
  assert.equal(brain.moveFromCol, 4);
  assert.equal(brain.moveFromRow, 6, '行未变化，补间纵向位移为 0');
  const expected = 1_000 + PET_STEP_MS.wolf;
  assert.ok(Math.abs(brain.nextStepAt - expected) < 1.5, `水平步应走标准步长：${brain.nextStepAt} vs ${expected}`);
  assert.equal(PET_AI.diagFactor, PET_DIAG_FACTOR, '斜步系数仅为兼容旧字段保留，不再用于移动');
});

test('漫步补间：斜步补间函数保留，但水平步按标准时长走完', () => {
  const straight = walkProgress(0, 'wolf', 300, false);
  assert.equal(straight, 1, '直步 300ms 正好走完');
});

test('边界：贴着右边界时不会再往右走', () => {
  const brain = walkBrain(20, 6);
  stepBrain(brain, 1_000, ctx2d(24, 6, { maxCol: 20 }), () => 0.9);
  assert.equal(brain.col, 20, '不能越界');
  assert.equal(brain.row, 6);
  assert.ok(brain.pauseUntil > 1_000, '被边界挡住应该先停一下');
});

test('碰撞：目标格有东西（方块/栅栏）就不进去', () => {
  const brain = walkBrain(4, 6);
  stepBrain(brain, 1_000, ctx2d(8, 6, { occupied: (_c, r) => r === 6 && false }), () => 0.9);
  // 先验证空路能走，再验证栅栏同格挡住。
  assert.equal(brain.col, 5);
  const fenced = walkBrain(4, 6);
  stepBrain(fenced, 1_000, ctx2d(8, 6, { occupied: (c, r) => c === 5 && r === 6 }), () => 0.9);
  assert.equal(fenced.col, 4);
  assert.equal(fenced.row, 6);
  assert.ok(fenced.pauseUntil > 1_000);
});

test('前方被挡：不偷换行绕过去，直接停住', () => {
  const brain = walkBrain(4, 6);
  stepBrain(brain, 1_000, ctx2d(8, 3, { occupied: (c, r) => c === 5 && r === 6 }), () => 0.9);
  assert.equal(brain.col, 4);
  assert.equal(brain.row, 6);
  assert.ok(brain.pauseUntil > 1_000);
});

test('游荡：只在左右两个方向出现', () => {
  const seen = new Set<string>();
  for (let index = 0; index < 8; index += 1) {
    const brain = newBrain('cat', 6, 6, 0);
    brain.pauseUntil = 0;
    brain.nextStepAt = 0;
    brain.nextIdleAt = 1e12;
    brain.stepsLeft = 0;
    const rng = (): number => (index + 0.5) / 8;
    stepBrain(brain, 1_000, ctx2d(6, 6), rng);
    seen.add(`${brain.col - 6},${brain.row - 6}`);
  }
  assert.deepEqual([...seen].sort(), ['-1,0', '1,0']);
});

test('不跟随：只沿当前行水平溜达，不往家的行爬', () => {
  const brain = walkBrain(6, 6);
  brain.followEnabled = false;
  brain.homeRow = 1;
  brain.homeCol = 6;
  brain.stepsLeft = 0;
  stepBrain(brain, 1_000, ctx2d(6, 6), () => 0.4);
  assert.equal(brain.row, 6, '不会上下溜达');
  assert.notEqual(brain.col, 6, '会在同一行横向走');
});