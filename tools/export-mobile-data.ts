// 把桌面端的小屋素材导出给手机端（steve-pet-mobile）：物品目录、互动项、2D 帧、像素图标。
// 用法：npx tsx tools/export-mobile-data.ts [输出目录，默认 ../steve-pet-mobile]
import { copyFile, mkdir, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import spec from '../pet-spec.json';
import { CAT_VARIANTS, CREATIVE_CATEGORIES, ITEM_CATALOG, catVariantLabel } from '../src/shared/mc-catalog';
import { MC_BLOCK_TEXTURES, MC_ITEM_TEXTURES, MC_SKINS } from '../src/shared/mc-assets';

const outRoot = path.resolve(process.argv[2] ?? path.join(process.cwd(), '..', 'steve-pet-mobile'));
const desktopRoot = process.cwd();
const petSrc = path.join(desktopRoot, 'src', 'assets', 'pet');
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

  // 4) 2D 帧：拷到 assets/pet，并按前缀分组
  const petFiles = (await readdir(petSrc)).filter((name) => name.endsWith('.png'));
  const frames: Record<string, string[]> = {};
  for (const name of petFiles) {
    await copyFile(path.join(petSrc, name), path.join(petOut, name));
    const group = name.replace(/-\d+\.png$/, '');
    (frames[group] ??= []).push(`assets/pet/${name}`);
  }
  for (const group of Object.keys(frames)) frames[group]!.sort();

  await writeFile(
    path.join(dataOut, 'meta.json'),
    JSON.stringify({
      appVersion: spec.app.version,
      petName: spec.character.displayName,
      catVariants,
      frames,
    }, null, 2),
    'utf8',
  );

  console.log(`exported ${items.length} items, ${written.size} icons, ${petFiles.length} pet frames -> ${outRoot}`);
}

void main();