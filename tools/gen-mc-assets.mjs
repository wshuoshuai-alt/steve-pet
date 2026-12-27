// 从 src/assets/mc 下的原版贴图生成内联资源表 src/shared/mc-assets.ts。
// 贴图来源为用户本机安装的《我的世界》1.20.1 客户端，脚本只做编码，不修改图像内容。
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const assetRoot = path.join(root, 'src', 'assets', 'mc');
const outFile = path.join(root, 'src', 'shared', 'mc-assets.ts');

async function walk(dir, prefix = '') {
  const entries = await readdir(dir, { withFileTypes: true });
  const result = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) result.push(...await walk(path.join(dir, entry.name), rel));
    else if (entry.name.endsWith('.png')) result.push(rel);
  }
  return result;
}

const files = await walk(assetRoot);
const groups = {
  MC_BLOCK_TEXTURES: [],
  MC_ITEM_TEXTURES: [],
  MC_GUI_TEXTURES: [],
  MC_FONT_TEXTURES: [],
  MC_SKINS: [],
};
for (const rel of files) {
  const bucket = rel.startsWith('block/') ? 'MC_BLOCK_TEXTURES'
    : rel.startsWith('item/') ? 'MC_ITEM_TEXTURES'
      : rel.startsWith('gui/') ? 'MC_GUI_TEXTURES'
        : rel.startsWith('font/') ? 'MC_FONT_TEXTURES' : 'MC_SKINS';
  const data = await readFile(path.join(assetRoot, rel));
  groups[bucket].push([rel, `data:image/png;base64,${data.toString('base64')}`]);
}

const lines = [
  '// 由 tools/gen-mc-assets.mjs 自动生成：原版贴图（来源：用户本机安装的《我的世界》客户端）',
  '// 不要手工编辑，重新运行脚本即可刷新。',
  '',
];
for (const [name, entries] of Object.entries(groups)) {
  lines.push(`export const ${name}: Record<string, string> = {`);
  for (const [key, value] of entries) lines.push(`  '${key}': '${value}',`);
  lines.push('};', '');
}
await writeFile(outFile, lines.join('\n'), 'utf8');
console.log(`generated ${outFile} (${files.length} textures)`);