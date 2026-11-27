import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { CompanionStore, companionFilePath } from '../../src/main/companion';

test('companion focus, tasks, achievements and persistence round-trip', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'steve-companion-'));
  try {
    const store = new CompanionStore(companionFilePath(directory));
    await store.load();
    assert.equal(store.snapshot().focus.active, false);

    await store.startFocus(45, 'focus');
    assert.equal(store.snapshot().focus.active, true);
    assert.equal(store.snapshot().focus.minutes, 45);

    await store.cancelFocus();
    assert.equal(store.snapshot().focus.active, false);

    await store.addTask('搭一间木屋', '建造');
    const task = store.snapshot().tasks[0];
    assert.equal(task?.title, '搭一间木屋');
    assert.equal(task?.category, '建造');

    await store.toggleTask(task!.id);
    assert.equal(store.snapshot().tasks[0]?.done, true);

    const achievement = store.unlock('first_mine');
    assert.equal(achievement?.title, '第一次挖矿');
    await new Promise((resolve) => setTimeout(resolve, 80));

    const reloaded = new CompanionStore(companionFilePath(directory));
    await reloaded.load();
    assert.equal(reloaded.snapshot().tasks[0]?.done, true);
    assert.equal(reloaded.snapshot().achievements.find((item) => item.id === 'first_mine')?.unlockedAt !== undefined, true);
    reloaded.dispose();
    store.dispose();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
