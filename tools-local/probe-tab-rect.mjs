import WebSocket from "ws";
const list = await (await fetch("http://127.0.0.1:9335/json/list")).json();
const page = list.find(p => p.title.includes("小屋"));
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise(r => ws.once("open", r));
let id = 0;
const call = (method, params) => new Promise(res => { const mid = ++id; const h = d => { const m = JSON.parse(d); if (m.id === mid) { ws.off("message", h); res(m.result); } }; ws.on("message", h); ws.send(JSON.stringify({ id: mid, method, params })); });
const r = await call("Runtime.evaluate", { expression: `(() => {
  const el = document.querySelector('.mc-tab');
  const b = el.getBoundingClientRect();
  return { dpr: devicePixelRatio, sx: window.screenX, sy: window.screenY, x: b.x, y: b.y, w: b.width, h: b.height, label: el.textContent };
})()`, returnByValue: true });
const v = r.result.value;
console.log(JSON.stringify(v), Math.round((v.sx + v.x + v.w / 2) * v.dpr), Math.round((v.sy + v.y + v.h / 2) * v.dpr));
ws.close();
