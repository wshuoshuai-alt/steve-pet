// 用桌面端当前 3D 史蒂夫模型离屏渲染手机端动画序列帧（透明底 PNG）。
// 用法（在 steve-pet 目录下）：node tools/render-mobile-frames.mjs
// 输出：tools/mobile-frames/<状态>-NN.png + tools/mobile-frames/manifest.json
// 之后运行 npx tsx tools/export-mobile-data.ts 把帧与每状态时序导出到 ../steve-pet-mobile。
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';
import { chromium } from 'playwright';

const here = path.dirname(fileURLToPath(import.meta.url));
const desktopRoot = path.resolve(here, '..');
const outDir = path.join(here, 'mobile-frames');
const SIZE = 384;

/** 与桌面 model3d.ts 的 STATES 对应：每个状态采样帧数、是否循环、手持物。 */
const STATES = [
  { id: 'idle', cycleMs: 3600, frames: 8, loop: true, item: null },
  { id: 'happy', cycleMs: 1200, frames: 10, loop: false, item: null },
  { id: 'notify', cycleMs: 1500, frames: 10, loop: false, item: null },
  { id: 'peek', cycleMs: 1500, frames: 10, loop: false, item: null },
  // mine / place 走原版 HumanoidModel.setupAttackAnimation：一次挥臂 6 tick = 300ms（原版挥臂周期）。
  { id: 'mine', cycleMs: 300, frames: 10, loop: true, item: 'diamond_pickaxe' },
  { id: 'place', cycleMs: 300, frames: 10, loop: true, item: 'cobblestone' },
  // 进食/喝药：v2.1.14 自编举到嘴边关键帧（eat 600ms/口、drink 750ms/口），帧只作 WebView 失败时的兜底。
  { id: 'eat', cycleMs: 600, frames: 8, loop: true, item: 'apple' },
  { id: 'drink', cycleMs: 750, frames: 8, loop: true, item: 'potion-healing' },
];

// 3D 离屏画布比成品大一档（512），再按 0.8 缩进 384 成品帧：
// 给挥镐等动作留出横向余量（384 原尺寸下镐头会顶到画布左边被裁），同时人物约 266px 高，比直接 384 渲染更清晰。
const STAGE = 512;
const OUT_SCALE = 0.8;
const html = `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;background:#fff}canvas{display:block}</style></head>
<body><canvas id="stage" width="${STAGE}" height="${STAGE}"></canvas><canvas id="out" width="${SIZE}" height="${SIZE}"></canvas>
<script src="model3d.bundle.js"></script>
<script>
let model = null;
let frameSeq = 0;
let lastItem = '__unset__';
window.initModel = () => {
  model = new PetModelBundle.PetModel(document.getElementById('stage'));
  model.resize(${STAGE}, ${STAGE}, 1);
  return true;
};
window.captureFrame = async (stateId, cycleMs, progress, item) => {
  if (lastItem !== item) { model.setHeldItem(item); lastItem = item; }
  const baseTs = ++frameSeq * 10000000;
  model.setState(stateId, baseTs, cycleMs);
  model.update(baseTs + cycleMs);
  const target = baseTs + cycleMs + progress * cycleMs;
  model.update(target);
  if (item) {
    for (let k = 0; k < 100; k += 1) {
      let ready = true;
      if (model.cardGroup.visible) {
        const g = model.cardMesh.geometry;
        if (g && g.boundingSphere) g.computeBoundingSphere();
        ready = Boolean(g && g.boundingSphere && g.boundingSphere.radius > 1) && model.renderedItemKey === item;
      } else if (model.blockGroup.visible) {
        ready = model.renderedItemKey === item && k >= 8;
      }
      if (ready) break;
      await new Promise((r) => setTimeout(r, 40));
      model.update(target);
    }
    model.update(target + 1);
  }
  const stage = document.getElementById('stage');
  const out = document.getElementById('out');
  const ctx = out.getContext('2d');
  ctx.clearRect(0, 0, ${SIZE}, ${SIZE});
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const drawSize = ${SIZE} * ${OUT_SCALE};
  const offset = (${SIZE} - drawSize) / 2;
  ctx.drawImage(stage, offset, offset, drawSize, drawSize);
  return out.toDataURL('image/png');
};
</script></body></html>`;

async function main() {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'steve-mobile-frames-'));
  try {
    await esbuild.build({
      entryPoints: [path.join(desktopRoot, 'src/renderer/pet/model3d.ts')],
      bundle: true,
      format: 'iife',
      globalName: 'PetModelBundle',
      outfile: path.join(tmp, 'model3d.bundle.js'),
      logLevel: 'warning',
    });
    await writeFile(path.join(tmp, 'index.html'), html, 'utf8');
    await mkdir(outDir, { recursive: true });

    const browser = await chromium.launch({
      channel: 'msedge',
      headless: true,
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    });
    try {
      const page = await browser.newPage({ viewport: { width: STAGE + SIZE, height: STAGE } });
      page.on('pageerror', (error) => console.error('[pageerror]', error.message));
      await page.goto('file:///' + path.join(tmp, 'index.html').replace(/\\/g, '/'));
      await page.evaluate(() => window.initModel());
      await page.waitForTimeout(500);

      const manifest = { size: SIZE, states: {} };
      for (const state of STATES) {
        const files = [];
        for (let i = 0; i < state.frames; i += 1) {
          // 循环状态取 i/N（首尾无缝）；单次动作取 i/(N-1)，最后一帧回到收势姿态。
          const progress = state.loop ? i / state.frames : (state.frames > 1 ? i / (state.frames - 1) : 0);
          const dataUrl = await page.evaluate(
            ([sid, cycle, p, item]) => window.captureFrame(sid, cycle, p, item),
            [state.id, state.cycleMs, progress, state.item],
          );
          const buffer = Buffer.from(dataUrl.split(',')[1], 'base64');
          const name = `${state.id}-${String(i + 1).padStart(2, '0')}.png`;
          await writeFile(path.join(outDir, name), buffer);
          files.push(name);
        }
        manifest.states[state.id] = {
          frames: files,
          frameDurationMs: Math.round(state.cycleMs / state.frames),
          loop: state.loop,
          cycleMs: state.cycleMs,
        };
        console.log(`rendered ${state.id}: ${files.length} frames @ ${Math.round(state.cycleMs / state.frames)}ms`);
      }
      await writeFile(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
      console.log('done ->', outDir);
    } finally {
      await browser.close();
    }
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}

main().catch((error) => { console.error(error); process.exit(1); });