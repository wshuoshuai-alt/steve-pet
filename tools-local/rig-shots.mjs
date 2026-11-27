// 互动姿态截图：用 Playwright 打开开发服务器的 pet 页面，按进度定格每种互动，逐张核对接触点/穿模/出画。
// 用法：node tools-local/rig-shots.mjs [wolf|cat|all]
import { chromium } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';

const url = process.env.PET_PAGE_URL || 'http://localhost:3000/pet_window/index.html';
const outDir = process.env.PET_SHOTS_DIR || 'C:/temp/rig';
const only = process.argv[2] || 'all';
await fs.mkdir(outDir, { recursive: true });

const browser = await chromium.launch({
  channel: process.env.PET_BROWSER_CHANNEL || 'msedge',
  args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 264, height: 264 }, deviceScaleFactor: 3 });
page.on('console', (message) => {
  if (message.type() === 'error') console.log(`[page] ${message.text()}`);
});
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => Boolean(window.__petDebug?.interact), undefined, { timeout: 20000 });
await page.waitForTimeout(900);

const combos = [];
for (const species of (only === 'all' ? ['wolf', 'cat'] : [only])) {
  for (const [mode, times] of [
    ['pet', [200, 700, 1150]],
    ['feed', [200, 640, 1180]],
    ['carry', [200, 900, 1500, 2200]],
  ]) {
    for (const elapsed of times) combos.push({ species, mode, elapsed });
  }
}

for (const combo of combos) {
  await page.evaluate(({ species, mode, elapsed }) => {
    window.__petDebug.stopInteract();
    window.__petDebug.interact(species, mode, elapsed, 1, false);
  }, combo);
  await page.waitForTimeout(120);
  const file = path.join(outDir, `${combo.species}-${combo.mode}-${combo.elapsed}.png`);
  await page.screenshot({ path: file, omitBackground: true });
}

await page.evaluate(() => window.__petDebug.stopInteract());
await browser.close();
console.log(`shots → ${outDir} (${combos.length})`);
