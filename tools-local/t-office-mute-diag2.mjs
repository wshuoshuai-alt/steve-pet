import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9334');
const pages = (await Promise.all(b.contexts().map((c) => c.pages()))).flat();
const dash = pages.find((x) => x.url().includes('/dashboard_window/'));
const reminder = pages.find((x) => x.url().includes('/reminder_window/'));
const setInterrupt = async (on) => dash.evaluate(async (v) => {
  const s = await window.petAPI.settings.get();
  return window.petAPI.settings.update({ officeMode: { ...s.officeMode, reminderInterrupt: v } });
}, on);
await setInterrupt(false);
await dash.evaluate(() => window.petAPI.office.toggle(true));
await new Promise((r) => setTimeout(r, 1500));
console.log('state enter:', JSON.stringify(await dash.evaluate(() => window.petAPI.office.state())));
const id = await dash.evaluate(async () => {
  const now = new Date();
  const due = new Date(now.getTime() + 4000);
  const r = await window.petAPI.reminders.save({ text: '不打扰' + Date.now(), dueAt: due.toISOString(), createdAt: now.toISOString() });
  return r.id;
});
await new Promise((r) => setTimeout(r, 7000));
const cardsOffice = await dash.evaluate(async () => (await window.petAPI.cards.list()).map((c) => ({ status: c.status, body: c.body, dueAt: c.dueAt })));
console.log('cards office:', JSON.stringify(cardsOffice));
console.log('dom office:', JSON.stringify(await reminder.evaluate(() => document.body.innerText.slice(0, 40))));
await dash.evaluate(() => window.petAPI.office.toggle(false));
await new Promise((r) => setTimeout(r, 5000));
console.log('state exit:', JSON.stringify(await dash.evaluate(() => window.petAPI.office.state())));
const cardsExit = await dash.evaluate(async () => (await window.petAPI.cards.list()).map((c) => ({ status: c.status, body: c.body })));
console.log('cards exit:', JSON.stringify(cardsExit));
console.log('dom exit:', JSON.stringify(await reminder.evaluate(() => document.body.innerText.slice(0, 60))));
await dash.evaluate(async (rid) => { await window.petAPI.reminders.remove(rid); }, id);
await setInterrupt(true);
await b.close();

