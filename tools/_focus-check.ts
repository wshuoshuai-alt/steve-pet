import { chromium } from 'playwright';
async function main(){
 const browser=await chromium.connectOverCDP('http://127.0.0.1:9337');
 const page=browser.contexts().flatMap(c=>c.pages())[0];
 const info=await page.evaluate(()=>({pc:(window as any).pc,pm:(window as any).pm,w:innerWidth,h:innerHeight,title:document.title}));
 console.log(info);
 await browser.close();
}
void main();
