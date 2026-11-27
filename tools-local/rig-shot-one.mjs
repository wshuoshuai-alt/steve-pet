// 单张互动截图 + 数值：node tools-local/rig-shot-one.mjs <species> <mode> <elapsedMs> <out> [hidePet] [sit]
import { chromium } from '@playwright/test';

const [species = 'wolf', mode = 'pet', elapsed = '700', out = 'C:/temp/rig/one.png', hidePet, sit] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'msedge', args: ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 264, height: 264 }, deviceScaleFactor: 3 });
await page.goto('http://localhost:3000/pet_window/index.html', { waitUntil: 'load' });
await page.waitForFunction(() => Boolean(window.__petDebug?.interact), undefined, { timeout: 20000 });
await page.evaluate(({ species, mode, elapsed, sit }) => {
  window.__petDebug.interact(species, mode, Number(elapsed), 1, Boolean(sit));
}, { species, mode, elapsed, sit });
if (hidePet) await page.evaluate(() => window.__petDebug.showPet(false));
await page.waitForTimeout(150);
await page.screenshot({ path: out, omitBackground: true });
const info = await page.evaluate(() => window.__petDebug.inspect());
const round = (v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v);
const fmt = (obj) => JSON.stringify(obj, (k, v) => round(v));
console.log(out);
console.log(fmt(info));
await browser.close();
