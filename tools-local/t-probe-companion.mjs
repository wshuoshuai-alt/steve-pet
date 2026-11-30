import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const pages = (await Promise.all(b.contexts().map((c) => c.pages()))).flat();
const dash = pages.find((x) => x.url().includes('dashboard_window'));
await dash.evaluate(() => document.querySelector('[data-tab="companion"]')?.click());
await new Promise((r) => setTimeout(r, 500));
const info = await dash.evaluate(() => {
  const out = [];
  const sel = ['.mc-tab-page#tab-companion', '.anniversary-showcase', '.companion-card-head', '#anniversary-count', '#new-anniversary', '.anniversary-window', '.focus-card', '#anniversary-list'];
  for (const s of sel) {
    const el = document.querySelector(s);
    if (!el) { out.push({ s, missing: true }); continue; }
    const cs = getComputedStyle(el);
    out.push({ s, r: el.getBoundingClientRect().toJSON(), pos: cs.position, display: cs.display, margin: cs.margin, pad: cs.padding });
  }
  const pts = document.querySelector('.mc-tab-page#tab-companion .mc-scroll, .mc-tab-page#tab-companion');
  return { out, scrollTop: document.querySelector('.mc-scroll')?.scrollTop };
});
console.log(JSON.stringify(info, null, 1));
await b.close();
