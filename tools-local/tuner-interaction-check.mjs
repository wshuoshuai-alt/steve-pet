import { chromium } from '@playwright/test';
const target = 'file:///C:/Users/wangshuoshuai/Doubao/chats/2026-11-17/new-chat/宠物尺寸调节器.html';
const browser = await chromium.launch({ channel: 'msedge', args: ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1180, height: 1000 } });
await page.goto(target, { waitUntil: 'load' });
await page.waitForTimeout(900);
await page.click('#interactionAll');
await page.waitForTimeout(400);
console.log('对齐互动', JSON.stringify(await page.evaluate(() => ({
  params: document.getElementById('params').textContent,
  cards: [...document.querySelectorAll('.card')].map((c) => (c.querySelector('.readout').textContent)),
}))));
await page.screenshot({ path: 'C:/temp/tuner/interaction.png', fullPage: true });
await browser.close();
