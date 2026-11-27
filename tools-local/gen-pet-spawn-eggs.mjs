// 用 1.20.1 原版 spawn_egg.png（蛋形底）+ spawn_egg_overlay.png（斑点）合成狼/猫生成蛋。
// 官方颜色（minecraft.wiki Spawn Egg colors / Java Edition 1.20.1）：
//   Wolf base #D7D3D3, overlay #CEAF96
//   Cat  base #EFC88E, overlay #957256
// 两层各自 tint、各自保留 alpha，最后按 alpha 叠加；不要逐像素混 alpha，否则蛋形轮廓会被破坏。
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const root = path.resolve('.');
const basePng = await readFile(path.join(root, 'src/assets/mc/item/spawn_egg.png'));
const overlayPng = await readFile(path.join(root, 'src/assets/mc/item/spawn_egg_overlay.png'));

const COLORS = {
  wolf: { base: [0xd7, 0xd3, 0xd3], overlay: [0xce, 0xaf, 0x96] },
  cat: { base: [0xef, 0xc8, 0x8e], overlay: [0x95, 0x72, 0x56] },
};

/** 灰度贴图 × 目标色，严格保留原 alpha。 */
async function tint(input, rgb) {
  const { data, info } = await sharp(input).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const out = Buffer.from(data);
  for (let i = 0; i < out.length; i += 4) {
    out[i] = Math.round((data[i] / 255) * rgb[0]);
    out[i + 1] = Math.round((data[i + 1] / 255) * rgb[1]);
    out[i + 2] = Math.round((data[i + 2] / 255) * rgb[2]);
    out[i + 3] = data[i + 3]; // alpha 原样保留
  }
  return sharp(out, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
}

const entries = {};
for (const [species, colors] of Object.entries(COLORS)) {
  const base = await tint(basePng, colors.base);
  const overlay = await tint(overlayPng, colors.overlay);
  const composed = await sharp(base)
    .composite([{ input: overlay, blend: 'over' }])
    .png()
    .toBuffer();
  entries[`item/${species}_spawn_egg.png`] = `data:image/png;base64,${composed.toString('base64')}`;
}

// 替换（或追加）到 mc-assets.ts 的 MC_ITEM_TEXTURES 段，避免重复条目。
const target = path.join(root, 'src/shared/mc-assets.ts');
let source = await readFile(target, 'utf8');
const sectionStart = source.indexOf('export const MC_ITEM_TEXTURES');
const sectionEnd = source.indexOf('};', sectionStart);
if (sectionStart < 0 || sectionEnd < 0) throw new Error('MC_ITEM_TEXTURES not found');
let section = source.slice(sectionStart, sectionEnd);
for (const [key, uri] of Object.entries(entries)) {
  const line = `  '${key}': '${uri}',`;
  const re = new RegExp(`^\\s*'${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}': '[^']*',?\\s*$`, 'm');
  if (re.test(section)) section = section.replace(re, line);
  else section = section.trimEnd() + '\n' + line + '\n';
}
source = source.slice(0, sectionStart) + section + source.slice(sectionEnd);
await writeFile(target, source, 'utf8');
console.log('pet spawn eggs refreshed with vanilla 1.20.1 colors');
