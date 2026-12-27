// 生成楼梯、台阶、栅栏的原版风格等轴测背包图标。
// 参考 1.20.1 原版 block/stairs.json、block/slab.json、block/fence_inventory.json 的
// 元素尺寸与 UV 分区，在 64×64 透明画布上做等轴测光栅化，输出可直接内嵌的 data URI。
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { BLOCK_BY_ID } from '../src/shared/mc-catalog';
import { MC_BLOCK_TEXTURES } from '../src/shared/mc-assets';

interface FaceSpec { tex?: 'top' | 'side'; uv: [number, number, number, number]; }
interface Element {
  x0: number; y0: number; z0: number; x1: number; y1: number; z1: number;
  faces: { top?: FaceSpec; south?: FaceSpec; east?: FaceSpec };
}
interface RawTex { width: number; height: number; data: Buffer; }

const SIZE = 64;
const TEX = 16;
const COS30 = Math.cos(Math.PI / 6);
const SIN30 = 0.5;

// sharp 是异步 API：一次性解压所有需要的贴图到缓存。
const textureCache = new Map<string, RawTex>();
async function loadTexture(key: string): Promise<RawTex> {
  const cached = textureCache.get(key);
  if (cached) return cached;
  const uri = MC_BLOCK_TEXTURES[key.endsWith('.png') ? key : `${key}.png`];
  if (!uri) throw new Error(`缺少方块贴图: ${key}`);
  const raw = await sharp(Buffer.from(uri.split(',')[1] ?? '', 'base64'))
    .ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const tex: RawTex = { width: raw.info.width, height: raw.info.height, data: raw.data };
  textureCache.set(key, tex);
  return tex;
}
function buildElements(shape: string): Element[] {
  if (shape === 'slab') {
    return [{
      x0: 0, y0: 0, z0: 0, x1: 16, y1: 8, z1: 16,
      faces: {
        south: { uv: [0, 8, 16, 16] },
        east: { uv: [0, 8, 16, 16] },
        top: { uv: [0, 0, 16, 16] },
      },
    }];
  }
  if (shape === 'stairs') {
    return [
      {
        x0: 0, y0: 0, z0: 0, x1: 16, y1: 8, z1: 16,
        faces: {
          south: { uv: [0, 8, 16, 16] },
          east: { uv: [0, 8, 16, 16] },
          top: { uv: [0, 0, 16, 16] },
        },
      },
      {
        x0: 8, y0: 8, z0: 0, x1: 16, y1: 16, z1: 16,
        faces: {
          south: { uv: [8, 0, 16, 8] },
          east: { uv: [0, 0, 16, 8] },
          top: { uv: [8, 0, 16, 16] },
        },
      },
    ];
  }
  if (shape === 'fence') {
    // 与 assets/minecraft/models/block/fence_inventory.json 一致（含两侧外伸横栏端头）。
    return [
      { x0: 6, y0: 0, z0: 0, x1: 10, y1: 16, z1: 4, faces: { south: { uv: [6, 0, 10, 16] }, east: { uv: [0, 0, 4, 16] }, top: { uv: [6, 0, 10, 4] } } },
      { x0: 6, y0: 0, z0: 12, x1: 10, y1: 16, z1: 16, faces: { south: { uv: [6, 0, 10, 16] }, east: { uv: [12, 0, 16, 16] }, top: { uv: [6, 12, 10, 16] } } },
      { x0: 7, y0: 12, z0: 0, x1: 9, y1: 15, z1: 16, faces: { south: { uv: [7, 1, 9, 4] }, east: { uv: [0, 1, 16, 4] }, top: { uv: [7, 0, 9, 16] } } },
      { x0: 7, y0: 12, z0: -2, x1: 9, y1: 15, z1: 0, faces: { south: { uv: [7, 1, 9, 4] }, east: { uv: [14, 1, 16, 4] }, top: { uv: [7, 14, 9, 16] } } },
      { x0: 7, y0: 12, z0: 16, x1: 9, y1: 15, z1: 18, faces: { south: { uv: [7, 1, 9, 4] }, east: { uv: [0, 1, 2, 4] }, top: { uv: [7, 0, 9, 2] } } },
      { x0: 7, y0: 6, z0: 0, x1: 9, y1: 9, z1: 16, faces: { south: { uv: [7, 7, 9, 10] }, east: { uv: [0, 7, 16, 10] }, top: { uv: [7, 0, 9, 16] } } },
      { x0: 7, y0: 6, z0: -2, x1: 9, y1: 9, z1: 0, faces: { south: { uv: [7, 7, 9, 10] }, east: { uv: [14, 7, 16, 10] }, top: { uv: [7, 14, 9, 16] } } },
      { x0: 7, y0: 6, z0: 16, x1: 9, y1: 9, z1: 18, faces: { south: { uv: [7, 7, 9, 10] }, east: { uv: [0, 7, 2, 10] }, top: { uv: [7, 0, 9, 2] } } },
    ];
  }
  throw new Error(`不支持的形状: ${shape}`);
}

interface ProjectedFace {
  depth: number;
  screen: [number, number][]; // 左上、右上、右下、左下（对应 u=0,v=1; u=1,v=1; u=1,v=0; u=0,v=0）
  tex: RawTex;
  uv: [number, number, number, number];
  shade: number;
}

function projectPoint(x: number, y: number, z: number): [number, number] {
  return [(x - z) * COS30, (x + z) * SIN30 - y];
}

function collectFaces(elements: Element[], topTex: RawTex, sideTex: RawTex): { faces: ProjectedFace[]; minX: number; minY: number; maxX: number; maxY: number } {
  const faces: ProjectedFace[] = [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const track = (x: number, y: number, z: number): [number, number] => {
    const p = projectPoint(x, y, z);
    minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]);
    minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]);
    return p;
  };
  for (const e of elements) {
    if (e.faces.south) {
      const a = track(e.x0, e.y1, e.z1), b = track(e.x1, e.y1, e.z1);
      const c = track(e.x1, e.y0, e.z1), d = track(e.x0, e.y0, e.z1);
      faces.push({
        depth: (e.x0 + e.x1) / 2 + e.z1 + (e.y0 + e.y1) / 2 * 0.01,
        screen: [a, b, c, d],
        tex: e.faces.south.tex === 'top' ? topTex : sideTex,
        uv: e.faces.south.uv,
        shade: 0.80,
      });
    }
    if (e.faces.east) {
      const a = track(e.x1, e.y1, e.z0), b = track(e.x1, e.y1, e.z1);
      const c = track(e.x1, e.y0, e.z1), d = track(e.x1, e.y0, e.z0);
      faces.push({
        depth: e.x1 + (e.z0 + e.z1) / 2 + (e.y0 + e.y1) / 2 * 0.01,
        screen: [a, b, c, d],
        tex: e.faces.east.tex === 'top' ? topTex : sideTex,
        uv: e.faces.east.uv,
        shade: 0.90,
      });
    }
    if (e.faces.top) {
      // 顶面：u 沿 +x，v 沿 +z；屏幕上方对应 z0（远离相机），下方 z1。
      const a = track(e.x0, e.y1, e.z0), b = track(e.x1, e.y1, e.z0);
      const c = track(e.x1, e.y1, e.z1), d = track(e.x0, e.y1, e.z1);
      faces.push({
        depth: (e.x0 + e.x1) / 2 + (e.z0 + e.z1) / 2 + e.y1,
        screen: [a, b, c, d],
        tex: e.faces.top.tex === 'top' ? topTex : sideTex,
        uv: e.faces.top.uv,
        shade: 1.0,
      });
    }
  }
  return { faces, minX, minY, maxX, maxY };
}

function sample(tex: RawTex, tx: number, ty: number): [number, number, number, number] {
  const x = Math.max(0, Math.min(tex.width - 1, tx));
  const y = Math.max(0, Math.min(tex.height - 1, ty));
  const i = (y * tex.width + x) * 4;
  return [tex.data[i] ?? 0, tex.data[i + 1] ?? 0, tex.data[i + 2] ?? 0, tex.data[i + 3] ?? 0];
}

async function renderIcon(blockId: string, def: (typeof BLOCK_BY_ID)[string]): Promise<Buffer> {
  const sideKey = def.side.replace(/\.png$/, '');
  const topKey = (def.top || def.side).replace(/\.png$/, '');
  const sideTex = await loadTexture(`${sideKey}.png`);
  const topTex = await loadTexture(`${topKey}.png`);
  const elements = buildElements(def.shape ?? '');
  const { faces, minX, minY, maxX, maxY } = collectFaces(elements, topTex, sideTex);
  const pad = 3;
  const scale = Math.min((SIZE - pad * 2) / (maxX - minX), (SIZE - pad * 2) / (maxY - minY));
  const ox = (SIZE - (maxX - minX) * scale) / 2 - minX * scale;
  const oy = (SIZE - (maxY - minY) * scale) / 2 - minY * scale;
  const pixels = Buffer.alloc(SIZE * SIZE * 4, 0);
  faces.sort((a, b) => a.depth - b.depth);
  for (const face of faces) {
    const [p0, p1, p2, p3] = face.screen.map(([x, y]) => [x * scale + ox, y * scale + oy] as [number, number]) as [[number, number], [number, number], [number, number], [number, number]];
    // 屏幕参数化：S(u,v) = p0 + u*(p1-p0) + v*(p3-p0)，其中 v 在屏幕向下方向从 0（顶）到 1（底）。
    const e1x = p1[0] - p0[0], e1y = p1[1] - p0[1];
    const e2x = p3[0] - p0[0], e2y = p3[1] - p0[1];
    const det = e1x * e2y - e2x * e1y;
    if (Math.abs(det) < 1e-6) continue;
    const xs = [p0[0], p1[0], p2[0], p3[0]];
    const ys = [p0[1], p1[1], p2[1], p3[1]];
    const bx0 = Math.max(0, Math.floor(Math.min(...xs)));
    const bx1 = Math.min(SIZE - 1, Math.ceil(Math.max(...xs)));
    const by0 = Math.max(0, Math.floor(Math.min(...ys)));
    const by1 = Math.min(SIZE - 1, Math.ceil(Math.max(...ys)));
    const [ux0, uy0, ux1, uy1] = face.uv;
    for (let py = by0; py <= by1; py += 1) {
      for (let px = bx0; px <= bx1; px += 1) {
        const dx = px + 0.5 - p0[0], dy = py + 0.5 - p0[1];
        const su = (dx * e2y - dy * e2x) / det;
        const sv = (e1x * dy - e1y * dx) / det;
        if (su < -0.001 || su > 1.001 || sv < -0.001 || sv > 1.001) continue;
        // sv=0 在顶边（对应 UV uy0），sv=1 在底边（对应 UV uy1）
        const tx = Math.floor(ux0 + Math.max(0, Math.min(1, su)) * (ux1 - ux0));
        const ty = Math.floor(uy0 + Math.max(0, Math.min(1, sv)) * (uy1 - uy0));
        const [r, g, b, a] = sample(face.tex, tx, ty);
        if (a < 16) continue;
        const di = (py * SIZE + px) * 4;
        // 直接覆盖写入；由于多面只交于棱边，不会产生透明混合问题。
        pixels[di] = Math.max(0, Math.min(255, Math.round(r * face.shade)));
        pixels[di + 1] = Math.max(0, Math.min(255, Math.round(g * face.shade)));
        pixels[di + 2] = Math.max(0, Math.min(255, Math.round(b * face.shade)));
        pixels[di + 3] = 255;
      }
    }
  }
  return sharp(pixels, { raw: { width: SIZE, height: SIZE, channels: 4 } }).png({ compressionLevel: 9, palette: true }).toBuffer();
}

async function main(): Promise<void> {
  const entries: Record<string, string> = {};
  const previews: Array<{ id: string; png: Buffer }> = [];
  for (const def of Object.values(BLOCK_BY_ID)) {
    if (!def.shape || !['stairs', 'slab', 'fence'].includes(def.shape)) continue;
    if (def.id === 'campfire') continue; // 营火是独立物品图标，不走方块立体图标
    const png = await renderIcon(def.id, def);
    entries[def.id] = `data:image/png;base64,${png.toString('base64')}`;
    previews.push({ id: def.id, png });
  }
  const out = path.resolve('src/shared/mc-block-icons.ts');
  const lines = [
    '// 由 tools/generate-block-icons.ts 生成，请勿手改。',
    '// 数据来源：Minecraft 1.20.1 原版 block/stairs.json、block/slab.json、block/fence_inventory.json',
    '// 的几何尺寸与 UV 分区，等轴测 64×64 光栅化后作为背包物品图标。',
    'export const MC_BLOCK_ICON_DATA: Record<string, string> = {',
    ...Object.entries(entries).map(([id, uri]) => `  ${JSON.stringify(id)}: ${JSON.stringify(uri)},`),
    '};',
    '',
  ];
  fs.writeFileSync(out, lines.join('\n'), 'utf8');
  // 生成一张预览拼图，便于肉眼核对所有变体。
  const cols = 6;
  const rows = Math.ceil(previews.length / cols);
  const sheetW = cols * 72, sheetH = rows * 72;
  const composites = await Promise.all(previews.map(async ({ png }, index) => ({
    input: png,
    left: (index % cols) * 72 + 4,
    top: Math.floor(index / cols) * 72 + 4,
  })));
  const sheet = path.join(process.env.TEMP ?? '.', 'stevepet-block-icons-preview.png');
  await sharp({ create: { width: sheetW, height: sheetH, channels: 4, background: { r: 60, g: 52, b: 42, alpha: 1 } } })
    .composite(composites).png().toFile(sheet);
  console.log(`generated ${Object.keys(entries).length} icons -> ${out}`);
  console.log(`preview -> ${sheet}`);
}
main().catch((error) => { console.error(error); process.exit(1); });