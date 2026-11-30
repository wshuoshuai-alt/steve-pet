import WebSocket from "ws";
const list = await (await fetch("http://127.0.0.1:9335/json/list")).json();
const page = list.find(p => p.title.includes("小屋"));
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise(r => ws.once("open", r));
let id = 0;
const call = (m, p) => new Promise(res => { const mid = ++id; const h = d => { const x = JSON.parse(d); if (x.id === mid) { ws.off("message", h); res(x.result); } }; ws.on("message", h); ws.send(JSON.stringify({ id: mid, method: m, params: p })); });
await call("Runtime.evaluate", { expression: `document.querySelector('[data-tab="inventory"]').click()` });
await new Promise(r => setTimeout(r, 500));
const out = await call("Runtime.evaluate", { expression: `(() => {
  const panel = document.querySelector('.inventory-panel');
  const pr = panel.getBoundingClientRect();
  const cs = getComputedStyle(panel);
  const slots = [...panel.querySelectorAll('.inv-slot')];
  const rel = slots.map(s => {
    const b = s.getBoundingClientRect();
    const area = s.dataset.area ?? s.className;
    return { cls: s.className.split(' ').join('.'), key: s.dataset.slot ?? '', x: Math.round(b.x - pr.x), y: Math.round(b.y - pr.y), w: Math.round(b.width), h: Math.round(b.height) };
  });
  return {
    panel: { x: Math.round(pr.x), y: Math.round(pr.y), w: Math.round(pr.width), h: Math.round(pr.height) },
    bg: { size: cs.backgroundSize, pos: cs.backgroundPosition, box: cs.boxSizing, border: cs.borderWidth, pad: cs.padding },
    slots: rel,
    count: slots.length,
    head: (() => { const h = panel.querySelector('.inv-head'); const b = h.getBoundingClientRect(); return { x: Math.round(b.x - pr.x), y: Math.round(b.y - pr.y), w: Math.round(b.width), h: Math.round(b.height) }; })(),
  };
})()`, returnByValue: true });
console.log(JSON.stringify(out.result.value, null, 1).slice(0, 4000));
ws.close();
