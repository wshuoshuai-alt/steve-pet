// 临时排障脚本：截取悬停面板在三种状态下的样子。
import { chromium } from 'playwright-core';

const URL = 'file:///C:/temp/hud/index.html';
const cases = [
  { name: 'wolf-tame', args: ['wolf', true, false, 13, 7] },
  { name: 'cat-wild', args: ['cat', false, false, 10, 20] },
  { name: 'cat-sit-low', args: ['cat', true, true, 4, 0] },
];

const browser = await chromium.launch({ channel: 'msedge' });
const page = await browser.newPage({ viewport: { width: 400, height: 420 }, deviceScaleFactor: 2 });
await page.goto(URL);
await page.waitForTimeout(600);
for (const item of cases) {
  await page.evaluate((args) => window.__hudDemo?.(...args), item.args);
  await page.waitForTimeout(260);
  await page.screenshot({ path: `C:/temp/hud/hud-${item.name}.png` });
  console.log(`C:/temp/hud/hud-${item.name}.png`);
}
await browser.close();
