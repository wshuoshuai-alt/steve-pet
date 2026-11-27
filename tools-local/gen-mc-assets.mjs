// 把从本机《我的世界》客户端里取出的原版贴图打包成 TS 模块，
// 这样主进程（方块窗口）和渲染进程（3D 角色 / 小屋界面）都能直接用，不依赖运行时文件路径。
import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve('.');
const sourceDir = path.join(root, 'src', 'assets', 'mc');
const target = path.join(root, 'src', 'shared', 'mc-assets.ts');

async function walk(dir, prefix = '') {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) files.push(...await walk(path.join(dir, entry.name), rel));
    else if (entry.name.endsWith('.png')) files.push(rel);
  }
  return files;
}

const files = await walk(sourceDir);
const sections = { texture: [], item: [], gui: [], font: [], skin: [] };
for (const file of files) {
  const bytes = await readFile(path.join(sourceDir, file));
  const base64 = bytes.toString('base64');
  const entry = `  '${file}': 'data:image/png;base64,${base64}',`;
  if (file.startsWith('block/')) sections.texture.push(entry);
  else if (file.startsWith('item/')) sections.item.push(entry);
  else if (file.startsWith('font/')) sections.font.push(entry);
  else if (file.startsWith('gui/')) sections.gui.push(entry);
  else sections.skin.push(entry);
}

const body = `// 由 tools-local/gen-mc-assets.mjs 自动生成：原版贴图（来源：用户本机安装的《我的世界》客户端）
// 不要手工编辑，重新运行脚本即可刷新。

export const MC_BLOCK_TEXTURES: Record<string, string> = {
${sections.texture.join('\n')}
};

export const MC_ITEM_TEXTURES: Record<string, string> = {
${sections.item.join('\n')}
};

export const MC_GUI_TEXTURES: Record<string, string> = {
${sections.gui.join('\n')}
};

export const MC_FONT_TEXTURES: Record<string, string> = {
${sections.font.join('\n')}
};

export const MC_SKINS: Record<string, string> = {
${sections.skin.join('\n')}
};
`;
await writeFile(target, body, 'utf8');
console.log(`written ${target} (${files.length} textures, ${Buffer.byteLength(body) / 1024} KB)`);
