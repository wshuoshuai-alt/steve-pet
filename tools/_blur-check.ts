import { chromium } from 'playwright';
async function main(){ const b=await chromium.connectOverCDP('http://127.0.0.1:9338'); const p=b.contexts().flatMap(c=>c.pages())[0]; console.log(await p.evaluate(()=>({pc:(window as any).pc,pm:(window as any).pm,title:document.title,focus:document.hasFocus()}))); await b.close(); }
void main();
