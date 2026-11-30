import { chromium } from 'playwright';
async function main(){ const b=await chromium.connectOverCDP('http://127.0.0.1:9336'); const dock=b.contexts().flatMap(c=>c.pages()).find(p=>p.url().includes('/dock_window/')); console.log('dockVisibleState', await dock!.evaluate(()=>document.visibilityState)); await b.close(); }
void main();
