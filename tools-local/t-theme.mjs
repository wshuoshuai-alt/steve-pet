import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const pages = (await Promise.all(b.contexts().map(c=>c.pages()))).flat();
const p = pages.find(x=>x.url().includes('dashboard'));
await p.evaluate(()=>{ document.querySelector('.theme-chip[data-theme="sakura"]').click(); });
await new Promise(r=>setTimeout(r,600));
await p.screenshot({path:'C:\\temp\\g-sakura.png'});
await p.evaluate(()=>{ document.querySelector('.theme-chip[data-theme="ocean"]').click(); });
await new Promise(r=>setTimeout(r,600));
await p.screenshot({path:'C:\\temp\\g-ocean.png'});
console.log('ok');
await b.close();


