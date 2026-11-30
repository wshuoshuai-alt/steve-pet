import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const pages = (await Promise.all(b.contexts().map((c) => c.pages()))).flat();
const dash = pages.find((x) => x.url().includes('dashboard_window'));
for (const theme of ['sakura', 'ocean', 'forest']) {
  await dash.evaluate(async (t) => { await window.petAPI.settings.update({ theme: t }); }, theme);
  await dash.reload();
  await new Promise((r) => setTimeout(r, 1200));
  await dash.evaluate(() => document.querySelector('[data-tab="status"]')?.click());
  await new Promise((r) => setTimeout(r, 400));
  await dash.screenshot({ path: `C:\\temp\\pt-${theme}.png` });
}
await dash.evaluate(async () => { await window.petAPI.settings.update({ theme: 'garden' }); });
await dash.reload();
await b.close();
console.log('themes captured');

