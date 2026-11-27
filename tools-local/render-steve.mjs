// 程序化史蒂夫骨架：用同一套骨架参数渲染每一个动作的每一帧，
// 所以所有帧的比例、配色、脚底基线完全一致，帧数想加多少加多少。
// 输出：pet/（pet-spec 引用的关键帧）、pet-seq/（供渲染层连续播放的整套序列）。
import sharp from 'sharp';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';

const SIZE = 512;
const U = 12.5;             // 1 个体素单位 = 12.5px，32 单位高 = 400px
const FEET_Y = 492;         // 脚底基线
const CX = 256;

const C = {
  hair: '#38251A', hairDark: '#2A1A11', hairLight: '#4A3223',
  skin: '#C08762', skinDark: '#9E6A47', skinLight: '#D49D76',
  beard: '#6B4A31', beardDark: '#54371F',
  shirt: '#03A4A5', shirtDark: '#028687', shirtLight: '#12B6B6',
  pants: '#3A2F8A', pantsDark: '#2C236B', pantsLight: '#4639A6',
  shoe: '#383736', shoeLight: '#4A4948',
  eyeWhite: '#EDEDED', iris: '#5B4C9E', mouth: '#5A3428',
  pickHandle: '#7A5A2E', pickHandleDark: '#5E4422', pickStone: '#9A9A9A',
  pickStoneLight: '#B4B4B4', pickStoneDark: '#6E6E6E',
  apple: '#C42A2A', appleDark: '#8E1E1E', appleLeaf: '#3E7A32',
  outline: 'rgba(0,0,0,0.10)',
};

// 单位坐标 -> 像素；y 从脚底往上算
const px = (x) => CX + x * U;
const py = (y) => FEET_Y - y * U;
const rect = (x1, x2, y1, y2, fill, extra = '') =>
  `<rect x="${px(x1).toFixed(2)}" y="${py(y2).toFixed(2)}" width="${((x2 - x1) * U).toFixed(2)}" height="${((y2 - y1) * U).toFixed(2)}" fill="${fill}" ${extra}/>`;

// 带旋转的肢体：以 (cx,cy) 为单位坐标的关节为轴
function limb(cx, cy, deg, inner) {
  return `<g transform="translate(${px(cx).toFixed(2)} ${py(cy).toFixed(2)}) rotate(${deg.toFixed(2)}) translate(${(-px(cx)).toFixed(2)} ${(-py(cy)).toFixed(2)})">${inner}</g>`;
}

function headGroup(tilt) {
  const parts = [
    rect(-4, 4, 24, 32, C.skin),
    rect(-4, 4, 30.2, 32, C.hair),            // 头顶头发
    rect(-4, -3.4, 25.0, 32, C.hair),         // 左鬓角
    rect(3.4, 4, 25.0, 32, C.hair),           // 右鬓角
    rect(-4, 4, 30.2, 30.8, C.hairLight),     // 头发高光
    rect(-4, 4, 29.9, 30.2, C.hairDark),      // 发际线
    rect(-2.4, -0.5, 28.9, 29.7, C.eyeWhite), // 左眼白
    rect(0.5, 2.4, 28.9, 29.7, C.eyeWhite),   // 右眼白
    rect(-2.1, -1.1, 28.95, 29.65, C.iris),   // 左瞳
    rect(1.1, 2.1, 28.95, 29.65, C.iris),     // 右瞳
    rect(-2.4, -0.5, 28.5, 28.9, C.hairDark), // 左眉
    rect(0.5, 2.4, 28.5, 28.9, C.hairDark),   // 右眉
    rect(-0.5, 0.5, 27.4, 28.5, C.skinDark),  // 鼻梁阴影
    rect(-1.6, 1.6, 26.6, 27.1, C.beard),     // 上唇胡
    rect(-0.7, 0.7, 25.9, 26.5, C.mouth),     // 嘴
    rect(-2.0, 2.0, 24.6, 25.9, C.beard),     // 下巴胡须
    rect(-2.0, 2.0, 24.6, 25.0, C.beardDark),
    rect(-4, 4, 24, 24.4, C.skinDark),        // 脖子阴影
    rect(-4, 4, 24, 32, 'none', 'stroke="rgba(0,0,0,0.10)" stroke-width="1"'),
  ].join('');
  return limb(0, 24, tilt, parts);
}

function torsoGroup(breathe) {
  const w = 4 * (1 + breathe * 0.02);
  const inner = [
    rect(-w, w, 12, 24, C.shirt),
    rect(-w, -w + 0.6, 12, 24, C.shirtDark),
    rect(w - 0.6, w, 12, 24, C.shirtDark),
    rect(-w, w, 23.2, 24, C.shirtLight),
    rect(-w, w, 12, 12.8, C.shirtDark),
    rect(-w, w, 12, 24, 'none', 'stroke="rgba(0,0,0,0.10)" stroke-width="1"'),
  ].join('');
  return inner;
}

function armGroup(side, raise, grip = '') {
  // side: -1 左, 1 右。raise: 抬起角度（0 为自然下垂，正值向外上抬）
  const sx = side < 0 ? -6 : 6;
  const deg = -side * raise;
  const x1 = side < 0 ? -8 : 4;
  const x2 = side < 0 ? -4 : 8;
  const outer = side < 0 ? x1 : x2 - 0.6;
  const inner = [
    rect(x1, x2, 12, 24, C.skin),
    rect(x1, x2, 19.0, 24, C.shirt),
    rect(x1, x2, 18.4, 19.0, C.shirtDark),
    rect(x1, x2, 23.2, 24, C.shirtLight),
    rect(outer, outer + 0.6, 12, 19.0, C.skinDark),
    rect(side < 0 ? x2 - 0.6 : x1, side < 0 ? x2 : x1 + 0.6, 12, 18.4, C.skinDark),
    rect(x1 + 0.4, x2 - 0.4, 12, 13.2, C.skinLight),
    rect(x1, x2, 12, 24, 'none', 'stroke="rgba(0,0,0,0.10)" stroke-width="1"'),
    grip,
  ].join('');
  return limb(sx, 24, deg, inner);
}

function legGroup(side, swing) {
  const deg = side * swing;
  const x1 = side < 0 ? -3.85 : 0.35;
  const x2 = side < 0 ? -0.35 : 3.85;
  return limb(side < 0 ? -2 : 2, 12, deg, [
    rect(x1, x2, 0, 12, C.pants),
    rect(x1, x2, 0, 2.0, C.shoe),
    rect(x1, x2, 2.0, 2.4, C.shoeLight),
    rect(side < 0 ? x1 : x2 - 0.55, side < 0 ? x1 + 0.55 : x2, 0, 12, C.pantsDark),
    rect(x1, x2, 0, 12, 'none', 'stroke="rgba(0,0,0,0.10)" stroke-width="1"'),
  ].join(''));
}

// 道具：从手部（单位坐标 hx,hy）向外画，spin 绕手旋转（整条手臂的旋转由 limb 负责）
function aroundHand(hx, hy, spin, inner) {
  return `<g transform="translate(${px(hx).toFixed(2)} ${py(hy).toFixed(2)}) rotate(${spin.toFixed(2)}) translate(${(-px(hx)).toFixed(2)} ${(-py(hy)).toFixed(2)})">${inner}</g>`;
}

function pickaxe(hx, hy, spin) {
  const inner = [
    rect(hx - 0.45, hx + 0.45, hy, hy + 7.8, C.pickHandle),
    rect(hx + 0.15, hx + 0.45, hy, hy + 7.8, C.pickHandleDark),
    rect(hx - 2.0, hx + 2.0, hy + 7.6, hy + 9.3, C.pickStone),
    rect(hx - 2.0, hx - 1.3, hy + 7.6, hy + 9.3, C.pickStoneDark),
    rect(hx + 1.3, hx + 2.0, hy + 7.6, hy + 9.3, C.pickStoneDark),
    rect(hx - 1.2, hx + 1.2, hy + 8.5, hy + 9.3, C.pickStoneLight),
  ].join('');
  return aroundHand(hx, hy, spin, inner);
}

function blockCube(hx, hy, spin, kind = 'stone') {
  const palette = {
    grass: ['#5B8C3A', '#3F6B26', '#8B6B43'],
    dirt: ['#8B6B43', '#6E5232', '#A07E52'],
    stone: ['#8A8A8A', '#6E6E6E', '#A2A2A2'],
    oak_planks: ['#B08A50', '#8E6C38', '#C39B60'],
    sand: ['#E0D2A0', '#C6B784', '#EFE3BC'],
  }[kind] ?? ['#8A8A8A', '#6E6E6E', '#A2A2A2'];
  const inner = [
    rect(hx - 1.9, hx + 1.9, hy - 1.9, hy + 1.9, palette[0]),
    rect(hx - 1.9, hx + 1.9, hy - 1.9, hy - 1.2, palette[1]),
    rect(hx - 1.9, hx + 1.9, hy + 1.2, hy + 1.9, palette[2]),
    rect(hx - 0.35, hx + 0.35, hy - 0.8, hy + 0.9, palette[1], 'opacity="0.45"'),
  ].join('');
  return aroundHand(hx, hy, spin, inner);
}

function apple(hx, hy, spin) {
  const inner = [
    rect(hx - 1.0, hx + 1.0, hy - 1.0, hy + 1.4, C.apple),
    rect(hx - 1.0, hx - 0.3, hy - 1.0, hy + 1.4, C.appleDark),
    rect(hx - 0.2, hx + 0.2, hy + 1.4, hy + 2.1, C.pickHandle),
    rect(hx + 0.2, hx + 1.2, hy + 1.6, hy + 2.2, C.appleLeaf),
  ].join('');
  return aroundHand(hx, hy, spin, inner);
}

function itemMarkup(item, side) {
  if (!item) return '';
  const hx = side * 6;
  const hy = 12;
  if (item.kind === 'pickaxe') return pickaxe(hx, hy, item.spin ?? 0);
  if (item.kind === 'apple') return apple(hx, hy, item.spin ?? 0);
  return blockCube(hx, hy, item.spin ?? 0, item.kind);
}

function scene(pose) {
  const { bob = 0, lean = 0, head = 0, armL = 0, armR = 0, legL = 0, legR = 0, breathe = 0, item } = pose;
  const parts = [];
  parts.push(legGroup(-1, legL));
  parts.push(legGroup(1, legR));
  // 上半身（躯干 + 头 + 手臂）整体以胯为轴前倾，头再单独做小角度点头
  const upper = [
    torsoGroup(breathe),
    headGroup(head),
    armGroup(-1, armL, item && item.onLeft ? itemMarkup(item, -1) : ''),
    armGroup(1, armR, item && !item.onLeft ? itemMarkup(item, 1) : ''),
  ].join('');
  parts.push(limb(0, 12, lean, upper));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" shape-rendering="geometricPrecision">
  <g transform="translate(0 ${(-bob * U).toFixed(2)})">${parts.join('')}</g></svg>`;
}

function itemSvg(item, sx, sy, angle) {
  const deg = angle;
  const body = item.kind === 'pickaxe' ? pickaxe(0) : item.kind === 'apple' ? apple() : blockCube(item.kind);
  return `<g transform="translate(${px(sx).toFixed(2)} ${py(sy).toFixed(2)}) rotate(${deg.toFixed(2)})">${body}</g>`;
}

// ---------- 动作定义 ----------
const smooth = (t) => t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;
const easeOut = (t) => 1 - (1 - t) * (1 - t);

function sample(keyframes, framesOut) {
  // keyframes: [{t, pose}], 返回 framesOut 个平滑插值后的 pose
  const out = [];
  for (let i = 0; i < framesOut; i++) {
    const t = i / framesOut; // 循环动作：最后一帧接回第一帧
    const keys = keyframes;
    let a = keys[0], b = keys[keys.length - 1];
    for (let k = 0; k < keys.length - 1; k++) {
      if (t >= keys[k].t && t <= keys[k + 1].t) { a = keys[k]; b = keys[k + 1]; break; }
    }
    const span = b.t - a.t || 1;
    const local = smooth(Math.min(1, Math.max(0, (t - a.t) / span)));
    const pose = {};
    for (const key of ['bob', 'lean', 'head', 'armL', 'armR', 'legL', 'legR', 'breathe']) {
      pose[key] = lerp(a.pose[key] ?? 0, b.pose[key] ?? 0, local);
    }
    pose.item = a.pose.item ?? b.pose.item;
    out.push(pose);
  }
  return out;
}

const states = {
  idle: {
    interval: 100,
    key: [
      { t: 0, pose: { bob: 0, breathe: 0, armL: 2, armR: -2, head: 0 } },
      { t: 0.5, pose: { bob: 0.25, breathe: 1, armL: 4, armR: -4, head: 1 } },
      { t: 0.85, pose: { bob: 0.05, breathe: 0.2, armL: 2.4, armR: -2.4, head: 0.2 } },
    ],
    frames: 30,
  },
  blink: {
    interval: 34,
    key: [
      { t: 0, pose: { bob: 0, breathe: 0.6 } },
      { t: 0.35, pose: { bob: 0.02, breathe: 0.6 } },
      { t: 0.5, pose: { bob: 0.02, breathe: 0.6 } },
      { t: 0.7, pose: { bob: 0, breathe: 0.6 } },
    ],
    frames: 12,
    eyelids: true,
  },
  happy: {
    interval: 33,
    key: [
      { t: 0, pose: { bob: 0, armL: 0, armR: 0, legL: 0, legR: 0, head: 0 } },
      { t: 0.2, pose: { bob: -0.9, armL: 30, armR: 30, legL: 6, legR: 6, head: -3 } },
      { t: 0.45, pose: { bob: 2.2, armL: 150, armR: 150, legL: 14, legR: 14, head: 4 } },
      { t: 0.7, pose: { bob: 0.2, armL: 120, armR: 120, legL: 8, legR: 8, head: 2 } },
      { t: 0.88, pose: { bob: -0.4, armL: 40, armR: 40, legL: 3, legR: 3, head: -1 } },
    ],
    frames: 30,
  },
  notify: {
    interval: 40,
    key: [
      { t: 0, pose: { bob: 0, armR: 0, armL: 0, head: 0 } },
      { t: 0.25, pose: { bob: 0.6, armR: 125, armL: 6, head: -7, lean: -3 } },
      { t: 0.45, pose: { bob: 0.8, armR: 100, armL: 8, head: -5, lean: -3 } },
      { t: 0.65, pose: { bob: 0.6, armR: 130, armL: 6, head: -8, lean: -3 } },
      { t: 0.85, pose: { bob: 0.1, armR: 40, armL: 2, head: -2, lean: -1 } },
    ],
    frames: 30,
  },
  peek: {
    interval: 45,
    key: [
      { t: 0, pose: { bob: 0, lean: 0, head: 0, armL: 0, armR: 0 } },
      { t: 0.3, pose: { bob: -0.2, lean: 14, head: -10, armL: 24, armR: -6 } },
      { t: 0.55, pose: { bob: -0.1, lean: 16, head: -13, armL: 26, armR: -8 } },
      { t: 0.8, pose: { bob: 0, lean: 6, head: -4, armL: 10, armR: -2 } },
    ],
    frames: 30,
  },
  mine: {
    interval: 36,
    key: [
      { t: 0, pose: { bob: 0, lean: 4, head: 6, armL: 14, armR: 22, legL: 4, legR: 6, item: { kind: 'pickaxe', onRight: true } } },
      { t: 0.2, pose: { bob: -0.4, lean: -4, head: -2, armL: 20, armR: 152, legL: 5, legR: 7, item: { kind: 'pickaxe', onRight: true } } },
      { t: 0.38, pose: { bob: 0.4, lean: 12, head: 8, armL: 12, armR: 58, legL: 6, legR: 8, item: { kind: 'pickaxe', onRight: true } } },
      { t: 0.52, pose: { bob: 0.6, lean: 16, head: 12, armL: 8, armR: 4, legL: 7, legR: 9, item: { kind: 'pickaxe', onRight: true } } },
      { t: 0.72, pose: { bob: 0.1, lean: 6, head: 5, armL: 14, armR: 70, legL: 5, legR: 7, item: { kind: 'pickaxe', onRight: true } } },
      { t: 0.88, pose: { bob: -0.2, lean: 0, head: 2, armL: 16, armR: 120, legL: 4, legR: 6, item: { kind: 'pickaxe', onRight: true } } },
    ],
    frames: 30,
  },
  place: {
    interval: 40,
    key: [
      { t: 0, pose: { bob: 0, lean: 2, head: 2, armL: 8, armR: 70, item: { kind: 'stone', onRight: true } } },
      { t: 0.24, pose: { bob: -0.2, lean: 6, head: 6, armL: 6, armR: 42, item: { kind: 'stone', onRight: true } } },
      { t: 0.5, pose: { bob: 0.4, lean: 12, head: 12, armL: 4, armR: 12, item: { kind: 'stone', onRight: true } } },
      { t: 0.64, pose: { bob: 0.3, lean: 14, head: 14, armL: 2, armR: -6, item: { kind: 'stone', onRight: true } } },
      { t: 0.8, pose: { bob: 0, lean: 6, head: 6, armL: 6, armR: 18, item: { kind: 'stone', onRight: true } } },
      { t: 0.9, pose: { bob: 0, lean: 2, head: 2, armL: 8, armR: 40, item: { kind: 'stone', onRight: true } } },
    ],
    frames: 30,
  },
  eat: {
    interval: 45,
    key: [
      { t: 0, pose: { bob: 0, lean: 0, head: 0, armL: 6, armR: 30, item: { kind: 'apple', onRight: true } } },
      { t: 0.22, pose: { bob: 0.1, lean: 2, head: 2, armL: 6, armR: 80, item: { kind: 'apple', onRight: true } } },
      { t: 0.45, pose: { bob: 0.15, lean: 3, head: 5, armL: 6, armR: 108, item: { kind: 'apple', onRight: true } } },
      { t: 0.62, pose: { bob: 0.2, lean: 3, head: 6, armL: 6, armR: 104, item: { kind: 'apple', onRight: true } } },
      { t: 0.8, pose: { bob: 0.05, lean: 1, head: 2, armL: 6, armR: 60, item: { kind: 'apple', onRight: true } } },
    ],
    frames: 24,
  },
};

// 关键帧（pet-spec 引用的 4-5 张）在序列里的取样位置
const keyframeSlots = {
  idle: [0, 8, 16, 24],
  blink: [0, 3, 6, 9, 11],
  happy: [0, 6, 14, 21, 26],
  notify: [0, 8, 14, 20, 26],
  peek: [0, 9, 17, 24, 28],
  mine: [0, 7, 12, 17, 23],
  place: [0, 8, 15, 19, 26],
  eat: [0, 5, 11, 15, 20],
};

async function main() {
  const root = path.resolve('.');
  const keyDir = path.join(root, 'src', 'assets', 'pet');
  const seqDir = path.join(root, 'src', 'assets', 'pet-seq');
  await rm(seqDir, { recursive: true, force: true });
  await mkdir(seqDir, { recursive: true });
  await mkdir(keyDir, { recursive: true });

  const manifest = {};
  for (const [stateId, def] of Object.entries(states)) {
    const poses = sample(def.key, def.frames);
    const names = [];
    for (let i = 0; i < poses.length; i++) {
      const svg = scene(poses[i]);
      const name = `${stateId}-${String(i + 1).padStart(2, '0')}.png`;
      await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toFile(path.join(seqDir, name));
      names.push(name);
    }
    manifest[stateId] = { intervalMs: def.interval, frames: names, dir: 'pet-seq' };

    // 关键帧：写进 spec 引用的目录，文件名沿用原来的 xxx-01..05
    const slots = keyframeSlots[stateId];
    for (let slot = 0; slot < slots.length; slot++) {
      const source = path.join(seqDir, names[slots[slot]]);
      const target = path.join(keyDir, `${stateId}-${String(slot + 1).padStart(2, '0')}.png`);
      await sharp(source).toFile(target);
    }
    console.log(`${stateId}: ${poses.length} frames, keyframes ${slots.length}`);
  }
  await writeFile(path.join(root, 'src', 'renderer', 'pet', 'frames-extra.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  console.log('written frames-extra.json');
}

main().catch((error) => { console.error(error); process.exit(1); });
