// 从本机客户端原版贴图派生的运行时素材：药水颜色、皮革盔甲默认染色、盾牌图标。
// 只做原版像素的裁切、叠色和缩放，不手绘任何新图案。
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const root = path.resolve('.');
const itemDir = path.join(root, 'src', 'assets', 'mc', 'item');
const entityDir = path.join(root, 'src', 'assets', 'mc', 'entity');
const POTION_COLORS = [
  'cd5cab', '7cafc8', 'ffb35c', 'f82423', '430a09', 'c2ff66', '932423',
  '89c549', '2e7ba6', 'f5deae', '4e9331', '484d48', '5a6b7e', '8a6f52',
];
const LEATHER_COLOR = { r: 160, g: 101, b: 64 };

async function raw(file) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

function tintRaw(source, color, mode = 'multiply') {
  const out = Buffer.from(source.data);
  for (let index = 0; index < out.length; index += 4) {
    if (mode === 'multiply') {
      out[index] = Math.round(out[index] * color.r / 255);
      out[index + 1] = Math.round(out[index + 1] * color.g / 255);
      out[index + 2] = Math.round(out[index + 2] * color.b / 255);
    } else {
      out[index] = color.r;
      out[index + 1] = color.g;
      out[index + 2] = color.b;
    }
  }
  return out;
}

async function writePotion(baseName, color, outputName) {
  const base = await raw(path.join(itemDir, `${baseName}.png`));
  const overlay = await raw(path.join(itemDir, 'potion_overlay.png'));
  if (overlay.width !== base.width || overlay.height !== base.height) {
    throw new Error(`potion overlay size mismatch: ${overlay.width}x${overlay.height}`);
  }
  const rgb = {
    r: parseInt(color.slice(0, 2), 16),
    g: parseInt(color.slice(2, 4), 16),
    b: parseInt(color.slice(4, 6), 16),
  };
  const tinted = tintRaw(overlay, rgb, 'multiply');
  for (let index = 0; index < tinted.length; index += 4) {
    tinted[index + 3] = overlay.data[index + 3];
  }
  const overlayImage = sharp(tinted, { raw: { width: overlay.width, height: overlay.height, channels: 4 } });
  await sharp(base.data, { raw: { width: base.width, height: base.height, channels: 4 } })
    .composite([{ input: await overlayImage.png().toBuffer(), blend: 'over' }])
    .png()
    .toFile(path.join(itemDir, `${outputName}.png`));
}

async function writeLeatherSet() {
  const slots = ['helmet', 'chestplate', 'leggings', 'boots'];
  for (const slot of slots) {
    const source = await raw(path.join(itemDir, `leather_${slot}.png`));
    await sharp(tintRaw(source, LEATHER_COLOR), {
      raw: { width: source.width, height: source.height, channels: 4 },
    }).png().toFile(path.join(itemDir, `leather_${slot}_tinted.png`));
  }
}

async function writeShieldIcon() {
  // 原版没有独立 item/shield.png：盾牌由 64×64 图集 + ShieldModel 渲染。
  // 物品栏图标也按原版 12×22 竖板比例生成，保留图集自带的灰边和木纹，不再另画尖底盾形。
  const base = await raw(path.join(entityDir, 'shield_base.png'));
  const front = await sharp(base.data, { raw: { width: base.width, height: base.height, channels: 4 } })
    .extract({ left: 1, top: 1, width: 12, height: 22 })
    .resize(18, 32, { kernel: 'nearest' })
    .png()
    .toBuffer();
  const icon = await sharp({
    create: { width: 32, height: 32, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  }).composite([{ input: front, left: 7, top: 0 }]).png().toBuffer();
  await writeFile(path.join(itemDir, 'shield.png'), icon);
}

await mkdir(itemDir, { recursive: true });
await mkdir(entityDir, { recursive: true });
for (const color of POTION_COLORS) {
  await writePotion('potion', color, `potion-${color}`);
  await writePotion('splash_potion', color, `splash_potion-${color}`);
}
await writeLeatherSet();
await writeShieldIcon();
console.log(`generated potions=${POTION_COLORS.length * 2} leather=4 shield=1`);
