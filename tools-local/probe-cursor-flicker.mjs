/**
 * 探针：复现“小屋 UI 上移动鼠标时指针闪烁”。
 * 1) 通过 CDP 打开小屋 → 切到小屋页
 * 2) 采样 dashboard 窗口在屏幕上的位置与 DPR
 * 3) 统计 hover 抖动（mouseover/mouseout 风暴）与固定点 cursor 变化
 */
import { chromium } from 'playwright';

const PORT = Number(process.argv[2] ?? 9333);
const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
const pages = browser.contexts().flatMap((context) => context.pages());
const pet = pages.find((page) => page.url().includes('/pet_window/'));
const dashboard = pages.find((page) => page.url().includes('/dashboard_window/'));
if (!pet || !dashboard) throw new Error(`missing pages: ${pages.map((p) => p.url()).join(', ')}`);

await pet.evaluate(() => window.petAPI.window.showDashboard());
await dashboard.waitForTimeout(900);
const tabInfo = await dashboard.evaluate(() => {
  const body = document.body;
  return { tab: body.dataset.tab, cls: body.className, dpr: devicePixelRatio, w: innerWidth, h: innerHeight };
});
console.log('dashboard state', tabInfo);

await dashboard.evaluate(() => {
  const tabs = [...document.querySelectorAll('[data-tab-target], .mc-tab')];
  const target = tabs.find((tab) => (tab.getAttribute('data-tab-target') ?? tab.textContent ?? '').includes('小屋')
    || (tab.getAttribute('data-tab-target') ?? '') === 'companion');
  if (target instanceof HTMLElement) target.click();
  else throw new Error('companion tab not found: ' + tabs.map((t) => t.textContent).join('|'));
});
await dashboard.waitForTimeout(700);

const geometry = await dashboard.evaluate(() => {
  const scene = document.querySelector('.tab-scene');
  const rect = scene ? scene.getBoundingClientRect() : null;
  return {
    screenX: window.screenX,
    screenY: window.screenY,
    innerWidth,
    innerHeight,
    scene: rect ? { x: rect.x, y: rect.y, w: rect.width, h: rect.height } : null,
  };
});
console.log('geometry', geometry);

// hover 风暴计数
await dashboard.evaluate(() => {
  const state = { over: 0, out: 0, samples: [] };
  window.__probe = state;
  document.addEventListener('mouseover', () => { state.over += 1; }, true);
  document.addEventListener('mouseout', () => { state.out += 1; }, true);
});

// 固定点的 cursor 采样（模拟指针不动但元素在动）
const fixed = { x: geometry.scene ? geometry.scene.x + geometry.scene.w / 2 : 300, y: geometry.scene ? geometry.scene.y + geometry.scene.h * 0.55 : 300 };
const cursorSeries = await dashboard.evaluate(async (point) => {
  const series = [];
  for (let index = 0; index < 30; index += 1) {
    const element = document.elementFromPoint(point.x, point.y);
    series.push(element ? `${element.tagName}.${element.className}` : 'null');
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  return series;
}, fixed);
console.log('fixed point element series', [...new Set(cursorSeries)]);

const counts = await dashboard.evaluate(() => window.__probe);
console.log('hover counts (no pointer movement)', { over: counts.over, out: counts.out });
await dashboard.close();
await browser.close();
console.log(JSON.stringify({ geometry, tabInfo }));
