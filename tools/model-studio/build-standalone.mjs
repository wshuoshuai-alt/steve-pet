// 把 index.html + 各 ES 模块打包成可直接双击的单文件 model-studio-standalone.html。
// 依赖 esbuild（仅构建时需要；生成后的单文件零依赖）。
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const dir = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
let esbuild;
try { esbuild = require('esbuild'); }
catch (e) { throw new Error('找不到 esbuild。请在 steve-pet 项目根目录安装依赖后重试。'); }

const html = readFileSync(path.join(dir, 'index.html'), 'utf8');
const m = html.match(/<script type="module">([\s\S]*?)<\/script>/);
if (!m) throw new Error('index.html 中找不到 <script type="module">');

// 入口必须放在源目录，否则相对 import（./three.module.js 等）解析不到
const entry = path.join(dir, '.__build_entry.js');
const outfile = path.join(dir, '.__build_bundle.js');
writeFileSync(entry, m[1]);
try {
  esbuild.buildSync({
    entryPoints: [entry],
    bundle: true,
    format: 'iife',
    outfile,
    logLevel: 'warning',
    absWorkingDir: dir,
  });
  let bundle = readFileSync(outfile, 'utf8').replace(/<\/script/gi, '<\\/script');
  const out = html.replace(/<script type="module">[\s\S]*?<\/script>/, '<script>\n' + bundle + '\n</script>');
  const target = path.join(dir, 'model-studio-standalone.html');
  writeFileSync(target, out);
  console.log('已生成 ' + target + '（' + Buffer.byteLength(out) + ' 字节），可直接双击打开。');
} finally {
  rmSync(entry, { force: true });
  rmSync(outfile, { force: true });
}
