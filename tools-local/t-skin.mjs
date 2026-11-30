import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
const data = 'data:image/png;base64,' + readFileSync('C:\\temp\\skin-test.png').toString('base64');
const b = await chromium.connectOverCDP('http://127.0.0.1:9333');
const pages = (await Promise.all(b.contexts().map(c=>c.pages()))).flat();
const dash = pages.find(x=>x.url().includes('dashboard'));
const pet = pages.find(x=>x.url().includes('pet/index'));
const r = await dash.evaluate(async (d)=>{ const s = await window.petAPI.settings.update({skins:[{id:'t1',name:'橙衫测试',data:d}],activeSkin:'t1'}); return {active:s.activeSkin, n:s.skins.length}; }, data);
console.log('settings', JSON.stringify(r));
await new Promise(r=>setTimeout(r,1200));
await dash.screenshot({path:'C:\\temp\\g-skin2.png'});
if (pet) { const clip = await pet.evaluate(()=>{const c=document.querySelector('canvas'); return {x:0,y:0,w:document.documentElement.clientWidth,h:document.documentElement.clientHeight};}); await pet.screenshot({path:'C:\\temp\\g-pet-skin.png'}); }
await b.close();
