import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const pages = (await Promise.all(b.contexts().map((c) => c.pages()))).flat();
const dash = pages.find((x) => x.url().includes('dashboard_window'));
await dash.evaluate(() => document.querySelector('[data-tab="status"]')?.click());
await new Promise((r) => setTimeout(r, 400));
const info = await dash.evaluate(() => {
  const list = [...document.querySelectorAll('#tab-status .mc-section, #tab-status .mc-slot, #tab-status .mc-effects, #tab-status .mc-effects-list, #tab-status .mc-profile')];
  return list.map((el) => ({ cls: el.className, bg: getComputedStyle(el).backgroundImage.slice(0, 90), color: getComputedStyle(el).backgroundColor, border: getComputedStyle(el).borderColor }));
});
console.log(JSON.stringify(info, null, 1));
await b.close();
