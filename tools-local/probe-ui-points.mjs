import { chromium } from 'playwright';

const PORT = Number(process.argv[2] ?? 9333);
const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
const pages = browser.contexts().flatMap((context) => context.pages());
const dashboard = pages.find((page) => page.url().includes('/dashboard_window/'));
await dashboard.evaluate(() => {
  const buttons = [...document.querySelectorAll('.mc-tab')];
  if (buttons[3]) buttons[3].click();
});
await dashboard.waitForTimeout(400);
const targets = await dashboard.evaluate(() => {
  const pick = (sel, label) => {
    const el = document.querySelector(sel);
    if (!el) return undefined;
    const rect = el.getBoundingClientRect();
    const screenX = window.screenX + rect.x + rect.width / 2;
    const screenY = window.screenY + rect.y + rect.height / 2;
    return { label, x: Math.round(screenX), y: Math.round(screenY), w: Math.round(rect.width), h: Math.round(rect.height) };
  };
  return [
    pick('.mc-tab[data-tab="settings"]', 'tab-settings'),
    pick('#toggle-capture-hide', 'capture-hide-switch'),
    pick('.eff-subtab', 'eff-subtab'),
  ];
});
console.log(JSON.stringify(targets));
await browser.close();
