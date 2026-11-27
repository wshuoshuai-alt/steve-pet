import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { launchPackaged, quitGracefully, waitForWindows } from '../tests/e2e/helpers';

async function placeBlock(windows: Awaited<ReturnType<typeof waitForWindows>>, id: string): Promise<void> {
  await windows.dashboard.evaluate(async (itemId) => {
    await window.petAPI!.inventory.put({ area: 'main', index: 0 }, { id: itemId, count: 16 });
    await window.petAPI!.actions.placeBlock(itemId);
  }, id);
  await new Promise((resolve) => setTimeout(resolve, 160));
}

async function runEmote(
  windows: Awaited<ReturnType<typeof waitForWindows>>,
  id: string,
  label: string,
  delayMs: number,
): Promise<void> {
  await windows.pet.evaluate(() => window.petAPI!.window.showContextMenu());
  await new Promise((resolve) => setTimeout(resolve, 220));
  const clicked = await windows.world.evaluate((targetLabel) => {
    const nodes = Array.from(document.querySelectorAll('#mc-context-menu .mc-menu-item'));
    const match = nodes.find((node) => node.querySelector('.mc-menu-label')?.textContent === targetLabel);
    if (!match) return false;
    match.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    return true;
  }, label);
  if (!clicked) throw new Error(`menu action not found: ${label}`);
  await new Promise((resolve) => setTimeout(resolve, delayMs));
  await windows.pet.screenshot({ path: `C:/temp/steve-emote-${id}.png` });
  if (id === 'sit') await windows.pet.screenshot({ path: 'C:/temp/steve-action-sit.png' });
  await new Promise((resolve) => setTimeout(resolve, 900));
}

async function main(): Promise<void> {
  const userData = await mkdtemp(path.join(os.tmpdir(), 'steve-visual-'));
  const application = await launchPackaged(userData);
  try {
    const windows = await waitForWindows(application);
    await windows.dashboard.evaluate(async () => {
      await window.petAPI!.inventory.put({ area: 'armor', index: 0 }, { id: 'iron_helmet', count: 1 });
      await window.petAPI!.inventory.put({ area: 'armor', index: 1 }, { id: 'iron_chestplate', count: 1 });
      await window.petAPI!.inventory.put({ area: 'armor', index: 2 }, { id: 'iron_leggings', count: 1 });
      await window.petAPI!.inventory.put({ area: 'armor', index: 3 }, { id: 'iron_boots', count: 1 });
      await window.petAPI!.inventory.put({ area: 'offhand', index: 0 }, { id: 'shield', count: 1 });
      await window.petAPI!.inventory.select(0);
    });
    await new Promise((resolve) => setTimeout(resolve, 600));
    await windows.pet.screenshot({ path: 'C:/temp/steve-armor-shield.png' });

    await windows.pet.evaluate(() => window.petAPI!.window.showDashboard());
    await windows.dashboard.click('button[data-tab="inventory"]');
    await new Promise((resolve) => setTimeout(resolve, 300));
    await windows.dashboard.screenshot({ path: 'C:/temp/steve-dashboard-inventory.png' });
    await windows.dashboard.click('button[data-tab="companion"]');
    await new Promise((resolve) => setTimeout(resolve, 300));
    await windows.dashboard.screenshot({ path: 'C:/temp/steve-dashboard-companion.png' });
    await windows.dashboard.evaluate(async () => {
      await window.petAPI!.companion.startFocus(25, 'focus');
    });
    await new Promise((resolve) => setTimeout(resolve, 900));
    await windows.pet.screenshot({ path: 'C:/temp/steve-focus-mine.png' });
    await windows.dashboard.evaluate(async () => {
      await window.petAPI!.companion.cancelFocus();
    });
    await new Promise((resolve) => setTimeout(resolve, 500));
    await windows.dashboard.click('button[data-tab="settings"]');
    await new Promise((resolve) => setTimeout(resolve, 300));
    await windows.dashboard.screenshot({ path: 'C:/temp/steve-dashboard-settings.png' });
    await windows.dashboard.click('button[data-tab="status"]');

    for (const block of ['grass_block', 'crafting_table', 'glass', 'oak_planks', 'glowstone', 'stone']) {
      await placeBlock(windows, block);
    }
    // 床和水的摆放走真实动作入口，顺便检查 2D 床和连续水面的新画法。
    await windows.dashboard.evaluate(async () => {
      const snap = await window.petAPI!.inventory.get();
      if (!snap.main.some((stack) => stack?.id === 'red_bed')) await window.petAPI!.inventory.give('red_bed', 1);
      await window.petAPI!.actions.sleep();
    });
    await new Promise((resolve) => setTimeout(resolve, 1200));
    await windows.dashboard.evaluate(async () => {
      await window.petAPI!.actions.wake();
      await window.petAPI!.inventory.put({ area: 'main', index: 0 }, { id: 'water_bucket', count: 1 });
      await window.petAPI!.actions.useBucket('water');
    });
    await new Promise((resolve) => setTimeout(resolve, 4500));
    const fluids = await windows.dashboard.evaluate(async () => {
      const state = await window.petAPI!.world.get();
      return state.objects.filter((object) => object.kind === 'fluid').map((object) => ({
        fluid: object.fluid,
        col: object.col,
        row: object.row,
        source: object.source,
      }));
    });
    console.log('fluids', JSON.stringify(fluids));
    await windows.world.screenshot({ path: 'C:/temp/steve-world-2d.png' });
    await windows.pet.screenshot({ path: 'C:/temp/steve-armor-shield-world.png' });

    const destroy = await windows.dashboard.evaluate(async () => {
      const before = await window.petAPI!.inventory.get();
      const count = before.main[1]?.count ?? 0;
      const result = await window.petAPI!.inventory.destroySlot({ area: 'main', index: 1 }, 2);
      const after = await window.petAPI!.inventory.get();
      const worldItems = (await window.petAPI!.world.get()).objects.filter((object) => object.kind === 'item').length;
      return { count, destroyed: result.destroyed, afterCount: after.main[1]?.count ?? 0, worldItems };
    });
    await windows.dashboard.evaluate(() => window.petAPI!.inventory.select(1));
    await windows.dashboard.click('button[data-tab="inventory"]');
    await new Promise((resolve) => setTimeout(resolve, 250));
    await windows.dashboard.click('.inv-slot[data-area="main"][data-index="1"]');
    await new Promise((resolve) => setTimeout(resolve, 250));
    const cursorHeld = await windows.dashboard.evaluate(() => Boolean(document.querySelector('.mc-cursor-stack:not([hidden])')));
    await windows.dashboard.click('#inventory-drop-zone');
    await new Promise((resolve) => setTimeout(resolve, 250));
    const afterBlank = await windows.dashboard.evaluate(async () => (await window.petAPI!.inventory.get()).main[1]?.count ?? 0);
    console.log('destroy', JSON.stringify({ ...destroy, cursorHeld, afterBlank }));
    await windows.pet.evaluate(() => window.petAPI!.window.showContextMenu());
    await new Promise((resolve) => setTimeout(resolve, 300));
    await windows.world.screenshot({ path: 'C:/temp/steve-menu.png' });
    await windows.world.hover('#mc-context-menu .mc-menu-item.has-sub');
    await new Promise((resolve) => setTimeout(resolve, 200));
    await windows.world.screenshot({ path: 'C:/temp/steve-menu-actions.png' });
    const emotes: Array<[string, string, number]> = [
      ['wave', '👋 挥手打招呼', 520],
      ['salute', '🫡 敬礼', 900],
      ['yes', '🙆 点头', 520],
      ['no', '🙅 摇头', 520],
      ['point', '👉 向前指', 520],
      ['cheer', '🙌 欢呼', 900],
      ['clap', '👏 鼓掌', 900],
      ['think', '🤔 思考', 1200],
      ['shrug', '🤷 耸肩', 700],
      ['facepalm', '🤦 捂脸', 1000],
      ['weep', '😭 哭泣', 1600],
      ['headbang', '🤘 甩头', 1300],
      ['dance', '💃 跳舞', 1100],
      ['dab', '🕺 嘻哈超人手势', 1000],
      ['tpose', '🧍 T 型姿势', 1100],
      ['jet', '🚀 冲天姿势', 1000],
      ['exorcist', '🌀 驱魔人姿势', 2000],
      ['zombie', '🧟 模仿僵尸', 1500],
      ['sit', '🪑 盘腿坐地', 2600],
      ['heavy-punch', '👊 蓄力重击', 500],
    ];
    for (const [id, label, delay] of emotes) {
      await runEmote(windows, id, label, delay);
    }
    await quitGracefully(application);
  } finally {
    await application.close().catch(() => undefined);
    await rm(userData, { recursive: true, force: true });
  }
}

void main().catch((error) => { console.error(error); process.exitCode = 1; });
