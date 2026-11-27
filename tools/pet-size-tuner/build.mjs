// 打包宠物尺寸调节器：esbuild 把 tuner.ts（连同真实的 geo-rig / tuned-poses / 贴图）打成单文件，
// 再塞进 index.html，输出一个双击就能开的 HTML。
import { build } from 'esbuild';
import fs from 'node:fs/promises';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname).replace(/^\/(\w:)/, '$1');
const outDir = path.join(here, 'dist');
await fs.mkdir(outDir, { recursive: true });

const result = await build({
  entryPoints: [path.join(here, 'tuner.ts')],
  bundle: true,
  write: false,
  format: 'iife',
  target: 'es2020',
  loader: { '.png': 'dataurl' },
  logLevel: 'warning',
});
const js = result.outputFiles[0].text;

const template = await fs.readFile(path.join(here, 'index.html'), 'utf8');
const html = template.replace('/*__BUNDLE__*/', () => js);

const localOut = path.join(outDir, 'index.html');
await fs.writeFile(localOut, html, 'utf8');
console.log(`built ${localOut} (${Math.round(Buffer.byteLength(html) / 1024)} KB)`);

// 顺手投一份到主项目目录，用户直接双击。
const projectOut = 'C:/Users/wangshuoshuai/Doubao/chats/2026-11-17/new-chat/宠物尺寸调节器.html';
await fs.writeFile(projectOut, html, 'utf8');
console.log(`copied ${projectOut}`);
