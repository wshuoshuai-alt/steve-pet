import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { CompanionStore, companionFilePath } from '../../src/main/companion';
import { defaultCompanionLayout, normalizeCompanionLayout } from '../../src/shared/companion-layout';

test('companion focus, achievements and persistence round-trip', async () => {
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

    const achievement = store.unlock('first_mine');
    assert.equal(achievement?.title, '第一次挖矿');
    await new Promise((resolve) => setTimeout(resolve, 80));

    const reloaded = new CompanionStore(companionFilePath(directory));
    await reloaded.load();
    assert.equal(reloaded.snapshot().achievements.find((item) => item.id === 'first_mine')?.unlockedAt !== undefined, true);
    assert.equal(reloaded.snapshot().stats.achievementsUnlocked > 0, true);
    reloaded.dispose();
    store.dispose();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('companion layout normalizes unknown, duplicate and missing cards to 2x2', () => {
  const layout = normalizeCompanionLayout([
    { id: 'alarm', visible: false, width: 'full' },
    { id: 'alarm', visible: true, width: 'half' },
    { id: 'unknown', visible: true, width: 'full' },
    { id: 'countdown', visible: true, width: 'nope' },
  ]);
  assert.deepEqual(layout.map((card) => card.id), ['countdown', 'alarm', 'anniversary', 'achievement']);
  assert.equal(layout[1]?.visible, false);
  assert.equal(layout.every((card) => card.width === 'half'), true);
});

test('companion layout defaults to 2x2 bento composition', () => {
  const layout = defaultCompanionLayout();
  assert.deepEqual(layout.map((card) => card.id), ['countdown', 'alarm', 'anniversary', 'achievement']);
  assert.equal(layout.every((card) => card.width === 'half' && card.visible), true);
});

test('companion layout never returns an all-hidden page', () => {
  const layout = normalizeCompanionLayout([
    { id: 'countdown', visible: false, width: 'half' },
    { id: 'alarm', visible: false, width: 'half' },
    { id: 'anniversary', visible: false, width: 'half' },
    { id: 'achievement', visible: false, width: 'half' },
  ]);
  assert.equal(layout.every((card) => !card.visible), false);
  assert.equal(layout[0]?.visible, true);
});

test('companion layout falls back for non-array values', () => {
  assert.deepEqual(normalizeCompanionLayout(null), defaultCompanionLayout());
});
