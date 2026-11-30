import { chromium } from 'playwright';
import { spawn } from 'node:child_process';

const b = await chromium.connectOverCDP('http://127.0.0.1:9334');
const pages = (await Promise.all(b.contexts().map((c) => c.pages()))).flat();
const dash = pages.find((x) => x.url().includes('/dashboard_window/'));
const reminder = pages.find((x) => x.url().includes('/reminder_window/'));

const setMode = async (mode) => dash.evaluate(async (m) => {
  const s = await window.petAPI.settings.get();
  return window.petAPI.settings.update({ officeMode: { ...s.officeMode, detectMode: m } });
}, mode);

await setMode('anyFullscreen');
await new Promise((r) => setTimeout(r, 600));

const child = spawn('node_modules/electron/dist/electron.exe', ['tools-local/fullscreen-electron.cjs', '--user-data-dir=C:\\temp\\fs-test-profile'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 5000));
spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'tools-local/click-center.ps1'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 3500));
console.log('auto state while fullscreen:', JSON.stringify(await dash.evaluate(() => window.petAPI.office.state())));

const reminderId = await dash.evaluate(async () => {
  const now = new Date();
  const due = new Date(now.getTime() + 7000);
  const r = await window.petAPI.reminders.save({
    text: '办公模式提醒测试', dueAt: due.toISOString(), createdAt: now.toISOString(),
  });
  return r.id;
});
await new Promise((r) => setTimeout(r, 9000));
const cardInfo = await reminder.evaluate(() => {
  const visible = document.body.innerText.includes('办公模式提醒测试') || Boolean(document.querySelector('.card-stack'));
  return { visible, text: document.body.innerText.slice(0, 120), shown: window.innerWidth + 'x' + window.innerHeight };
});
console.log('reminder card:', JSON.stringify(cardInfo));

child.kill();
await new Promise((r) => setTimeout(r, 4000));
console.log('auto state after close:', JSON.stringify(await dash.evaluate(() => window.petAPI.office.state())));
await dash.evaluate(async (id) => { await window.petAPI.reminders.remove(id); }, reminderId);
await setMode('whitelist');
await b.close();




