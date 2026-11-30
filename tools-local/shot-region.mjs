/** 截取小屋某个区域（按选择器），用于放大复核排版细节 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const PORT = Number(process.argv[2] ?? 9333);
const OUT = process.argv[3] ?? 'C:\\temp\\region.png';
const TAB = process.argv[4] ?? 'inventory';
const SELECTOR = process.argv[5] ?? '.inventory-panel';
mkdirSync(OUT.replace(/[^\\/]+$/, ''), { recursive: true });
const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
const pages = browser.contexts().flatMap((context) => context.pages());
const pet = pages.find((page) => page.url().includes('/pet_window/'));
const dashboard = pages.find((page) => page.url().includes('/dashboard_window/'));
if (!pet || !dashboard) throw new Error('missing pages');
await pet.evaluate(() => window.petAPI.window.showDashboard());
await dashboard.waitForTimeout(800);
await dashboard.setViewportSize({ width: 720, height: 900 });
await dashboard.evaluate((tabId) => {
  const buttons = [...document.querySelectorAll('.mc-tab')];
  const index = { status: 0, companion: 1, inventory: 2, efficiency: 3, settings: 4 }[tabId];
  if (buttons[index]) buttons[index].click();
}, TAB);
await dashboard.waitForTimeout(500);
const box = await dashboard.locator(SELECTOR).first().boundingBox();
console.log(JSON.stringify(box));
if (!box) throw new Error('no box');
await dashboard.screenshot({
  path: OUT,
  clip: { x: box.x - 8, y: box.y - 8, width: box.width + 16, height: box.height + 16 },
});
const info = await dashboard.evaluate((sel) => {
  const panel = document.querySelector(sel);
  const slots = [...panel.querySelectorAll('.inv-slot')].slice(0, 12);
  return {
    panel: panel.getBoundingClientRect().toJSON(),
    style: {
      backgroundSize: getComputedStyle(panel).backgroundSize,
      backgroundPosition: getComputedStyle(panel).backgroundPosition,
      border: getComputedStyle(panel).border,
      padding: getComputedStyle(panel).padding,
    },
    slots: slots.map((s) => ({ left: s.style.left, top: s.style.top, w: s.offsetWidth, h: s.offsetHeight })),
  };
}, SELECTOR);
console.log(JSON.stringify(info, null, 1));
await browser.close();
