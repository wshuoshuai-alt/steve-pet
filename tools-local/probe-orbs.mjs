/** 悬停史蒂夫，采样悬浮球入场动画（是否从头部 origin 飞出、结束是否稳定在 shown） */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';

const PORT = Number(process.argv[2] ?? 9333);
const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
const pages = browser.contexts().flatMap((context) => context.pages());
const pet = pages.find((page) => page.url().includes('/pet_window/'));
const orbs = pages.find((page) => page.url().includes('/orbs_window/'));
const dashboard = pages.find((page) => page.url().includes('/dashboard_window/'));
if (!pet || !orbs) throw new Error('missing pages');
if (dashboard) {
  await dashboard.evaluate(() => window.petAPI.window.hideDashboard?.()).catch(() => undefined);
  await new Promise((resolve) => setTimeout(resolve, 600));
}
const petGeo = await pet.evaluate(() => ({ x: window.screenX, y: window.screenY, w: innerWidth, h: innerHeight, dpr: devicePixelRatio }));
console.log('pet', petGeo);
const centerX = Math.round((petGeo.x + petGeo.w / 2) * petGeo.dpr);
const centerY = Math.round((petGeo.y + petGeo.h / 2) * petGeo.dpr);
const move = `Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public class M{[DllImport("user32.dll")]public static extern bool SetCursorPos(int x,int y);}';[void][M]::SetCursorPos(${centerX - 60}, ${centerY});`;
await new Promise((resolve) => { const child = spawn('pwsh', ['-NoProfile', '-Command', move], { stdio: 'ignore' }); child.on('exit', resolve); });
await new Promise((resolve) => setTimeout(resolve, 60));
await new Promise((resolve) => { const child = spawn('pwsh', ['-NoProfile', '-Command', move.replace(`${centerX - 60}`, `${centerX}`)], { stdio: 'ignore' }); child.on('exit', resolve); });

const frames = [];
for (let index = 0; index < 16; index += 1) {
  const snapshot = await orbs.evaluate(() => {
    const balls = [...document.querySelectorAll('.orb')];
    return balls.map((ball) => {
      const style = getComputedStyle(ball);
      return `${ball.dataset.action}:${style.opacity}:${ball.classList.contains('shown') ? 'S' : '-'}`;
    }).join(' | ');
  });
  frames.push(`${String(index * 50).padStart(3)}ms ${snapshot}`);
  await new Promise((resolve) => setTimeout(resolve, 50));
}
console.log(frames.join('\n'));
const geo = await orbs.evaluate(() => [...document.querySelectorAll('.orb')].map((ball) => `${ball.dataset.action}@${ball.style.left},${ball.style.top}`).join(' '));
console.log('orb positions', geo);
await browser.close();
