import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const pages = (await Promise.all(b.contexts().map(c=>c.pages()))).flat();
const dash = pages.find(x=>x.url().includes('dashboard'));
await dash.reload(); await new Promise(r=>setTimeout(r,2500));
await dash.evaluate(()=>{ [...document.querySelectorAll('.tab')].find(t=>t.textContent.includes('背包'))?.click(); });
await new Promise(r=>setTimeout(r,1200));
const box = await dash.evaluate(()=>{const c=document.getElementById('inv-portrait'); const r=c.getBoundingClientRect(); return {x:r.x,y:r.y,w:r.width,h:r.height};});
await dash.screenshot({path:'C:\\temp\\k-portrait-skin.png', clip:{x:box.x,y:box.y,width:box.w,height:box.h}});
await b.close(); console.log('done');

