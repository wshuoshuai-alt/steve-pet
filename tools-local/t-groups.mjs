import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const pages = (await Promise.all(b.contexts().map((c) => c.pages()))).flat();
const dash = pages.find((x) => x.url().includes('dashboard_window'));
const info = await dash.evaluate(() => {
  const groups = [...document.querySelectorAll('.settings-group')];
  return {
    tab: document.querySelector('.mc-tab.active')?.textContent,
    groups: groups.map((g) => ({ id: g.dataset.settingsGroup, title: g.querySelector('.mc-section-title')?.textContent, rect: g.getBoundingClientRect().toJSON() })),
  };
});
console.log(JSON.stringify(info, null, 1));
await b.close();
