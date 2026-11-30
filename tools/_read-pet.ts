import { chromium } from 'playwright';
async function main(){
 const browser=await chromium.connectOverCDP('http://127.0.0.1:9336');
 const pet=browser.contexts().flatMap(c=>c.pages()).find(p=>p.url().includes('pet_window'));
 console.log('petClicks', await pet!.evaluate(()=>(window as any).__qaPetClicks));
 await browser.close();
}
void main();
