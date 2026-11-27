// 用 Playwright 直接打开开发服务器的桌宠页面，连续截几帧确认 3D 史蒂夫渲染正常。
import { chromium } from '@playwright/test';
import path from 'node:path';

const url = process.env.PET_PAGE_URL || 'http://localhost:3000/pet_window/index.html';
const outDir = path.resolve('..', 'shots');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 264, height: 264 }, deviceScaleFactor: 2 });
page.on('console', (message) => console.log(`[page] ${message.type()}: ${message.text()}`));
await page.goto(url, { waitUntil: 'load' });
await page.waitForTimeout(2500);

for (let index = 0; index < 4; index += 1) {
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(outDir, `pet3d-${index + 1}.png`), omitBackground: true });
}
const info = await page.evaluate(() => {
  const canvas = document.getElementById('pet-canvas');
  return { width: canvas?.width, height: canvas?.height, state: document.getElementById('pet-container')?.dataset.state };
});
console.log(JSON.stringify(info));
await browser.close();
