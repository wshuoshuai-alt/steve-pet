import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const pages = (await Promise.all(b.contexts().map((c) => c.pages()))).flat();
const pet = pages.find((x) => x.url().includes('pet_window'));
const dash = pages.find((x) => x.url().includes('dashboard_window'));
const green = 'data:image/png;base64,' + readFileSync('C:\\temp\\skin-green.png').toString('base64');
const orange = 'data:image/png;base64,' + readFileSync('C:\\temp\\skin-test.png').toString('base64');

await dash.evaluate(
  async (payload) => {
    const s = await window.petAPI.settings.update({ skins: payload.skins, activeSkin: 'green' });
    return s.activeSkin;
  },
  { skins: [{ id: 'green', name: '绿色测试', data: green }, { id: 't1', name: '橙衫测试', data: orange }] },
);
await new Promise((r) => setTimeout(r, 1500));
await pet.screenshot({ path: 'C:\\temp\\g3-pet-green.png' });
await dash.evaluate(async () => { await window.petAPI.settings.update({ activeSkin: 't1' }); });
await new Promise((r) => setTimeout(r, 1200));
await pet.screenshot({ path: 'C:\\temp\\g3-pet-orange.png' });
await b.close();
console.log('done');
