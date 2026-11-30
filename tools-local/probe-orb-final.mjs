import WebSocket from "ws";
const list = await (await fetch("http://127.0.0.1:9334/json/list")).json();
const page = list.find(p => p.title.includes("悬浮球"));
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise(r => ws.once("open", r));
let id = 0; const call = (method, params) => new Promise(res => { const mid = ++id; const h = d => { const m = JSON.parse(d); if (m.id === mid) { ws.off("message", h); res(m.result); } }; ws.on("message", h); ws.send(JSON.stringify({ id: mid, method, params })); });
const evaluate = async (expr) => (await call("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true })).result.value;
await evaluate("1");
const r = await evaluate(`(async () => {
  await new Promise(r => setTimeout(r, 300));
  return [...document.querySelectorAll('.orb')].map(el => {
    const b = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return { a: el.dataset.action, cls: el.className, op: cs.opacity, tr: cs.transform, x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) };
  });
})()`);
console.log(JSON.stringify(r, null, 1));
ws.close();
