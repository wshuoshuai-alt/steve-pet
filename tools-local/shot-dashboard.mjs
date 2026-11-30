/** 截图对比：当前（bloom+serenity）vs 仅 serenity */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const PORT = Number(process.argv[2] ?? 9333);
const OUT = process.argv[3] ?? 'C:\\temp\\dash-shots';
mkdirSync(OUT, { recursive: true });
const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
const pages = browser.contexts().flatMap((context) => context.pages());
const pet = pages.find((page) => page.url().includes('/pet_window/'));
const dashboard = pages.find((page) => page.url().includes('/dashboard_window/'));
if (!pet || !dashboard) throw new Error('missing pages');
await pet.evaluate(() => window.petAPI.window.showDashboard());
await dashboard.waitForTimeout(900);
await dashboard.setViewportSize({ width: 720, height: 800 });

const tabs = ['status', 'companion', 'backpack', 'efficiency', 'settings'];
for (const tag of ['both', 'serenity']) {
  for (const tab of tabs) {
    await dashboard.evaluate(({ tab, tag }) => {
      document.body.className = tag === 'both' ? 'bloom-ui serenity-ui' : 'serenity-ui';
      const buttons = [...document.querySelectorAll('.mc-tab')];
      const index = { status: 0, companion: 1, backpack: 2, efficiency: 3, settings: 4 }[tab];
      if (buttons[index]) buttons[index].click();
      document.body.dataset.tab = tab;
    }, { tab, tag });
    await dashboard.waitForTimeout(450);
    await dashboard.screenshot({ path: `${OUT}\\${tag}-${tab}.png` });
  }
}
console.log('shots saved to', OUT);
await browser.close();
