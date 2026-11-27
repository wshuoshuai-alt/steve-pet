// 临时排障：无头打开尺寸调节器，核对读数与交互是否正常。
import { chromium } from '@playwright/test';

const target = 'file:///C:/Users/wangshuoshuai/Doubao/chats/2026-11-17/new-chat/宠物尺寸调节器.html';
const browser = await chromium.launch({ channel: 'msedge', args: ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1180, height: 1000 }, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.log('[page]', m.text()); });

await page.goto(target, { waitUntil: 'load' });
await page.waitForTimeout(900);

const readouts = async () => page.evaluate(() => ({
  cards: [...document.querySelectorAll('.card')].map((card) => ({
    title: card.querySelector('h2')?.textContent,
    readout: card.querySelector('.readout')?.textContent,
    scale: card.querySelector('.card-control b')?.textContent,
  })),
  summary: document.getElementById('summary')?.textContent,
  params: document.getElementById('params')?.textContent,
}));

console.log('初始', JSON.stringify(await readouts(), null, 1));
await page.screenshot({ path: 'C:/temp/tuner/initial.png' });

// 第一张卡片的滑杆拉到 0.72
await page.evaluate(() => {
  const slider = document.querySelectorAll('.card .card-control input[type=range]')[0];
  slider.value = '0.72';
  slider.dispatchEvent(new Event('input', { bubbles: true }));
});
await page.waitForTimeout(300);
console.log('狼站 0.72', JSON.stringify((await readouts()).cards[0]));

// 第二张卡片的「按原版」
await page.evaluate(() => {
  const buttons = [...document.querySelectorAll('.card button')];
  buttons[1].click();
});
await page.waitForTimeout(300);
console.log('狼坐按原版', JSON.stringify((await readouts()).cards[1]));

await page.click('#vanillaAll');
await page.waitForTimeout(300);
console.log('全部按原版', JSON.stringify(await readouts(), null, 1));
await page.screenshot({ path: 'C:/temp/tuner/vanilla.png' });

await page.click('#reset');
await page.waitForTimeout(300);
console.log('全部重置', JSON.stringify((await readouts()).params));

await browser.close();
