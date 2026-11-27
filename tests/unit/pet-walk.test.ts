// 步态补间：验证一跳一格被拆成连续位移，且端点精确（不会漂到半格）。
import assert from 'node:assert/strict';
import test from 'node:test';
import { walkLagPx, walkProgress } from '../../src/shared/pet-walk';
import { PET_STEP_MS } from '../../src/shared/pet-stats';

test('一步的进度：起点 0、终点 1、全程单调', () => {
  const startedAt = 10_000;
  const stepMs = PET_STEP_MS.wolf;
  assert.equal(walkProgress(startedAt, 'wolf', startedAt), 0);
  assert.equal(walkProgress(startedAt, 'wolf', startedAt + stepMs), 1);
  assert.equal(walkProgress(startedAt, 'wolf', startedAt + stepMs * 2), 1, '超时夹到 1');
  let last = -1;
  for (let t = 0; t <= stepMs; t += 10) {
    const p = walkProgress(startedAt, 'wolf', startedAt + t);
    assert.ok(p >= last, '进度不能倒退');
    last = p;
  }
});

test('起点格一格格宽，终点归零：位移是连续的而不是跳格', () => {
  const fromCol = 4;
  const col = 5;
  const cell = 64;
  const startedAt = 0;
  const stepMs = PET_STEP_MS.cat;
  // 刚起步时，画在旧格中心 —— 也就是"往回拖一整格"。
  assert.equal(walkLagPx(fromCol, col, cell, walkProgress(startedAt, 'cat', startedAt)), cell);
  // 走完这一步，拖拽量归零，正好落在新格中心。
  assert.equal(walkLagPx(fromCol, col, cell, walkProgress(startedAt, 'cat', startedAt + stepMs)), 0);
  // 逐帧位移不超过一格（60fps 下每帧只有几个像素）。
  let lastX = cell;
  for (let t = 0; t <= stepMs; t += 16) {
    const x = walkLagPx(fromCol, col, cell, walkProgress(startedAt, 'cat', startedAt + t));
    assert.ok(Math.abs(x - lastX) < cell, '单帧位移不应跨整格');
    lastX = x;
  }
});

test('原地瞬移（拖动/放下）：起点与当前格相同就没有拖拽量', () => {
  assert.equal(walkLagPx(7, 7, 64, 0), 0);
  assert.equal(walkLagPx(7, 7, 64, 1), 0);
});

test('向左走同样成立：拖拽量符号跟方向一致', () => {
  const lag = walkLagPx(6, 5, 64, walkProgress(0, 'wolf', 0));
  assert.equal(lag, -64);
});
