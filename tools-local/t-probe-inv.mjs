import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const pages = (await Promise.all(b.contexts().map((c) => c.pages()))).flat();
const dash = pages.find((x) => x.url().includes('dashboard'));
await dash.evaluate(() => {
  const btn = document.querySelector('[data-tab="inventory"]');
  if (btn) btn.click();
});
await new Promise((r) => setTimeout(r, 800));
const info = await dash.evaluate(() => {
  const p = document.querySelector('.inventory-panel');
  const h = document.querySelector('.inv-head');
  const c = document.getElementById('inv-portrait');
  const cs = getComputedStyle(h);
  const rect = (el) => (el ? el.getBoundingClientRect().toJSON() : null);
  return { panel: rect(p), head: rect(h), canvas: rect(c), css: { pos: cs.position, left: cs.left, top: cs.top, w: cs.width, h: cs.height } };
});
console.log(JSON.stringify(info, null, 1));
await b.close();
