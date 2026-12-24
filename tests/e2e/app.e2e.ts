import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { launchPackaged, packagedExecutable, quitGracefully, snapshot, waitForWindows } from './helpers';

async function writeSignalAtomic(directory: string, name: string, payload: unknown): Promise<void> {
  const target = path.join(directory, name);
  const temp = `${target}.tmp`;
  await writeFile(temp, JSON.stringify(payload), 'utf8');
  await rename(temp, target);
}

async function main(): Promise<void> {
const userData = await mkdtemp(path.join(os.tmpdir(), 'desktop-pet-e2e-'));
let application = await launchPackaged(userData);

try {
  let windows = await waitForWindows(application);
  const initial = await snapshot(application);
  assert.equal(initial.tray, true, 'tray should be created');
  assert.deepEqual(initial.roles.map((item) => item.role).sort(), ['dashboard', 'pet', 'reminder', 'world']);
  assert.equal(initial.roles.every((item) => !item.destroyed), true);

  const survival = await windows.dashboard.evaluate(() => window.petAPI!.survival.get());
  assert.equal(survival.health, 20, 'Steve should start with 20 HP');
  assert.equal(survival.hunger, 20, 'Steve should start with a full hunger bar');
  const inventory = await windows.dashboard.evaluate(() => window.petAPI!.inventory.get());
  assert.equal(inventory.main.length, 36, 'inventory should expose 9 hotbar + 27 main slots');
  assert.equal(inventory.main[8]?.id, 'red_bed', 'starter hotbar should include the red bed');
  assert.equal(inventory.main[26]?.id, 'shield', 'starter inventory should include a shield');

  // 销毁链：物品从背包消失，且不会变成桌面可捡回的 item 实体。
  const destroyed = await windows.dashboard.evaluate(async () => {
    const before = await window.petAPI!.inventory.get();
    const beforeCount = before.main[1]?.count ?? 0;
    const result = await window.petAPI!.inventory.destroySlot({ area: 'main', index: 1 }, 1);
    const after = await window.petAPI!.inventory.get();
    const worldItems = (await window.petAPI!.world.get()).objects.filter((item) => item.kind === 'item').length;
    return { beforeCount, destroyed: result.destroyed, afterCount: after.main[1]?.count ?? 0, worldItems };
  });
  assert.equal(destroyed.destroyed, 1, 'destroy should remove exactly the requested count');
  assert.equal(destroyed.afterCount, destroyed.beforeCount - 1, 'destroyed item should leave the inventory');
  assert.equal(destroyed.worldItems, 0, 'destroy should not create a pickup item in the world');

  const equipment = await windows.dashboard.evaluate(() => window.petAPI!.inventory.equipment());
  assert.equal(equipment.armor.length, 4, 'four armor slots should be exposed');
  await windows.dashboard.evaluate(async () => {
    await window.petAPI!.inventory.put({ area: 'armor', index: 0 }, { id: 'iron_helmet', count: 1 });
    await window.petAPI!.inventory.put({ area: 'offhand', index: 0 }, { id: 'shield', count: 1 });
  });
  const equipped = await windows.dashboard.evaluate(() => window.petAPI!.inventory.equipment());
  assert.equal(equipped.armor[0]?.id, 'iron_helmet', 'armor slot should accept an iron helmet');
  assert.equal(equipped.offhand?.id, 'shield', 'offhand should accept a shield');
  const initialWorld = await windows.world.evaluate(() => window.petAPI!.world.get());
  assert.ok(Array.isArray(initialWorld.objects), 'world snapshot should expose objects');

  const placed = await windows.dashboard.evaluate(() => window.petAPI!.actions.placeBlock('stone'));
  assert.equal(placed.ok, true, placed.message);
  await windows.world.waitForFunction(async () => (await window.petAPI!.world.get()).objects.some((item) => item.kind === 'block' && item.block === 'stone'));

  // 层级：方块默认只在桌面层（被别的窗口盖住），窗口桥在打包版里也要能跑起来。
  const blockLayer = await windows.world.evaluate(async () => {
    const world = await window.petAPI!.world.get();
    return world.objects.find((item) => item.kind === 'block' && item.block === 'stone')?.layer ?? null;
  });
  assert.equal(blockLayer, 'desktop', 'blocks should default to the desktop layer');
  // 窗口桥要等 PowerShell 起来才有数据（首帧 ~1s，慢机器更久），这里轮询 15 秒。
  const bridge = await windows.world.evaluate(async () => {
    for (let attempt = 0; attempt < 30; attempt += 1) {
      const snapshot = await window.petAPI!.world.maskSnapshot();
      if (snapshot.available) return { available: true, rectsArray: Array.isArray(snapshot.rects) };
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    return { available: false, rectsArray: false };
  });
  assert.equal(bridge.available, true, 'window bridge should be live in the packaged build');
  assert.equal(bridge.rectsArray, true, 'desktop mask should expose window rects');

  const tnt = await windows.dashboard.evaluate(() => window.petAPI!.actions.placeTnt());
  assert.equal(tnt.ok, true, tnt.message);
  await windows.world.waitForFunction(async () => (await window.petAPI!.world.get()).objects.some((item) => item.kind === 'tnt'));

  const sleep = await windows.dashboard.evaluate(() => window.petAPI!.actions.sleep());
  assert.equal(sleep.ok, true, sleep.message);
  await windows.world.waitForFunction(async () => (await window.petAPI!.world.get()).objects.some((item) => item.kind === 'bed'));
  await windows.pet.waitForFunction(() => document.getElementById('pet-container')?.dataset.visual === 'sleep');
  const wake = await windows.dashboard.evaluate(() => window.petAPI!.actions.wake());
  assert.equal(wake.ok, true, wake.message);
  await windows.pet.waitForFunction(() => document.getElementById('pet-container')?.dataset.visual !== 'sleep');

  await windows.pet.evaluate(() => {
    const container = document.getElementById('pet-container');
    if (!container) throw new Error('pet container is missing');
    const eventLog: string[] = [];
    for (const eventName of ['click', 'pointerdown', 'pointermove', 'pointerup']) {
      container.addEventListener(eventName, () => eventLog.push(eventName));
    }
    container.addEventListener('contextmenu', (event) => {
      eventLog.push(event.type);
      event.preventDefault();
      event.stopImmediatePropagation();
    }, { capture: true });
    (window as typeof window & { __petMouseEvents?: string[] }).__petMouseEvents = eventLog;
  });
  const petBounds = await windows.pet.locator('#pet-container').boundingBox();
  assert.ok(petBounds, 'pet container should have clickable bounds');
  const center = { x: petBounds.x + petBounds.width / 2, y: petBounds.y + petBounds.height / 2 };
  await windows.pet.mouse.click(center.x, center.y);
  await windows.pet.waitForFunction(
    () => (window as typeof window & { __petMouseEvents?: string[] }).__petMouseEvents?.includes('click') === true,
  );
  assert.notEqual(
    await windows.pet.evaluate(() => document.getElementById('pet-container')?.dataset.state),
    'idle',
    'a real left click should trigger the tap state',
  );
  await windows.pet.mouse.click(center.x, center.y, { button: 'right' });
  await windows.pet.mouse.move(center.x, center.y);
  await windows.pet.mouse.down();
  await windows.pet.mouse.move(center.x + 24, center.y + 16, { steps: 4 });
  await windows.pet.mouse.up();
  const mouseEvents = await windows.pet.evaluate(
    () => (window as typeof window & { __petMouseEvents?: string[] }).__petMouseEvents ?? [],
  );
  for (const eventName of ['contextmenu', 'pointerdown', 'pointermove', 'pointerup']) {
    assert.ok(mouseEvents.includes(eventName), `real mouse test did not receive ${eventName}`);
  }
  await windows.pet.waitForFunction(
    () => document.getElementById('pet-container')?.dataset.state === 'idle',
    undefined,
    { timeout: 5_000 },
  );

  const interactions = await windows.pet.evaluate(() => window.petAPI!.interactions.list());
  assert.ok(interactions.length > 0);
  for (const interaction of interactions) {
    await windows.pet.evaluate((id) => window.petAPI!.interactions.trigger(id), interaction.id);
    await windows.pet.waitForFunction(
      (stateId) => document.getElementById('pet-container')?.dataset.state === stateId,
      interaction.stateId,
    );
    await windows.pet.waitForFunction(
      () => document.getElementById('pet-container')?.dataset.state === 'idle',
      undefined,
      { timeout: interaction.durationMs + 2_000 },
    );
  }

  const defaultProfile = await windows.dashboard.evaluate(() => window.petAPI!.profile.get());
  assert.ok(defaultProfile.displayName.length > 0, 'profile should have a default display name');
  await windows.dashboard.evaluate(() => window.petAPI!.profile.update({ displayName: '测试史蒂夫' }));
  await windows.dashboard.waitForFunction(
    () => document.getElementById('pet-name')?.textContent === '测试史蒂夫',
  );

  const originalSettings = await windows.dashboard.evaluate(() => window.petAPI!.settings.get());
  const expectedAlwaysOnTop = !originalSettings.alwaysOnTop;
  await windows.dashboard.evaluate(
    (alwaysOnTop) => window.petAPI!.settings.update({ alwaysOnTop }),
    expectedAlwaysOnTop,
  );
  const savedReminder = await windows.reminder.evaluate(() => window.petAPI!.reminders.save({
    text: 'E2E reminder',
    dueAt: new Date(Date.now() + 300_000).toISOString(),
  }));
  assert.equal(
    (await windows.reminder.evaluate(() => window.petAPI!.reminders.list())).some((item) => item.id === savedReminder.id),
    true,
    'saved reminder should be visible immediately',
  );

  // 豆包信号 → 常驻提醒窗 → 点「收到」才关闭
  const signalDir = path.join(userData, 'signals');
  await mkdir(signalDir, { recursive: true });
  await writeSignalAtomic(signalDir, 'e2e-progress.json', { kind: 'progress', title: 'E2E 任务', text: 'E2E 阶段进度', percent: 76 });
  let pendingNotices: Array<{ id: string; kind?: string; taskTitle?: string; percent?: number }> = [];
  for (let attempt = 0; attempt < 80; attempt += 1) {
    pendingNotices = await windows.reminder.evaluate(() => window.petAPI!.notices.pending());
    if (pendingNotices.length > 0) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.equal(pendingNotices.length, 1, 'one progress signal should enqueue exactly one notice');
  assert.equal(pendingNotices[0]?.kind, 'progress', 'progress kind should survive the signal pipeline');
  assert.equal(pendingNotices[0]?.taskTitle, 'E2E 任务', 'task title should survive the signal pipeline');
  assert.equal(pendingNotices[0]?.percent, 76, 'progress percent should survive the signal pipeline');
  let monitorState = await windows.dashboard.evaluate(() => window.petAPI!.doubaoMonitor.state());
  assert.equal(monitorState.status, 'working');
  assert.equal(monitorState.taskTitle, 'E2E 任务');
  assert.equal(monitorState.detail, 'E2E 阶段进度');
  assert.equal(monitorState.percent, 76);
  await windows.reminder.waitForFunction(
    () => document.getElementById('notice-panel')?.classList.contains('hidden') === false,
  );
  assert.equal(
    (await snapshot(application)).roles.find((item) => item.role === 'reminder')?.visible,
    true,
    'the reminder window should be visible until the notice is acknowledged',
  );
  await windows.reminder.evaluate((id) => window.petAPI!.notices.ack(id), pendingNotices[0]!.id);
  await windows.reminder.waitForFunction(
    async () => (await window.petAPI!.notices.pending()).length === 0,
    undefined,
    { timeout: 5_000 },
  );
  await new Promise((resolve) => setTimeout(resolve, 400));
  // 提醒窗现在承载卡片栈：通知确认后若还有卡片（如成就卡），窗口会继续停留。
  const leftoverCards = await windows.reminder.evaluate(() => window.petAPI!.cards.list());
  for (const card of leftoverCards) {
    await windows.reminder.evaluate((id) => window.petAPI!.cards.complete(id), card.id);
  }
  await new Promise((resolve) => setTimeout(resolve, 400));
  assert.equal(
    (await snapshot(application)).roles.find((item) => item.role === 'reminder')?.visible,
    false,
    'the reminder window should hide after the last notice is acknowledged',
  );

  // 等待回复 / 失败信号：状态机更新到等待与终态，失败卡带任务标题
  await writeSignalAtomic(signalDir, 'e2e-wait.json', { kind: 'wait-reply', title: 'E2E 任务', text: 'E2E 等待确认' });
  for (let attempt = 0; attempt < 80; attempt += 1) {
    monitorState = await windows.dashboard.evaluate(() => window.petAPI!.doubaoMonitor.state());
    if (monitorState.status === 'waiting-reply') break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.equal(monitorState.status, 'waiting-reply');
  assert.equal(monitorState.taskTitle, 'E2E 任务');
  assert.equal(monitorState.detail, 'E2E 等待确认');
  for (let attempt = 0; attempt < 80; attempt += 1) {
    pendingNotices = await windows.reminder.evaluate(() => window.petAPI!.notices.pending());
    if (pendingNotices.length > 0) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.equal(pendingNotices[0]?.kind, 'wait-reply');
  for (const notice of pendingNotices) await windows.reminder.evaluate((id) => window.petAPI!.notices.ack(id), notice.id);
  for (const card of await windows.reminder.evaluate(() => window.petAPI!.cards.list())) {
    await windows.reminder.evaluate((id) => window.petAPI!.cards.complete(id), card.id);
  }
  await writeSignalAtomic(signalDir, 'e2e-failed.json', { kind: 'task-failed', title: 'E2E 任务', text: 'E2E 失败原因' });
  for (let attempt = 0; attempt < 80; attempt += 1) {
    monitorState = await windows.dashboard.evaluate(() => window.petAPI!.doubaoMonitor.state());
    if (monitorState.status === 'failed') break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.equal(monitorState.status, 'failed');
  assert.equal(monitorState.detail, 'E2E 失败原因');
  for (let attempt = 0; attempt < 80; attempt += 1) {
    pendingNotices = await windows.reminder.evaluate(() => window.petAPI!.notices.pending());
    if (pendingNotices.length > 0) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.equal(pendingNotices[0]?.kind, 'task-failed');
  assert.equal(pendingNotices[0]?.taskTitle, 'E2E 任务');
  for (const notice of pendingNotices) await windows.reminder.evaluate((id) => window.petAPI!.notices.ack(id), notice.id);
  for (const card of await windows.reminder.evaluate(() => window.petAPI!.cards.list())) {
    await windows.reminder.evaluate((id) => window.petAPI!.cards.complete(id), card.id);
  }
  await new Promise((resolve) => setTimeout(resolve, 400));

  // 多条通知同时排队：确认较早的卡片后，界面必须同步移除该卡片，不能留下幽灵卡片。
  await writeSignalAtomic(signalDir, 'e2e-queue-a.json', { kind: 'progress', title: 'E2E 队列 A', text: '第一条排队通知', percent: 20 });
  await writeSignalAtomic(signalDir, 'e2e-queue-b.json', { kind: 'task-failed', title: 'E2E 队列 B', text: '第二条排队通知' });
  for (let attempt = 0; attempt < 80; attempt += 1) {
    pendingNotices = await windows.reminder.evaluate(() => window.petAPI!.notices.pending());
    if (pendingNotices.length === 2) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.equal(pendingNotices.length, 2, 'two queued signals should enqueue two notices');
  await windows.reminder.waitForFunction(
    () => document.querySelectorAll('#notice-panel article.card').length === 2,
    undefined,
    { timeout: 5_000 },
  );
  await windows.reminder.locator('#notice-panel article.card', { hasText: 'E2E 队列 A' }).locator('button', { hasText: '收到' }).click();
  await windows.reminder.waitForFunction(
    () => {
      const cards = Array.from(document.querySelectorAll('#notice-panel article.card'));
      return cards.length === 1 && !cards.some((node) => (node.textContent ?? '').includes('E2E 队列 A'));
    },
    undefined,
    { timeout: 5_000 },
  );
  const remainingNotice = await windows.reminder.evaluate(() => window.petAPI!.notices.pending());
  assert.equal(remainingNotice.length, 1, 'acknowledging the older queued notice should remove it from the queue');
  assert.equal(remainingNotice[0]?.taskTitle, 'E2E 队列 B');
  await windows.reminder.locator('#notice-panel article.card', { hasText: 'E2E 队列 B' }).locator('button', { hasText: '收到' }).click();
  await windows.reminder.waitForFunction(
    async () => (await window.petAPI!.notices.pending()).length === 0,
    undefined,
    { timeout: 5_000 },
  );
  for (const card of await windows.reminder.evaluate(() => window.petAPI!.cards.list())) {
    await windows.reminder.evaluate((id) => window.petAPI!.cards.complete(id), card.id);
  }
  await new Promise((resolve) => setTimeout(resolve, 400));

  // 点 × 关闭提醒窗也要真正确认通知，不能留到 90 秒兜底定时器把它又弹回来。
  await writeSignalAtomic(signalDir, 'e2e-done-close.json', { kind: 'task-done', title: 'E2E 关闭测试', text: '点关闭后不应反复弹出' });
  for (let attempt = 0; attempt < 80; attempt += 1) {
    pendingNotices = await windows.reminder.evaluate(() => window.petAPI!.notices.pending());
    if (pendingNotices.length > 0) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.equal(pendingNotices[0]?.kind, 'task-done');
  await windows.reminder.waitForFunction(
    () => document.querySelectorAll('#notice-panel article.card').length > 0,
    undefined,
    { timeout: 5_000 },
  );
  await windows.reminder.locator('#close-btn').click();
  await windows.reminder.waitForFunction(
    async () => (await window.petAPI!.notices.pending()).length === 0,
    undefined,
    { timeout: 5_000 },
  );
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(
    (await snapshot(application)).roles.find((item) => item.role === 'reminder')?.visible,
    false,
    'clicking close should acknowledge notices and hide the reminder window',
  );

  // 到点的提醒卡点 × 关闭后，切换办公/默认模式不能把旧提醒重新弹出来。
  await windows.dashboard.evaluate(() => window.petAPI!.reminders.save({
    text: 'E2E 模式切换不重弹',
    dueAt: new Date().toISOString(),
  }));
  await windows.reminder.waitForFunction(
    () => document.querySelectorAll('#notice-panel article.card').length > 0,
    undefined,
    { timeout: 5_000 },
  );
  assert.equal(
    (await snapshot(application)).roles.find((item) => item.role === 'reminder')?.visible,
    true,
    'a due reminder should show its card stack',
  );
  await windows.reminder.locator('#close-btn').click();
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(
    (await snapshot(application)).roles.find((item) => item.role === 'reminder')?.visible,
    false,
    'clicking close should hide the reminder card stack',
  );
  const toggledOffice = await windows.dashboard.evaluate(() => window.petAPI!.office.toggle(true));
  assert.equal(toggledOffice.mode, 'office');
  const toggledDefault = await windows.dashboard.evaluate(() => window.petAPI!.office.toggle(false));
  assert.equal(toggledDefault.mode, 'default');
  await new Promise((resolve) => setTimeout(resolve, 700));
  assert.equal(
    (await snapshot(application)).roles.find((item) => item.role === 'reminder')?.visible,
    false,
    'switching office/default mode must not reopen a reminder that was already closed',
  );
  for (const card of await windows.reminder.evaluate(() => window.petAPI!.cards.list())) {
    await windows.reminder.evaluate((id) => window.petAPI!.cards.dismiss(id), card.id);
  }
  await new Promise((resolve) => setTimeout(resolve, 300));

  // 办公模式关闭提醒弹窗时到点的提醒仍应先压住，退出办公回默认后再补提示。
  await windows.dashboard.evaluate(async () => {
    const current = await window.petAPI!.settings.get();
    await window.petAPI!.settings.update({
      officeMode: { ...current.officeMode, enabled: true, reminderInterrupt: false },
    });
  });
  const suppressedOffice = await windows.dashboard.evaluate(() => window.petAPI!.office.toggle(true));
  assert.equal(suppressedOffice.mode, 'office');
  await windows.dashboard.evaluate(() => window.petAPI!.reminders.save({
    text: 'E2E 办公后补提示',
    dueAt: new Date().toISOString(),
  }));
  await new Promise((resolve) => setTimeout(resolve, 500));
  assert.equal(
    (await snapshot(application)).roles.find((item) => item.role === 'reminder')?.visible,
    false,
    'reminders due while office popup is disabled should stay hidden',
  );
  const backToDefault = await windows.dashboard.evaluate(() => window.petAPI!.office.toggle(false));
  assert.equal(backToDefault.mode, 'default');
  await windows.reminder.waitForFunction(
    () => Array.from(document.querySelectorAll('#notice-panel article.card')).some((node) => (node.textContent ?? '').includes('E2E 办公后补提示')),
    undefined,
    { timeout: 5_000 },
  );
  assert.equal(
    (await snapshot(application)).roles.find((item) => item.role === 'reminder')?.visible,
    true,
    'a reminder suppressed by office mode should surface after returning to default mode',
  );
  for (const card of await windows.reminder.evaluate(() => window.petAPI!.cards.list())) {
    await windows.reminder.evaluate((id) => window.petAPI!.cards.dismiss(id), card.id);
  }
  await windows.dashboard.evaluate(async () => {
    const current = await window.petAPI!.settings.get();
    await window.petAPI!.settings.update({
      officeMode: { ...current.officeMode, reminderInterrupt: true },
    });
  });
  await new Promise((resolve) => setTimeout(resolve, 300));

  await windows.pet.evaluate(async () => {
    await window.petAPI!.window.showDashboard();
    await window.petAPI!.window.hidePet();
  });
  await windows.dashboard.evaluate(() => window.petAPI!.window.hideDashboard());
  await windows.reminder.evaluate(() => window.petAPI!.window.hideReminder());
  const hidden = await snapshot(application);
  assert.equal(hidden.roles.every((item) => !item.visible), true, 'all windows should be hideable while tray keeps app alive');

  const second = spawn(await packagedExecutable(), [], {
    env: { ...process.env, PET_E2E_USER_DATA: userData },
    stdio: 'ignore',
  });
  const secondExit = await Promise.race([
    new Promise<number | null>((resolve, reject) => {
      second.once('error', reject);
      second.once('exit', resolve);
    }),
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error('second instance did not exit')), 10_000)),
  ]);
  assert.equal(secondExit, 0);
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal((await snapshot(application)).roles.find((item) => item.role === 'pet')?.visible, true);

  await quitGracefully(application);
  const settingsFile = JSON.parse(await readFile(path.join(userData, 'settings.json'), 'utf8'));
  assert.equal(settingsFile.alwaysOnTop, expectedAlwaysOnTop);
  await readFile(path.join(userData, 'pet-stats.json'), 'utf8');
  assert.equal(
    JSON.parse(await readFile(path.join(userData, 'reminders.json'), 'utf8')).some((item: { id: string }) => item.id === savedReminder.id),
    true,
    'reminder should be persisted during normal exit',
  );
  assert.equal((await readdir(userData)).some((name) => name.includes('runtime-failed') || name.endsWith('.tmp')), false);

  application = await launchPackaged(userData);
  windows = await waitForWindows(application);
  assert.equal(
    (await windows.dashboard.evaluate(() => window.petAPI!.settings.get())).alwaysOnTop,
    expectedAlwaysOnTop,
    'settings should persist across a normal restart',
  );
  assert.equal(
    (await windows.dashboard.evaluate(() => window.petAPI!.profile.get())).displayName,
    '测试史蒂夫',
    'edited display name should persist across a normal restart',
  );
  assert.equal(
    (await windows.reminder.evaluate(() => window.petAPI!.reminders.list())).some((item) => item.id === savedReminder.id),
    true,
    'reminder should survive a normal restart',
  );
  assert.equal(
    await windows.dashboard.evaluate((id) => window.petAPI!.reminders.remove(id), savedReminder.id),
    true,
    'saved reminder should be removable',
  );
  await quitGracefully(application);
  console.log('E2E: PASS (startup, real mouse events, four windows, tray, interactions, world/inventory/survival, sleep/wake, settings/reminder persistence, hide/show, exit, single instance).');
} finally {
  try {
    await application.close();
  } catch {
    // The normal path already closed the application.
  }
  await rm(userData, { recursive: true, force: true });
}
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
