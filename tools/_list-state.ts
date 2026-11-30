import { chromium } from 'playwright';
async function main(){ const b=await chromium.connectOverCDP('http://127.0.0.1:9336'); for(const p of b.contexts().flatMap(c=>c.pages())) console.log(await p.title(),p.url().split('/').slice(-2).join('/'),await p.evaluate(()=>document.visibilityState),await p.evaluate(()=>document.hasFocus())); await b.close(); }
void main();
