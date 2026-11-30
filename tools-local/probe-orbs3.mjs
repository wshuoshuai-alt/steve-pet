/** 采样：球从 origin 飞出的过程（transform 位移随时间收敛到 0） */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';

const PORT = Number(process.argv[2] ?? 9333);
const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
const pages = browser.contexts().flatMap((context) => context.pages());
const pet = pages.find((page) => page.url().includes('/pet_window/'));
const orbs = pages.find((page) => page.url().includes('/orbs_window/'));
if (!pet || !orbs) throw new Error('missing pages');

const record = `await orbs.evaluate`;
const petGeo = await pet.evaluate(() => ({ x: window.screenX, y: window.screenY, w: innerWidth, h: innerHeight, dpr: devicePixelRatio }));
const centerX = Math.round((petGeo.x + petGeo.w / 2) * petGeo.dpr);
const centerY = Math.round((petGeo.y + petGeo.h / 2) * petGeo.dpr);
const setCursor = (x, y) => `Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public class M{[DllImport("user32.dll")]public static extern bool SetCursorPos(int x,int y);}';[void][M]::SetCursorPos(${x}, ${y});`;
for (const command of [setCursor(centerX, centerY + 500), setCursor(centerX, centerY)]) {
  await new Promise((resolve) => { const child = spawn('pwsh', ['-NoProfile', '-Command', command], { stdio: 'ignore' }); child.on('exit', resolve); });
  await new Promise((resolve) => setTimeout(resolve, 150));
}

const samples = await orbs.evaluate(async () => {
  const ball = document.querySelector('.orb[data-action="safe-boost"]');
  if (!(ball instanceof HTMLElement)) return ['no ball'];
  const rows = [];
  const start = performance.now();
  while (performance.now() - start < 900) {
    const style = getComputedStyle(ball);
    rows.push(`${Math.round(performance.now() - start)}|${ball.classList.contains('shown') ? 'shown' : 'anim'}|${style.opacity}|${style.transform}`);
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }
  return rows;
});
console.log(samples.slice(0, 6).join('\n'));
console.log('...');
console.log(samples.slice(-6).join('\n'));
await browser.close();
