import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { launchPackaged, quitGracefully, waitForWindows } from '../tests/e2e/helpers';

const OUT = 'C:/temp';

async function menuClick(windows: Awaited<ReturnType<typeof waitForWindows>>, label: string): Promise<boolean> {
  return windows.world.evaluate((targetLabel) => {
    const nodes = Array.from(document.querySelectorAll('#mc-context-menu .mc-menu-item'));
    const match = nodes.find((node) => node.querySelector('.mc-menu-label')?.textContent === targetLabel && !node.classList.contains('disabled'));
    if (!match) return false;
    match.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    return true;
  }, label);
}

async function main(): Promise<void> {
  const userData = await mkdtemp(path.join(os.tmpdir(), 'steve-fixcheck-'));
  const application = await launchPackaged(userData);
  try {
    const windows = await waitForWindows(application);
    await new Promise((resolve) => setTimeout(resolve, 500));

    // 1. 小屋：确认“互动”按钮区域已经消失，并截陪伴页。
    await windows.pet.evaluate(() => window.petAPI!.window.showDashboard());
    await new Promise((resolve) => setTimeout(resolve, 300));
    await windows.dashboard.click('button[data-tab="companion"]');
    await new Promise((resolve) => setTimeout(resolve, 300));
    const interactions = await windows.dashboard.evaluate(() => ({
      list: Boolean(document.getElementById('interactions-list')),
      buttons: Array.from(document.querySelectorAll('button')).filter((button) => /互动/.test(button.textContent ?? '')).map((button) => button.textContent?.trim()),
    }));
    console.log('interactions', JSON.stringify(interactions));
    await windows.dashboard.screenshot({ path: path.join(OUT, 'steve-companion-no-interactions.png') });

    // 2. 背包床图标：把床放进 0 号格并裁出该格。
    await windows.dashboard.evaluate(async () => {
      const snap = await window.petAPI!.inventory.get();
      if (!snap.main.some((stack) => stack?.id === 'red_bed')) await window.petAPI!.inventory.give('red_bed', 1);
      const bed = (await window.petAPI!.inventory.get()).main.findIndex((stack) => stack?.id === 'red_bed');
      if (bed >= 0) await window.petAPI!.inventory.put({ area: 'main', index: 0 }, { id: 'red_bed', count: 1 });
      if (bed > 0) await window.petAPI!.inventory.destroySlot({ area: 'main', index: bed }, 1);
    });
    await windows.dashboard.click('button[data-tab="inventory"]');
    await new Promise((resolve) => setTimeout(resolve, 300));
    const bedSlot = await windows.dashboard.evaluate(() => {
      const slot = Array.from(document.querySelectorAll('.inv-slot')).find((node) => node.querySelector('img')?.alt === '红床');
      const rect = slot?.getBoundingClientRect();
      return rect ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height } : null;
    });
    console.log('bed slot', JSON.stringify(bedSlot));
    await windows.dashboard.screenshot({ path: path.join(OUT, 'steve-dashboard-bed.png') });
    if (bedSlot) await windows.dashboard.screenshot({ path: path.join(OUT, 'steve-dashboard-bed-slot.png'), clip: bedSlot });
    await windows.dashboard.evaluate(() => window.petAPI!.window.hideDashboard());
    await new Promise((resolve) => setTimeout(resolve, 300));

    // 3. 放置床：走真实 sleep 入口，截桌面世界。
    await windows.dashboard.evaluate(async () => {
      await window.petAPI!.actions.sleep();
    });
    await new Promise((resolve) => setTimeout(resolve, 1300));
    await windows.world.screenshot({ path: path.join(OUT, 'steve-bed-world.png') });
    const bedObjects = await windows.dashboard.evaluate(async () => (await window.petAPI!.world.get()).objects.filter((object) => object.kind === 'bed'));
    console.log('bedObjects', JSON.stringify(bedObjects));
    await windows.dashboard.evaluate(async () => {
      await window.petAPI!.actions.wake();
    });
    await new Promise((resolve) => setTimeout(resolve, 400));

    // 4. 桶放在主背包第 20 格（不在快捷栏），从右键菜单倒水。
    await windows.dashboard.evaluate(async () => {
      await window.petAPI!.inventory.put({ area: 'main', index: 20 }, { id: 'water_bucket', count: 1 });
    });
    const before = await windows.dashboard.evaluate(async () => (await window.petAPI!.inventory.get()).main.map((stack, index) => ({ index, id: stack?.id, count: stack?.count })).filter((stack) => stack.id));
    console.log('inventory before pour', JSON.stringify(before.filter((stack) => /bucket/.test(stack.id ?? ''))));
    await windows.pet.evaluate(() => window.petAPI!.window.showContextMenu());
    await new Promise((resolve) => setTimeout(resolve, 250));
    await windows.world.locator('.mc-menu-item.has-sub').filter({ hasText: '🪣 流体' }).first().hover().catch(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 200));
    await windows.world.screenshot({ path: path.join(OUT, 'steve-menu-fluid.png') });
    const clickedPour = await menuClick(windows, '💧 倒一桶水');
    console.log('clicked pour', clickedPour);
    await new Promise((resolve) => setTimeout(resolve, 500));
    const afterPour = await windows.dashboard.evaluate(async () => {
      const inventory = await window.petAPI!.inventory.get();
      const world = await window.petAPI!.world.get();
      return {
        buckets: inventory.main.map((stack, index) => ({ index, id: stack?.id, count: stack?.count })).filter((stack) => /bucket/.test(stack.id ?? '')),
        fluids: world.objects.filter((object) => object.kind === 'fluid').map((object) => ({ fluid: object.fluid, source: object.source, col: object.col, row: object.row, level: object.level })),
      };
    });
    console.log('after pour', JSON.stringify(afterPour));
    await new Promise((resolve) => setTimeout(resolve, 4200));
    await windows.world.screenshot({ path: path.join(OUT, 'steve-fluid-world.png') });
    const spread = await windows.dashboard.evaluate(async () => (await window.petAPI!.world.get()).objects.filter((object) => object.kind === 'fluid').length);
    console.log('spread fluid cells', spread);

    // 5. 右键菜单收起流体源。
    await windows.pet.evaluate(() => window.petAPI!.window.showContextMenu());
    await new Promise((resolve) => setTimeout(resolve, 250));
    const clickedPick = await menuClick(windows, '🪣 收起附近流体');
    console.log('clicked pick', clickedPick);
    await new Promise((resolve) => setTimeout(resolve, 500));
    const afterPick = await windows.dashboard.evaluate(async () => {
      const inventory = await window.petAPI!.inventory.get();
      const world = await window.petAPI!.world.get();
      return {
        buckets: inventory.main.map((stack, index) => ({ index, id: stack?.id, count: stack?.count })).filter((stack) => /bucket/.test(stack.id ?? '')),
        fluids: world.objects.filter((object) => object.kind === 'fluid').length,
      };
    });
    console.log('after pick', JSON.stringify(afterPick));
    await quitGracefully(application);
  } finally {
    await application.close().catch(() => undefined);
    await rm(userData, { recursive: true, force: true });
  }
}

void main().catch((error) => { console.error(error); process.exitCode = 1; });
