import { chromium } from 'playwright';

const browser = await chromium.connectOverCDP('http://127.0.0.1:9333');
const contexts = browser.contexts();
const petPage = contexts.flatMap((c) => c.pages()).find((p) => p.url().includes('pet'));
await petPage.evaluate(() => window.petAPI?.window.showDashboard());
await new Promise((r) => setTimeout(r, 700));
const page = contexts.flatMap((c) => c.pages()).find((p) => p.url().includes('dashboard'));
await page.evaluate(() => document.querySelector('.mc-tab[data-tab="audio"]')?.click());
await page.waitForTimeout(3200);

const setRange = async (selector, value) => page.evaluate(({ selector, value }) => {
  const el = document.querySelector(selector);
  if (!el) throw new Error('missing ' + selector);
  el.value = String(value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}, { selector, value });

const snapshot = () => page.evaluate(() => window.petAPI.audio.state());
const initial = await snapshot();
console.log('INITIAL', JSON.stringify(initial.master));

let out = {};
try {
  await setRange('#audio-master-range', 40);
  await page.waitForTimeout(1200);
  out.master40 = (await snapshot()).master.volume;
  await setRange('#audio-master-range', 78);
  await page.waitForTimeout(900);
  out.masterBack = (await snapshot()).master.volume;

  const appExists = await page.locator('#audio-app-list .audio-row').count();
  if (appExists) {
    const pid = initial.sessions.find((s) => s.state !== 0)?.pid ?? initial.sessions[0]?.pid;
    const firstRange = '#audio-app-list .audio-row:first-child .audio-range';
    await setRange(firstRange, 60);
    await page.waitForTimeout(1000);
    out.app60 = (await snapshot()).sessions.find((s) => s.pid === pid)?.volume;
    await setRange(firstRange, 100);
    await page.waitForTimeout(1000);
    out.appBack = (await snapshot()).sessions.find((s) => s.pid === pid)?.volume;
  }

} catch (error) {
  console.log('STEP ERROR', String(error));
} finally {
  await page.evaluate(() => window.petAPI.audio.setMaster(78, false)).catch(() => {});
}

const alias = page.locator('#audio-output-list .audio-device input').first();
await alias.fill('主扬声器');
await alias.press('Enter');
await page.waitForTimeout(500);
out.aliasValue = await page.locator('#audio-output-list .audio-device-name').first().textContent();
out.aliasSaved = await page.evaluate(() => window.petAPI.settings.get().then((s) => s.audio.deviceAliases));
await page.screenshot({ path: 'C:/temp/audio-alias.png' });
await alias.fill('');
await alias.press('Enter');
await page.waitForTimeout(500);
out.aliasCleared = await page.evaluate(() => window.petAPI.settings.get().then((s) => s.audio.deviceAliases));

await page.evaluate(() => document.getElementById('tab-audio')?.scrollTo(0, 9999));
await page.waitForTimeout(300);
await page.screenshot({ path: 'C:/temp/audio-bottom.png' });
console.log('RESULT', JSON.stringify(out, null, 2));
await browser.close();
