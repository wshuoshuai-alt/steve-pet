import { chromium } from 'playwright';

const b = await chromium.connectOverCDP('http://127.0.0.1:9334');
const pages = (await Promise.all(b.contexts().map((c) => c.pages()))).flat();
const dash = pages.find((x) => x.url().includes('/dashboard_window/'));
const reminder = pages.find((x) => x.url().includes('/reminder_window/'));

await dash.evaluate(async () => { await window.petAPI.settings.update({ officeMode: { ...(await window.petAPI.settings.get()).officeMode, enabled: true } }); });
const toggle = await dash.evaluate(async () => window.petAPI.office.toggle(true));
console.log('toggle:', JSON.stringify(toggle));

const id = await dash.evaluate(async () => {
  const now = new Date();
  const due = new Date(now.getTime() + 5000);
  const r = await window.petAPI.reminders.save({ text: '办公提醒诊断', dueAt: due.toISOString(), createdAt: now.toISOString() });
  return r.id;
});
await new Promise((r) => setTimeout(r, 8000));
const dom = await reminder.evaluate(() => ({ text: document.body.innerText.slice(0, 100), stack: Boolean(document.querySelector('.card-stack:not(.hidden)')), vis: document.visibilityState }));
console.log('reminder dom:', JSON.stringify(dom));
const cards = await dash.evaluate(async () => (window.petAPI.reminders?.listCards ? await window.petAPI.reminders.listCards() : 'no-api')).catch((e) => String(e));
console.log('cards:', JSON.stringify(cards).slice(0, 300));
await dash.evaluate(async (rid) => { await window.petAPI.reminders.remove(rid); }, id);
console.log('toggle off:', JSON.stringify(await dash.evaluate(async () => window.petAPI.office.toggle(false))));
await b.close();

