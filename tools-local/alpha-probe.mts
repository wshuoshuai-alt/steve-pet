import sharp from 'sharp';

const target = process.argv[2] ?? '../source-assets/incoming-test/t.png';
const meta = await sharp(target).metadata();
const raw = await sharp(target).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const { data, info } = raw;
let minAlpha = 255;
let transparent = 0;
for (let index = 3; index < data.length; index += 4) {
  const alpha = data[index] ?? 255;
  if (alpha < minAlpha) minAlpha = alpha;
  if (alpha === 0) transparent += 1;
}
console.log(JSON.stringify({
  format: meta.format,
  hasAlpha: meta.hasAlpha,
  width: meta.width,
  height: meta.height,
  minAlpha,
  transparentRatio: Number((transparent / (info.width * info.height)).toFixed(3)),
}));
