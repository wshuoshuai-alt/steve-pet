import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const pages = (await Promise.all(b.contexts().map((c) => c.pages()))).flat();
const dash = pages.find((x) => x.url().includes('dashboard_window'));
await dash.evaluate(() => document.querySelector('[data-tab="efficiency"]')?.click());
await new Promise((r) => setTimeout(r, 400));
const info = await dash.evaluate(() => {
  const root = document.getElementById('efficiency-root');
  const stats = document.querySelector('.eff-stats');
  const cards = [...document.querySelectorAll('.eff-stat')].map((c) => c.getBoundingClientRect().toJSON());
  const page = document.querySelector('#tab-efficiency');
  const scroller = document.querySelector('.mc-scroll');
  return {
    viewport: { w: innerWidth, h: innerHeight },
    scrollW: scroller?.scrollWidth,
    clientW: scroller?.clientWidth,
    page: page.getBoundingClientRect().toJSON(),
    stats: stats?.getBoundingClientRect().toJSON(),
    cards,
    root: root.getBoundingClientRect().toJSON(),
  };
});
console.log(JSON.stringify(info, null, 1));
await b.close();
