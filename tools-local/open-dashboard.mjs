import { chromium } from 'playwright';

const PORT = Number(process.argv[2] ?? 9333);
const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
const pages = browser.contexts().flatMap((context) => context.pages());
const pet = pages.find((page) => page.url().includes('/pet_window/'));
const dashboard = pages.find((page) => page.url().includes('/dashboard_window/'));
if (!pet || !dashboard) throw new Error('missing pet/dashboard page');
await pet.evaluate(() => window.petAPI.window.showDashboard());
await dashboard.waitForTimeout(800);
const tabs = await dashboard.evaluate(() => [...document.querySelectorAll('.mc-tab')].map((tab) => tab.textContent?.trim()));
console.log('tabs', tabs);
const geometry = await dashboard.evaluate(() => ({ screenX: window.screenX, screenY: window.screenY, w: innerWidth, h: innerHeight, dpr: devicePixelRatio }));
console.log('geometry', geometry);
// 挂上 hover 计数，供后续读取
await dashboard.evaluate(() => {
  window.__hover = { over: 0, out: 0 };
  document.addEventListener('mouseover', () => { window.__hover.over += 1; }, true);
  document.addEventListener('mouseout', () => { window.__hover.out += 1; }, true);
});
console.log('ready; hold 90s');
await new Promise((resolve) => setTimeout(resolve, 90000));
await browser.close();
