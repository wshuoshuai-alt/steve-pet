/** 设置页搜索：输入关键词后只剩命中行，分组与空态正确 */
import { chromium } from 'playwright';

const PORT = Number(process.argv[2] ?? 9333);
const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
const pages = browser.contexts().flatMap((context) => context.pages());
const pet = pages.find((page) => page.url().includes('/pet_window/'));
const dashboard = pages.find((page) => page.url().includes('/dashboard_window/'));
if (!pet || !dashboard) throw new Error('missing pages');
await pet.evaluate(() => window.petAPI.window.showDashboard());
await dashboard.waitForTimeout(800);
await dashboard.evaluate(() => {
  const buttons = [...document.querySelectorAll('.mc-tab')];
  buttons[4]?.click();
});
 await dashboard.waitForTimeout(400);

const probe = await dashboard.evaluate(async () => {
  const input = document.getElementById('settings-search');
  if (!(input instanceof HTMLInputElement)) return { error: 'no search input' };
  const rows = () => [...document.querySelectorAll('[data-setting-item]')];
  const groups = () => [...document.querySelectorAll('[data-settings-group]')];
  const visibleRows = () => rows().filter((row) => !row.hidden && row.offsetParent !== null).length;
  const visibleGroups = () => groups().filter((group) => !group.hidden).length;
  const before = { rows: visibleRows(), groups: visibleGroups() };
  input.value = '悬浮球';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await new Promise((resolve) => setTimeout(resolve, 60));
  const after = { rows: visibleRows(), groups: visibleGroups() };
  const labels = rows().filter((row) => !row.hidden).map((row) => row.querySelector('.mc-row-label')?.textContent?.trim());
  input.value = 'zzzz';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await new Promise((resolve) => setTimeout(resolve, 60));
  const emptyVisible = Boolean(document.querySelector('.settings-empty:not([hidden])'));
  input.value = '';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await new Promise((resolve) => setTimeout(resolve, 60));
  const restored = { rows: visibleRows(), groups: visibleGroups() };
  return { before, after, labels, emptyVisible, restored };
});
console.log(JSON.stringify(probe, null, 1));
await browser.close();
