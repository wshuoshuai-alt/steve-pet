import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const pages = b.contexts().flatMap((c) => c.pages());
const pet = pages.find((p) => /pet_window/.test(p.url()));
const dash = pages.find((p) => /dashboard_window/.test(p.url()));
await pet.evaluate(() => window.petAPI.window.showDashboard());
await new Promise((r) => setTimeout(r, 700));
const tabs = await dash.evaluate(() => [...document.querySelectorAll('.mc-tab')].map((b) => b.textContent?.trim()));
const hasTab = await dash.evaluate(() => !!document.querySelector('.mc-tab[data-tab="audio"]'));
const hasGroup = await dash.evaluate(() => !!document.querySelector('.audio-settings-group'));
await dash.evaluate(() => document.querySelector('.mc-tab[data-tab="settings"]')?.click());
await dash.waitForTimeout(3000);
const info = await dash.evaluate(() => ({
  tab: document.body.dataset.tab,
  group: !!document.querySelector('.audio-settings-group'),
  status: document.getElementById('audio-status')?.textContent,
  master: document.getElementById('audio-master-value')?.textContent,
  groupVisible: !!document.querySelector('.audio-settings-group')?.checkVisibility(),
}));
console.log(JSON.stringify({ tabs, hasTab, hasGroup, info }, null, 2));
// 模拟菜单入口：直接发送 settings#audio 事件不可行，改用滚动到分组并截图
await dash.evaluate(() => document.querySelector('.audio-settings-group')?.scrollIntoView({ block: 'start' }));
await dash.screenshot({ path: 'C:/temp/audio-in-settings.png' });
await b.close();
