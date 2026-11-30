import { chromium } from 'playwright';

const browser = await chromium.connectOverCDP('http://127.0.0.1:9334');
const pages = browser.contexts().flatMap((c) => c.pages());
console.log('PAGES', pages.map((p) => p.url()).join('\n'));
const pet = pages.find((p) => p.url().includes('/pet_window/'));
const dash = pages.find((p) => p.url().includes('/dashboard_window/'));
if (!pet || !dash) { console.log('missing page'); process.exit(1); }
await pet.evaluate(() => window.petAPI?.window.showDashboard());
await new Promise((r) => setTimeout(r, 700));
await dash.evaluate(() => document.querySelector('.mc-tab[data-tab="audio"]')?.click());
await dash.waitForTimeout(3500);
const state = await dash.evaluate(() => ({
  tab: document.body.dataset.tab,
  status: document.getElementById('audio-status')?.textContent,
  master: document.getElementById('audio-master-value')?.textContent,
  apps: [...document.querySelectorAll('#audio-app-list .audio-row')].map((r) => r.textContent?.trim()),
  outputs: [...document.querySelectorAll('#audio-output-list .audio-device-name')].map((r) => r.textContent?.trim()),
  inputs: [...document.querySelectorAll('#audio-input-list .audio-device-name')].map((r) => r.textContent?.trim()),
}));
console.log('STATE', JSON.stringify(state, null, 2));
const masterBefore = await dash.evaluate(() => window.petAPI.audio.state().then((s) => s.master.volume));
await dash.evaluate(() => window.petAPI.audio.setMaster(50, false));
await new Promise((r) => setTimeout(r, 1000));
const master50 = await dash.evaluate(() => window.petAPI.audio.state().then((s) => s.master.volume));
await dash.evaluate((v) => window.petAPI.audio.setMaster(v, false), masterBefore);
await new Promise((r) => setTimeout(r, 1000));
const masterRestored = await dash.evaluate(() => window.petAPI.audio.state().then((s) => s.master.volume));
console.log('MASTER TEST', JSON.stringify({ masterBefore, master50, masterRestored }));
await dash.evaluate(() => document.getElementById('tab-audio')?.scrollTo(0, 0));
await dash.screenshot({ path: 'C:/temp/audio-packaged.png' });
await dash.evaluate(() => document.getElementById('tab-audio')?.scrollTo(0, 9999));
await dash.waitForTimeout(200);
await dash.screenshot({ path: 'C:/temp/audio-packaged-bottom.png' });
await browser.close();

