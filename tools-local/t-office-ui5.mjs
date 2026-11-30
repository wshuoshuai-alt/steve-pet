import { chromium } from 'playwright';

const b = await chromium.connectOverCDP('http://127.0.0.1:9334');
const pagesOf = async () => (await Promise.all(b.contexts().map((c) => c.pages()))).flat();
const pet = (await pagesOf()).find((x) => x.url().includes('/pet_window/'));
await pet.evaluate(() => window.petAPI.window.showDashboard());
await new Promise((r) => setTimeout(r, 1500));
const dash = (await pagesOf()).find((x) => x.url().includes('/dashboard_window/'));
await dash.evaluate(() => {
  document.querySelector('.mc-tab[data-tab="settings"]')?.click();
});
await new Promise((r) => setTimeout(r, 500));
await dash.evaluate(() => {
  const section = document.querySelector('section[data-settings-group="office"]');
  section?.scrollIntoView({ block: 'start' });
});
await new Promise((r) => setTimeout(r, 800));
console.log('office section:', JSON.stringify(await dash.evaluate(() => {
  const section = document.querySelector('section[data-settings-group="office"]');
  const rect = section?.getBoundingClientRect();
  return { found: Boolean(section), rect: rect && { x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.width), h: Math.round(rect.height) }, hotkey: document.querySelector('#office-hotkey')?.value ?? null };
})));
await dash.screenshot({ path: 'C:\\temp\\office-settings.png', animations: 'disabled', timeout: 15000 });
await b.close();

