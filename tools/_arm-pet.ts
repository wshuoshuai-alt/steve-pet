import { chromium } from 'playwright';
async function main(){
 const browser=await chromium.connectOverCDP('http://127.0.0.1:9336');
 const pet=browser.contexts().flatMap(c=>c.pages()).find(p=>p.url().includes('pet_window'));
 if(!pet) throw new Error('no pet');
 await pet.evaluate(()=>{ (window as any).__qaPetClicks=0; document.addEventListener('pointerdown',()=>{ (window as any).__qaPetClicks++; },true); });
 await browser.close();
}
void main();
