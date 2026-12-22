// 把桌面端的小屋素材导出给手机端（steve-pet-mobile）：物品目录、互动项、史蒂夫动画帧、像素图标。
// 动画帧来源是 tools/render-mobile-frames.mjs 用桌面 3D 模型离屏渲染的 tools/mobile-frames（不再是旧 src/assets/pet 2D 精灵）。
// 用法：node tools/render-mobile-frames.mjs && npx tsx tools/export-mobile-data.ts [输出目录，默认 ../steve-pet-mobile]
import { copyFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import spec from '../pet-spec.json';
import { CAT_VARIANTS, CREATIVE_CATEGORIES, ITEM_CATALOG, catVariantLabel } from '../src/shared/mc-catalog';
import { MC_BLOCK_TEXTURES, MC_ITEM_TEXTURES, MC_SKINS } from '../src/shared/mc-assets';

const outRoot = path.resolve(process.argv[2] ?? path.join(process.cwd(), '..', 'steve-pet-mobile'));
const desktopRoot = process.cwd();
const petSrc = path.join(desktopRoot, 'tools', 'mobile-frames');
const petOut = path.join(outRoot, 'assets', 'pet');
const dataOut = path.join(outRoot, 'assets', 'data');
const iconOut = path.join(outRoot, 'assets', 'mc', 'icons');

function safeName(texture: string): string {
  return texture.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '') + '.png';
}

function decodeDataUrl(dataUrl: string): Buffer | null {
  const match = /^data:image\/png;base64,(.+)$/.exec(dataUrl);
  return match ? Buffer.from(match[1]!, 'base64') : null;
}

async function main(): Promise<void> {
  await mkdir(petOut, { recursive: true });
  await mkdir(dataOut, { recursive: true });
  await mkdir(iconOut, { recursive: true });

  const written = new Map<string, string>();
  async function exportTexture(texture: string): Promise<string | undefined> {
    const key = `${texture}.png`;
    const dataUrl = MC_ITEM_TEXTURES[key] ?? MC_BLOCK_TEXTURES[key] ?? MC_SKINS[key];
    if (!dataUrl) return undefined;
    const fileName = safeName(texture);
    if (!written.has(fileName)) {
      const buffer = decodeDataUrl(dataUrl);
      if (!buffer) return undefined;
      await writeFile(path.join(iconOut, fileName), buffer);
      written.set(fileName, `assets/mc/icons/${fileName}`);
    }
    return written.get(fileName);
  }

  // 1) 物品目录（含手机端需要的图标路径、食物/护甲/药水数值）
  const items = [];
  for (const def of Object.values(ITEM_CATALOG)) {
    const icon = await exportTexture(def.texture);
    items.push({
      id: def.id,
      name: def.name,
      category: def.category,
      kind: def.kind,
      maxStack: def.maxStack,
      icon: icon ?? null,
      ...(def.food ? { food: def.food } : {}),
      ...(def.armor ? { armor: def.armor } : {}),
      ...(def.potion ? { potion: def.potion } : {}),
      ...(def.tool ? { tool: def.tool } : {}),
      ...(def.spawnEgg ? { spawnEgg: def.spawnEgg } : {}),
      ...(def.glint ? { glint: true } : {}),
    });
  }
  await writeFile(path.join(dataOut, 'items.json'), JSON.stringify({ categories: CREATIVE_CATEGORIES, items }, null, 2), 'utf8');

  // 2) 互动项（摸头 / 喂苹果 等）
  await writeFile(
    path.join(dataOut, 'interactions.json'),
    JSON.stringify({ interactions: spec.experience.interactions }, null, 2),
    'utf8',
  );

  // 3) 猫的变体中文名
  const catVariants = CAT_VARIANTS.map((variant) => ({ id: variant, label: catVariantLabel(variant) }));

  // 4) 史蒂夫动画帧：来自 3D 模型离屏渲染产物 tools/mobile-frames，按状态分组并带上桌面规格的帧时长/循环规则
  interface ManifestState { frames: string[]; frameDurationMs: number; loop: boolean }
  let manifest: { states: Record<string, ManifestState> };
  try {
    manifest = JSON.parse(await readFile(path.join(petSrc, 'manifest.json'), 'utf8')) as { states: Record<string, ManifestState> };
  } catch {
    throw new Error('缺少 tools/mobile-frames/manifest.json，请先运行 node tools/render-mobile-frames.mjs');
  }
  for (const old of await readdir(petOut)) {
    if (old.endsWith('.png')) await rm(path.join(petOut, old), { force: true });
  }
  const frames: Record<string, string[]> = {};
  const motion: Record<string, { frameDurationMs: number; loop: boolean }> = {};
  let frameCount = 0;
  for (const [stateId, state] of Object.entries(manifest.states)) {
    const list: string[] = [];
    for (const name of state.frames) {
      await copyFile(path.join(petSrc, name), path.join(petOut, name));
      list.push(`assets/pet/${name}`);
      frameCount += 1;
    }
    frames[stateId] = list;
    motion[stateId] = { frameDurationMs: state.frameDurationMs, loop: state.loop };
  }

  await writeFile(
    path.join(dataOut, 'meta.json'),
    JSON.stringify({
      appVersion: spec.app.version,
      petName: spec.character.displayName,
      catVariants,
      frames,
      motion,
    }, null, 2),
    'utf8',
  );

  console.log(`exported ${items.length} items, ${written.size} icons, ${frameCount} pet frames (3D rendered, ${Object.keys(motion).length} states) -> ${outRoot}`);
}

void main();