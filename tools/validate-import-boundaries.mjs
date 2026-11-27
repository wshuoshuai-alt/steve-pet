// 分层边界：shared 不能依赖 electron/main/renderer；main 不能依赖 renderer；renderer 不能依赖 main；preload 不能依赖 main。
// 只做静态 import/动态 import 的路径检查，不解析别名（本项目全部用相对路径）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcRoot = path.join(root, 'src');

function walk(directory) {
  const files = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...walk(absolute));
    else if (/\.(ts|tsx)$/.test(entry.name)) files.push(absolute);
  }
  return files;
}

function layerOf(relative) {
  if (relative.startsWith('shared/')) return 'shared';
  if (relative.startsWith('main/') || relative === 'main.ts') return 'main';
  if (relative.startsWith('renderer/')) return 'renderer';
  if (relative === 'preload.ts') return 'preload';
  return 'other';
}

const importPattern = /(?:from\s+|import\s*\(\s*)['"]([^'"]+)['"]/g;
const violations = [];

for (const absolute of walk(srcRoot)) {
  const relative = path.relative(srcRoot, absolute).replaceAll(path.sep, '/');
  const layer = layerOf(relative);
  const text = fs.readFileSync(absolute, 'utf8');
  for (const match of text.matchAll(importPattern)) {
    const specifier = match[1];
    if (!specifier.startsWith('.')) continue;
    const target = path.relative(srcRoot, path.resolve(path.dirname(absolute), specifier)).replaceAll(path.sep, '/');
    const targetLayer = layerOf(target.replace(/\.(ts|tsx)$/, ''));
    const bad =
      (layer === 'shared' && ['main', 'renderer', 'preload'].includes(targetLayer)) ||
      (layer === 'main' && targetLayer === 'renderer') ||
      (layer === 'renderer' && targetLayer === 'main') ||
      (layer === 'preload' && targetLayer === 'main');
    if (bad) violations.push(`${relative} → ${target}`);
  }
}

if (violations.length) {
  console.error('Import boundary failed:');
  for (const violation of violations) console.error(`  - ${violation}`);
  process.exit(1);
}
console.log('Import boundaries: PASS');
