import { chromium } from 'playwright';
async function main(){
 const browser=await chromium.connectOverCDP('http://127.0.0.1:9336');
 const blank=browser.contexts().flatMap(c=>c.pages()).find(p=>p.url()==='about:blank');
 if(!blank) throw new Error('no blank');
 console.log('clicks', await blank.evaluate(()=>(window as any).__qaClicks));
 await browser.close();
}
void main();
