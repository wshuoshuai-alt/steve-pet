/** 截取小屋五个页面（当前主题） */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const PORT = Number(process.argv[2] ?? 9333);
const OUT = process.argv[3] ?? 'C:\\temp\\dash-shots2';
mkdirSync(OUT, { recursive: true });
const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
const pages = browser.contexts().flatMap((context) => context.pages());
const pet = pages.find((page) => page.url().includes('/pet_window/'));
const dashboard = pages.find((page) => page.url().includes('/dashboard_window/'));
if (!pet || !dashboard) throw new Error('missing pages');
await pet.evaluate(() => window.petAPI.window.showDashboard());
await dashboard.waitForTimeout(900);
await dashboard.setViewportSize({ width: 720, height: 800 });
const tabs = ['status', 'companion', 'inventory', 'efficiency', 'settings'];
for (const tab of tabs) {
  await dashboard.evaluate((tabId) => {
    const buttons = [...document.querySelectorAll('.mc-tab')];
    const index = { status: 0, companion: 1, inventory: 2, efficiency: 3, settings: 4 }[tabId];
    if (buttons[index]) buttons[index].click();
  }, tab);
  await dashboard.waitForTimeout(420);
  await dashboard.screenshot({ path: `${OUT}\\${tab}.png` });
}
console.log('saved', OUT);
await browser.close();
