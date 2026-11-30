import { chromium } from 'playwright';
async function main(){
 const browser=await chromium.connectOverCDP('http://127.0.0.1:9336');
 const pages=browser.contexts().flatMap(c=>c.pages());
 for(const [i,p] of pages.entries()) console.log(i,p.url(),await p.title());
 await browser.close();
}
void main();
