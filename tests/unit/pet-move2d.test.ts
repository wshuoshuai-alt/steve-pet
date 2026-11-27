// 宠物二维移动：上下左右 + 四个斜向，跟随朝史蒂夫的平面位置走，撞墙/撞东西会拆单轴或停顿。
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
  options: { minRow?: number; maxRow?: number; occupied?: (c: number, r: number) => boolean } = {},
): Ctx2D => ({
  feetCol, minCol: 0, maxCol: 20,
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

test('跟随：史蒂夫在正上方时向上走一格，横向不动', () => {
  const brain = walkBrain(4, 6);
  stepBrain(brain, 1_000, ctx2d(4, 2), () => 0.9);
  assert.equal(brain.col, 4);
  assert.equal(brain.row, 5);
  assert.equal(brain.moveFromRow, 6, '纵向也要记起点，供渲染层补间');
  assert.equal(brain.facing, 1, '纯上下走不改朝向');
});

test('跟随：两轴都差就斜着走，一步时长按 √2 放大', () => {
  const brain = walkBrain(4, 6);
  stepBrain(brain, 1_000, ctx2d(7, 3), () => 0.9);
  assert.equal(brain.col, 5);
  assert.equal(brain.row, 5);
  assert.equal(brain.moveFromCol, 4);
  assert.equal(brain.moveFromRow, 6);
  const expected = 1_000 + PET_STEP_MS.wolf * PET_DIAG_FACTOR;
  assert.ok(Math.abs(brain.nextStepAt - expected) < 1.5, `斜步应更慢：${brain.nextStepAt} vs ${expected}`);
  assert.equal(PET_AI.diagFactor, PET_DIAG_FACTOR);
});

test('漫步补间：斜步在同样时刻还没走完', () => {
  const straight = walkProgress(0, 'wolf', 300, false);
  const diagonal = walkProgress(0, 'wolf', 300, true);
  assert.equal(straight, 1, '直步 300ms 正好走完');
  assert.ok(diagonal > 0.7 && diagonal < 0.95, `斜步应慢一些：${diagonal}`);
});

test('边界：贴着下边界时不会再往下走', () => {
  const brain = walkBrain(4, 12);
  stepBrain(brain, 1_000, ctx2d(4, 16, { maxRow: 12 }), () => 0.9);
  assert.equal(brain.row, 12, '不能越界');
  assert.equal(brain.col, 4);
  assert.ok(brain.pauseUntil > 1_000, '被边界挡住应该先停一下');
});

test('碰撞：目标格有东西就不进去', () => {
  const brain = walkBrain(4, 6);
  stepBrain(brain, 1_000, ctx2d(4, 2, { occupied: (_c, r) => r === 5 }), () => 0.9);
  assert.equal(brain.row, 6);
  assert.ok(brain.pauseUntil > 1_000);
});

test('斜向被挡：拆成单轴绕过去，不整体卡住', () => {
  const brain = walkBrain(4, 6);
  // (5,5) 被占，但 (5,6) 空着：应该只横向走一步。
  stepBrain(brain, 1_000, ctx2d(7, 3, { occupied: (c, r) => c === 5 && r === 5 }), () => 0.9);
  assert.equal(brain.col, 5);
  assert.equal(brain.row, 6);
});

test('游荡：八个方向都能出现（上下左右 + 四个斜向）', () => {
  const seen = new Set<string>();
  for (let index = 0; index < 8; index += 1) {
    const brain = newBrain('cat', 6, 6, 0);
    brain.pauseUntil = 0;
    brain.nextStepAt = 0;
    brain.nextIdleAt = 1e12;
    brain.stepsLeft = 0;
    let calls = 0;
    const rng = (): number => {
      calls += 1;
      // 第一次给方向（8 选 1），后面给步数和停顿都返回中间值。
      return calls === 1 ? (index + 0.5) / 8 : 0.5;
    };
    stepBrain(brain, 1_000, ctx2d(6, 6), rng);
    seen.add(`${brain.col - 6},${brain.row - 6}`);
  }
  assert.deepEqual([...seen].sort(), ['-1,-1', '-1,0', '-1,1', '0,-1', '0,1', '1,-1', '1,0', '1,1']);
});

test('不跟随 + 二维：贴在人身边也会上下溜达', () => {
  const brain = walkBrain(6, 6);
  brain.followEnabled = false;
  brain.homeRow = 1; // 家在上方（超过 4 格），诱使它往上走
  brain.homeCol = 6;
  brain.stepsLeft = 0;
  stepBrain(brain, 1_000, ctx2d(6, 6), () => 0.4);
  assert.equal(brain.row, 5, '关掉跟随应该朝家走（向上），而不是贴着人站着');
});
