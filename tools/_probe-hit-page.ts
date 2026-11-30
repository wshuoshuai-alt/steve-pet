import { chromium } from 'playwright';

async function main(): Promise<void> {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9336');
  const pages = browser.contexts().flatMap((c) => c.pages());
  console.log(pages.map((p) => p.url()));
  const blank = pages.find((p) => p.url() === 'about:blank');
  if (!blank) throw new Error('no about:blank');
  const info = await blank.evaluate(() => {
    const api = (window as unknown as { petAPI?: { efficiency?: { orbActionAtCursor?: () => Promise<unknown> } } }).petAPI;
    return {
      title: document.title,
      body: document.body ? { w: document.body.clientWidth, h: document.body.clientHeight, pointer: getComputedStyle(document.body).pointerEvents } : null,
      api: Boolean(api),
      efficiency: Boolean(api?.efficiency),
      action: typeof api?.efficiency?.orbActionAtCursor,
    };
  });
  console.log('info', info);
  const result = await blank.evaluate(async () => {
    const api = (window as unknown as { petAPI?: { efficiency?: { orbActionAtCursor?: () => Promise<unknown> } } }).petAPI;
    if (!api?.efficiency?.orbActionAtCursor) return 'no-api';
    try { return await api.efficiency.orbActionAtCursor(); } catch (error) { return `err:${String(error)}`; }
  });
  console.log('direct call', result);
  await browser.close();
}
void main().catch((e) => { console.error(e); process.exitCode = 1; });
