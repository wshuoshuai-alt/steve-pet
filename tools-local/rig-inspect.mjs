// 互动读数：打开 pet 页面，逐个动作 dump 宠物根节点、锚点、双手落点，用来定位接触偏差。
import { chromium } from '@playwright/test';

const url = process.env.PET_PAGE_URL || 'http://localhost:3000/pet_window/index.html';
const browser = await chromium.launch({ channel: 'msedge', args: ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 264, height: 264 }, deviceScaleFactor: 1 });
page.on('console', (m) => { if (m.type() === 'error') console.log('[page]', m.text()); });
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => Boolean(window.__petDebug?.inspect), undefined, { timeout: 20000 });
await page.waitForTimeout(800);

for (const [species, mode, elapsed] of [
  ['wolf', 'pet', 700], ['wolf', 'feed', 640], ['wolf', 'carry', 1500],
  ['cat', 'pet', 700], ['cat', 'feed', 640], ['cat', 'carry', 1500],
]) {
  await page.evaluate(({ species, mode, elapsed }) => {
    window.__petDebug.stopInteract();
    window.__petDebug.interact(species, mode, elapsed, 1, false);
  }, { species, mode, elapsed });
  await page.waitForTimeout(140);
  const info = await page.evaluate(() => window.__petDebug.inspect());
  console.log(`${species} ${mode}`, JSON.stringify(info));
}
await browser.close();
