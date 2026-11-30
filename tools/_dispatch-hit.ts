import { chromium } from 'playwright';

async function main(): Promise<void> {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9336');
  const blank = browser.contexts().flatMap((c) => c.pages()).find((p) => p.url() === 'about:blank');
  if (!blank) throw new Error('no blank');
  const res = await blank.evaluate(() => {
    const ev = new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 });
    document.body.dispatchEvent(ev);
    return { defaultPrevented: ev.defaultPrevented, hasApi: Boolean((window as unknown as { petAPI?: unknown }).petAPI) };
  });
  console.log(res);
  await new Promise((resolve) => setTimeout(resolve, 1_500));
  await browser.close();
}
void main().catch((e) => { console.error(e); process.exitCode = 1; });
