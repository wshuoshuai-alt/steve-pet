/** 精确采样：监听 .shown class 变化 + WAAPI 动画存在性 */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';

const PORT = Number(process.argv[2] ?? 9333);
const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
const pages = browser.contexts().flatMap((context) => context.pages());
const pet = pages.find((page) => page.url().includes('/pet_window/'));
const orbs = pages.find((page) => page.url().includes('/orbs_window/'));
const dashboard = pages.find((page) => page.url().includes('/dashboard_window/'));
if (!pet || !orbs) throw new Error('missing pages');
if (dashboard) await dashboard.evaluate(() => window.petAPI.window.hideDashboard?.()).catch(() => undefined);
await new Promise((resolve) => setTimeout(resolve, 700));

await orbs.evaluate(() => {
  window.__log = [];
  window.__reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      const target = record.target;
      if (!(target instanceof HTMLElement)) continue;
      if (record.attributeName !== 'class') continue;
      const action = target.dataset.action;
      window.__log.push(`${Math.round(performance.now())} ${action} ${target.className}`);
    }
  });
  for (const ball of document.querySelectorAll('.orb')) observer.observe(ball, { attributes: true, attributeFilter: ['class'] });
  window.__observer = observer;
});

const petGeo = await pet.evaluate(() => ({ x: window.screenX, y: window.screenY, w: innerWidth, h: innerHeight, dpr: devicePixelRatio }));
const centerX = Math.round((petGeo.x + petGeo.w / 2) * petGeo.dpr);
const centerY = Math.round((petGeo.y + petGeo.h / 2) * petGeo.dpr);
const far = `Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public class M{[DllImport("user32.dll")]public static extern bool SetCursorPos(int x,int y);}';[void][M]::SetCursorPos(${centerX}, ${centerY + 400});`;
const near = far.replace(`${centerY + 400}`, `${centerY}`);
for (const command of [far, near]) {
  await new Promise((resolve) => { const child = spawn('pwsh', ['-NoProfile', '-Command', command], { stdio: 'ignore' }); child.on('exit', resolve); });
  await new Promise((resolve) => setTimeout(resolve, 260));
}
const result = await orbs.evaluate(() => ({
  reduced: window.__reduced,
  log: window.__log,
  animations: document.querySelectorAll('.orb').length,
  anims: [...document.querySelectorAll('.orb')].map((ball) => ball.getAnimations().length),
}));
console.log(JSON.stringify(result, null, 1));
await browser.close();
