import { chromium } from 'playwright';
async function main(){
 const browser=await chromium.connectOverCDP('http://127.0.0.1:9336');
 const blank=browser.contexts().flatMap(c=>c.pages()).find(p=>p.url()==='about:blank');
 if(!blank) throw new Error('no blank');
 await blank.evaluate(()=>{ (window as any).__qaClicks=0; document.addEventListener('pointerdown',()=>{ (window as any).__qaClicks++; },true); });
 await browser.close();
}
void main();
