// 把桌面端 model3d.ts（含 three / mc-assets / mc-catalog / quarkEmotes）打成一个自包含 HTML，
// 供手机端 WebView 离屏实时渲染史蒂夫（手持物、盔甲、办公只留头、全部表情动作与桌面完全一致）。
// 用法（在 steve-pet 目录下）：node tools/build-mobile-renderer.mjs
// 输出：../steve-pet-mobile/assets/renderer/steve_renderer.html（单文件，素材全部内联为 data URL）
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const here = path.dirname(fileURLToPath(import.meta.url));
const desktopRoot = path.resolve(here, '..');
const mobileRoot = path.resolve(desktopRoot, '../steve-pet-mobile');
const outDir = path.join(mobileRoot, 'assets', 'renderer');
const outFile = path.join(outDir, 'steve_renderer.html');

function escapeScript(source) {
  return source.replace(/<\/script/gi, '<\\/script');
}

async function main() {
  const result = await esbuild.build({
    entryPoints: [path.join(desktopRoot, 'src/renderer/pet/model3d.ts')],
    bundle: true,
    format: 'iife',
    globalName: 'PetModelBundle',
    minify: true,
    write: false,
    target: ['es2020'],
    legalComments: 'none',
    logLevel: 'warning',
  });
  const bundle = escapeScript(result.outputFiles[0].text);
  const template = await readFile(path.join(here, 'mobile-renderer', 'index.html'), 'utf8');
  const boot = escapeScript(await readFile(path.join(here, 'mobile-renderer', 'boot.js'), 'utf8'));
  const html = template
    .replace('/*__BUNDLE__*/', () => bundle)
    .replace('/*__BOOT__*/', () => boot);
  await mkdir(outDir, { recursive: true });
  await writeFile(outFile, html, 'utf8');
  console.log(`mobile renderer: ${(Buffer.byteLength(html, 'utf8') / 1024).toFixed(0)} KB -> ${outFile}`);
}

main().catch((error) => { console.error(error); process.exit(1); });