/** 连续 rAF 录制：hover 前就挂好记录器，抓入场动画的头几帧 */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';

const PORT = Number(process.argv[2] ?? 9333);
const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
const pages = browser.contexts().flatMap((context) => context.pages());
const pet = pages.find((page) => page.url().includes('/pet_window/'));
const orbs = pages.find((page) => page.url().includes('/orbs_window/'));
if (!pet || !orbs) throw new Error('missing pages');

await orbs.evaluate(() => {
  window.__frames = [];
  const start = performance.now();
  const ball = document.querySelector('.orb[data-action="safe-boost"]');
  const tick = () => {
    if (ball instanceof HTMLElement) {
      const style = getComputedStyle(ball);
      const shown = ball.classList.contains('shown');
      const animating = ball.getAnimations().length > 0;
      if (animating && window.__frames.length < 45) {
        const animation = ball.getAnimations()[0];
        window.__frames.push(`${Math.round(performance.now() - start)}|${animation?.playState}|${animation?.currentTime}|${style.opacity}|${style.transform}|${document.visibilityState}`);
      } else if (shown && animating === false && window.__frames.length >= 1 && window.__frames[window.__frames.length - 1].includes('|')) {
        window.__frames.push(`${Math.round(performance.now() - start)}|shown|${style.opacity}|${style.transform}`);      }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});

const petGeo = await pet.evaluate(() => ({ x: window.screenX, y: window.screenY, w: innerWidth, h: innerHeight, dpr: devicePixelRatio }));
const centerX = Math.round((petGeo.x + petGeo.w / 2) * petGeo.dpr);
const centerY = Math.round((petGeo.y + petGeo.h / 2) * petGeo.dpr);
const setCursor = (x, y) => `Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public class M{[DllImport("user32.dll")]public static extern bool SetCursorPos(int x,int y);}';[void][M]::SetCursorPos(${x}, ${y});`;
for (const command of [setCursor(centerX, centerY + 500), setCursor(centerX, centerY)]) {
  await new Promise((resolve) => { const child = spawn('pwsh', ['-NoProfile', '-Command', command], { stdio: 'ignore' }); child.on('exit', resolve); });
  await new Promise((resolve) => setTimeout(resolve, 120));
}
await new Promise((resolve) => setTimeout(resolve, 900));
const frames = await orbs.evaluate(() => window.__frames);
console.log(frames.join('\n') || 'no frames captured');
await browser.close();
