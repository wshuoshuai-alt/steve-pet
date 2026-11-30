import { chromium } from 'playwright';

const b = await chromium.connectOverCDP('http://127.0.0.1:9334');
const pages = (await Promise.all(b.contexts().map((c) => c.pages()))).flat();
const dash = pages.find((x) => x.url().includes('/dashboard_window/'));
const reminder = pages.find((x) => x.url().includes('/reminder_window/'));

const setInterrupt = async (on) => dash.evaluate(async (v) => {
  const s = await window.petAPI.settings.get();
  return window.petAPI.settings.update({ officeMode: { ...s.officeMode, reminderInterrupt: v } });
}, on);

const dom = () => reminder.evaluate(() => ({
  hasCard: document.body.innerText.includes('不打扰测试'),
  vis: document.visibilityState,
}));

await setInterrupt(false);
await dash.evaluate(() => window.petAPI.office.toggle(true));
await new Promise((r) => setTimeout(r, 1200));
const id = await dash.evaluate(async () => {
  const now = new Date();
  const due = new Date(now.getTime() + 4000);
  const r = await window.petAPI.reminders.save({ text: '不打扰测试', dueAt: due.toISOString(), createdAt: now.toISOString() });
  return r.id;
});
await new Promise((r) => setTimeout(r, 7000));
console.log('office silent:', JSON.stringify(await dom()));
await dash.evaluate(() => window.petAPI.office.toggle(false));
await new Promise((r) => setTimeout(r, 10000));
console.log('after exit:', JSON.stringify(await dom()));
await dash.evaluate(async (rid) => { await window.petAPI.reminders.remove(rid); }, id);
await setInterrupt(true);
await b.close();



