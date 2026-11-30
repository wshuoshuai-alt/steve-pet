import { chromium } from 'playwright';

const PORT = Number(process.argv[2] ?? 9333);
const out = process.argv[3] ?? 'C:\\temp\\scroll.png';
const tab = process.argv[4] ?? 'settings';
const selector = process.argv[5] ?? '.eff-orb-list';
const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
const pages = browser.contexts().flatMap((context) => context.pages());
const dashboard = pages.find((page) => page.url().includes('/dashboard_window/'));
await dashboard.evaluate((name) => {
  const button = document.querySelector(`.mc-tab[data-tab="${name}"]`);
  button?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
}, tab);
await dashboard.waitForTimeout(300);
await dashboard.evaluate((sel) => {
  document.querySelector(sel)?.scrollIntoView({ block: 'center' });
}, selector);
await dashboard.waitForTimeout(400);
const box = await dashboard.evaluate((sel) => {
  const el = document.querySelector(sel);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) };
}, selector);
if (!box) throw new Error('selector not found');
await dashboard.screenshot({ path: out, clip: box });
console.log('saved', out);
await browser.close();
