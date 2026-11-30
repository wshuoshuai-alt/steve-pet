import { chromium } from 'playwright';
async function main(){ const browser=await chromium.connectOverCDP('http://127.0.0.1:9336'); const blank=browser.contexts().flatMap(c=>c.pages()).find(p=>p.url()==='about:blank'); console.log(await blank!.evaluate(()=>({moves:(window as any).__qaMoves,downs:(window as any).__qaDowns}))); await browser.close(); }
void main();
