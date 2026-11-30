import { chromium } from 'playwright';
async function main(){ const b=await chromium.connectOverCDP('http://127.0.0.1:9336'); const orbs=b.contexts().flatMap(c=>c.pages()).find(p=>p.url().includes('/orbs_window/')); const info=await orbs!.evaluate(()=>({dpr:devicePixelRatio,screen:[screenX,screenY],balls:Array.from(document.querySelectorAll('[data-action]')).map((x:any)=>{const r=x.getBoundingClientRect();return {a:x.dataset.action,x:r.x+r.width/2,y:r.y+r.height/2};})})); console.log(JSON.stringify(info)); await b.close(); }
void main();
