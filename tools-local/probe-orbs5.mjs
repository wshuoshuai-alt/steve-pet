/** 用 getBoundingClientRect 验证：球的起点在史蒂夫头部附近，终点在自己的槽位 */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';

const PORT = Number(process.argv[2] ?? 9333);
const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
const pages = browser.contexts().flatMap((context) => context.pages());
const pet = pages.find((page) => page.url().includes('/pet_window/'));
const orbs = pages.find((page) => page.url().includes('/orbs_window/'));
if (!pet || !orbs) throw new Error('missing pages');
const petGeo = await pet.evaluate(() => ({ x: window.screenX, y: window.screenY, w: innerWidth, h: innerHeight, dpr: devicePixelRatio }));

await orbs.evaluate(() => {
  window.__rects = [];
  const start = performance.now();
  const tick = () => {
    const ball = document.querySelector('.orb[data-action="safe-boost"]');
    if (ball instanceof HTMLElement) {
      const style = getComputedStyle(ball);
      const rect = ball.getBoundingClientRect();
      const opacity = Number(style.opacity);
      if (opacity > 0.02) {
        window.__rects.push({
          t: Math.round(performance.now() - start),
          cx: Math.round(rect.left + rect.width / 2),
          cy: Math.round(rect.top + rect.height / 2),
          w: Math.round(rect.width),
          shown: ball.classList.contains('shown'),
        });
      }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});

const centerX = Math.round((petGeo.x + petGeo.w / 2) * petGeo.dpr);
const centerY = Math.round((petGeo.y + petGeo.h / 2) * petGeo.dpr);
const setCursor = (x, y) => `Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public class M{[DllImport("user32.dll")]public static extern bool SetCursorPos(int x,int y);}';[void][M]::SetCursorPos(${x}, ${y});`;
await new Promise((resolve) => { const child = spawn('pwsh', ['-NoProfile', '-Command', setCursor(centerX, centerY + 500)], { stdio: 'ignore' }); child.on('exit', resolve); });
await new Promise((resolve) => setTimeout(resolve, 300));
await orbs.evaluate(() => { window.__rects.length = 0; });
await new Promise((resolve) => { const child = spawn('pwsh', ['-NoProfile', '-Command', setCursor(centerX, centerY)], { stdio: 'ignore' }); child.on('exit', resolve); });
await new Promise((resolve) => setTimeout(resolve, 900));
const rects = await orbs.evaluate(() => window.__rects.slice(0, 22));
console.log('pet center (physical)', centerX, centerY);
console.log(rects.map((row) => `${row.t}ms ${row.shown ? 'S' : 'a'} c=(${row.cx},${row.cy}) d=${row.w}`).join('\n'));
await browser.close();
