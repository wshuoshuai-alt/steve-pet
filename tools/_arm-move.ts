import { chromium } from 'playwright';
async function main(){
 const browser=await chromium.connectOverCDP('http://127.0.0.1:9336');
 const blank=browser.contexts().flatMap(c=>c.pages()).find(p=>p.url()==='about:blank');
 await blank!.evaluate(()=>{ (window as any).__qaMoves=0; (window as any).__qaDowns=0; document.addEventListener('pointermove',()=>{(window as any).__qaMoves++;},true); document.addEventListener('pointerdown',()=>{(window as any).__qaDowns++;},true); });
 await browser.close();
}
void main();
