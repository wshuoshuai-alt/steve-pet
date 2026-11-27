// 清理可再生构建产物。默认只删 .webpack/.build/out/release；加 --all 连 qa 截图与 release 一起清。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const targets = ['.webpack', '.build', 'out', 'release'];
const all = process.argv.includes('--all');

for (const relative of targets) {
  const absolute = path.join(root, relative);
  if (!fs.existsSync(absolute)) continue;
  fs.rmSync(absolute, { recursive: true, force: true });
  console.log(`removed ${relative}`);
}

if (all) {
  const shots = path.join(root, 'qa', 'pet-shots');
  if (fs.existsSync(shots)) {
    fs.rmSync(shots, { recursive: true, force: true });
    console.log('removed qa/pet-shots');
  }
}
console.log('clean done');
