import sharp from 'sharp';
import { mkdir } from 'node:fs/promises';

const groups = [
  ['wave', 'salute', 'yes', 'no', 'point', 'cheer', 'clap', 'think', 'shrug', 'facepalm'],
  ['weep', 'headbang', 'dance', 'dab', 'tpose', 'jet', 'exorcist', 'zombie', 'sit', 'heavy_punch'],
];
const OUT = 'C:/temp/emote-sheets';
await mkdir(OUT, { recursive: true });

for (const [groupIndex, names] of groups.entries()) {
  const strips = [];
  for (const name of names) {
    const input = `C:/temp/emote-frames/${name}-strip.png`;
    const meta = await sharp(input).metadata();
    strips.push({ input, width: meta.width, height: meta.height });
  }
  const pad = 14;
  const gap = 8;
  const width = Math.max(...strips.map((s) => s.width)) + pad * 2;
  const height = pad * 2 + strips.reduce((sum, s) => sum + s.height, 0) + gap * (strips.length - 1);
  let y = pad;
  const composite = [];
  for (const strip of strips) {
    composite.push({ input: strip.input, left: pad + Math.round((width - pad * 2 - strip.width) / 2), top: y });
    y += strip.height + gap;
  }
  const output = `${OUT}/actions-${groupIndex + 1}.png`;
  await sharp({ create: { width, height, channels: 3, background: '#1b1b1f' } })
    .composite(composite)
    .png()
    .toFile(output);
  console.log(output, width, height);
}
