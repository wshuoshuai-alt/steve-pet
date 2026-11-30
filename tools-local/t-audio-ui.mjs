import { chromium } from 'playwright';

const browser = await chromium.connectOverCDP('http://127.0.0.1:9333');
const contexts = browser.contexts();
const page = contexts.flatMap((c) => c.pages()).find((p) => p.url().includes('dashboard'));
if (!page) { console.log('NO DASHBOARD PAGE'); process.exit(1); }
const petPage = contexts.flatMap((c) => c.pages()).find((p) => p.url().includes('pet'));
if (petPage) {
  const shown = await petPage.evaluate(() => window.petAPI?.window.showDashboard().then(() => true).catch((e) => String(e)));
  console.log('SHOW', shown);
}
await new Promise((r) => setTimeout(r, 900));
const clickReport = await page.evaluate(() => {
  const btn = document.querySelector('.mc-tab[data-tab="audio"]');
  btn?.click();
  return { found: !!btn, tabAfter: document.body.dataset.tab, visible: !document.getElementById('tab-audio')?.hidden };
});
await page.waitForTimeout(4000);
const info = await page.evaluate(() => ({
  tab: document.body.dataset.tab,
  clickReport: null,
  status: document.getElementById('audio-status')?.textContent,
  statusClass: document.getElementById('audio-status')?.className,
  master: document.getElementById('audio-master-value')?.textContent,
  apps: [...document.querySelectorAll('#audio-app-list .audio-row')].map((r) => r.textContent?.trim()),
  outputs: [...document.querySelectorAll('#audio-output-list .audio-device')].map((r) => r.textContent?.trim()),
  inputs: [...document.querySelectorAll('#audio-input-list .audio-device')].map((r) => r.textContent?.trim()),
  visible: !document.getElementById('tab-audio')?.hidden,
}));
console.log('CLICK', JSON.stringify(clickReport));
console.log(JSON.stringify(info, null, 2));
const box = await page.locator('#tab-audio').boundingBox();
console.log('BOX', box);
await page.screenshot({ path: 'C:/temp/audio-dev.png', fullPage: true });
await browser.close();
