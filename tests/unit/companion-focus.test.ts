import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { CompanionStore } from '../../src/main/companion';

test('启动时残留的过期专注：静默作废，不补完成数、不弹卡', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'companion-stale-'));
  try {
    const file = path.join(dir, 'companion.json');
    const stale = {
      focus: {
        active: true,
        mode: 'focus',
        minutes: 25,
        startedAt: Date.now() - 3_600_000,
        endsAt: Date.now() - 60_000,
        completedCount: 0,
        streak: 0,
        lastCompletedDate: '',
      },
      tasks: [{ id: 't1', title: '旧任务', category: '建造', done: false, createdAt: '2026-11-01T00:00:00.000Z' }],
      achievements: [{ id: 'task_3', unlockedAt: '2026-11-01T00:00:00.000Z' }],
      stats: { tasksDone: 1, tasksTotal: 1, achievementsUnlocked: 1, xp: 20 },
    };
    await writeFile(file, JSON.stringify(stale), 'utf8');
    const store = new CompanionStore(file);
    let dueCount = 0;
    store.events.onFocusDue = () => { dueCount += 1; };
    await store.load();
    const snap = store.snapshot();
    assert.equal(snap.focus.active, false);
    assert.equal(snap.focus.completedCount, 0);
    assert.equal(dueCount, 0);
    assert.equal(snap.stats.xp, 20);
    assert.equal(snap.achievements.some((item) => item.id === 'task_3'), false);

    const persisted = await readFile(file, 'utf8');
    assert.equal(persisted.includes('"tasks"'), false);
    assert.equal(persisted.includes('task_3'), false);
    store.dispose();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('专注成就：累计轮次解锁并持久化，xp 只作为展示数字', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'companion-focus-'));
  try {
    const file = path.join(dir, 'companion.json');
    const store = new CompanionStore(file);
    await store.load();
    assert.equal(store.snapshot().focus.active, false);

    await store.startFocus(45, 'focus');
    assert.equal(store.snapshot().focus.active, true);
    assert.equal(store.snapshot().focus.minutes, 45);
    await store.cancelFocus();
    assert.equal(store.snapshot().focus.active, false);

    const achievement = store.unlock('first_mine');
    assert.equal(achievement?.title, '第一次挖矿');
    await new Promise((resolve) => setTimeout(resolve, 80));

    const reloaded = new CompanionStore(file);
    await reloaded.load();
    assert.equal(reloaded.snapshot().achievements.find((item) => item.id === 'first_mine')?.unlockedAt !== undefined, true);
    reloaded.dispose();
    store.dispose();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
