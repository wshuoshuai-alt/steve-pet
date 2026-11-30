import WebSocket from "ws";
const list = await (await fetch("http://127.0.0.1:9333/json/list")).json();
const page = list.find(p => p.title.includes("小屋"));
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise(r => ws.once("open", r));
let id = 0;
const call = (m, p) => new Promise(res => { const mid = ++id; const h = d => { const x = JSON.parse(d); if (x.id === mid) { ws.off("message", h); res(x.result); } }; ws.on("message", h); ws.send(JSON.stringify({ id: mid, method: m, params: p })); });
await call("Runtime.evaluate", { expression: `document.querySelector('[data-tab="status"]').click()` });
await new Promise(r => setTimeout(r, 300));
const out = await call("Runtime.evaluate", { expression: `(() => {
  const pageEl = document.getElementById('tab-status');
  return [...pageEl.children].slice(0, 4).map(el => {
    const b = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return { cls: el.className, tag: el.tagName, h: Math.round(b.height), y: Math.round(b.y), bg: cs.backgroundImage.slice(0, 60), bgc: cs.backgroundColor };
  });
})()`, returnByValue: true });
console.log(JSON.stringify(out.result.value, null, 1));
ws.close();
