import { test } from 'node:test';
import assert from 'node:assert/strict';
import { taskProgress } from '../../src/main/companion';
import type { CompanionTask } from '../../src/shared/contracts';

function task(overrides: Partial<CompanionTask> = {}): CompanionTask {
  return {
    id: 't1',
    title: '搭下界传送门',
    category: '建造',
    done: false,
    createdAt: '2026-11-26T10:00:00.000Z',
    ...overrides,
  };
}

test('子任务进度：没子任务时不显示', () => {
  assert.equal(taskProgress(task()), undefined);
});

test('子任务进度：按完成比例四舍五入', () => {
  const withTwo = task({ subtasks: [{ id: 's1', title: '挖黑曜石', done: true }, { id: 's2', title: '点火', done: false }] });
  assert.equal(taskProgress(withTwo), 50);
  const allDone = task({ subtasks: [{ id: 's1', title: 'a', done: true }, { id: 's2', title: 'b', done: true }] });
  assert.equal(taskProgress(allDone), 100);
  const none = task({ subtasks: [{ id: 's1', title: 'a', done: false }, { id: 's2', title: 'b', done: false }, { id: 's3', title: 'c', done: false }] });
  assert.equal(taskProgress(none), 0);
});
