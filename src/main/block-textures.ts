// 方块材质：直接使用本机《我的世界》客户端里的原版 16×16 方块贴图
// （由 tools-local/extract-mc-assets.ps1 从用户自己的客户端取出，再由 gen-mc-assets.mjs 内联进工程），
// 不再由代码绘制图案。

import { MC_BLOCK_TEXTURES } from '../shared/mc-assets';

export type BlockKind =
  | 'grass' | 'dirt' | 'coarse_dirt' | 'stone' | 'cobblestone' | 'gravel' | 'sand' | 'sandstone'
  | 'oak_planks' | 'oak_log' | 'oak_leaves' | 'birch_planks' | 'bookshelf' | 'crafting_table'
  | 'bricks' | 'mossy_cobblestone' | 'snow'
  | 'coal_ore' | 'iron_ore' | 'copper_ore' | 'gold_ore' | 'diamond_ore' | 'emerald_ore'
  | 'lapis_ore' | 'redstone_ore'
  | 'quartz' | 'deepslate' | 'tuff' | 'glowstone' | 'obsidian' | 'netherrack' | 'bedrock'
  | 'iron_block' | 'gold_block' | 'diamond_block';

// 常见块多、矿脉和稀有块少，跟真的在《我的世界》里挖到的东西频率接近。
const KIND_POOL: BlockKind[] = [
  'grass', 'grass', 'grass', 'dirt', 'dirt', 'coarse_dirt', 'stone', 'stone', 'stone',
  'cobblestone', 'cobblestone', 'gravel', 'sand', 'sand', 'sandstone',
  'oak_planks', 'oak_planks', 'oak_log', 'oak_log', 'oak_leaves', 'oak_leaves',
  'birch_planks', 'bookshelf', 'crafting_table', 'bricks', 'mossy_cobblestone',
  'snow', 'deepslate', 'tuff', 'quartz',
  'coal_ore', 'coal_ore', 'iron_ore', 'iron_ore', 'copper_ore', 'gold_ore',
  'diamond_ore', 'emerald_ore', 'lapis_ore', 'redstone_ore',
  'glowstone', 'obsidian', 'netherrack', 'bedrock',
  'iron_block', 'gold_block', 'diamond_block',
];

export const BLOCK_KINDS: BlockKind[] = KIND_POOL.filter((kind, index) => KIND_POOL.indexOf(kind) === index);

export function isBlockKind(value: unknown): value is BlockKind {
  return typeof value === 'string' && BLOCK_KINDS.includes(value as BlockKind);
}

// 每种方块对应的原版贴图文件（assets/minecraft/textures/block/*.png）
const TEXTURE_FILES: Record<BlockKind, string> = {
  grass: 'block/grass_block_side.png',
  dirt: 'block/dirt.png',
  coarse_dirt: 'block/coarse_dirt.png',
  stone: 'block/stone.png',
  cobblestone: 'block/cobblestone.png',
  gravel: 'block/gravel.png',
  sand: 'block/sand.png',
  sandstone: 'block/sandstone.png',
  oak_planks: 'block/oak_planks.png',
  oak_log: 'block/oak_log.png',
  oak_leaves: 'block/oak_leaves.png',
  birch_planks: 'block/birch_planks.png',
  bookshelf: 'block/bookshelf.png',
  crafting_table: 'block/crafting_table_top.png',
  bricks: 'block/bricks.png',
  mossy_cobblestone: 'block/mossy_cobblestone.png',
  snow: 'block/snow.png',
  coal_ore: 'block/coal_ore.png',
  iron_ore: 'block/iron_ore.png',
  copper_ore: 'block/copper_ore.png',
  gold_ore: 'block/gold_ore.png',
  diamond_ore: 'block/diamond_ore.png',
  emerald_ore: 'block/emerald_ore.png',
  lapis_ore: 'block/lapis_ore.png',
  redstone_ore: 'block/redstone_ore.png',
  // 客户端没有单张 quartz_block.png，石英方块本来就用侧面贴图，这里取原版 quartz_block_side
  quartz: 'block/quartz_block_side.png',
  deepslate: 'block/deepslate.png',
  tuff: 'block/tuff.png',
  glowstone: 'block/glowstone.png',
  obsidian: 'block/obsidian.png',
  netherrack: 'block/netherrack.png',
  bedrock: 'block/bedrock.png',
  iron_block: 'block/iron_block.png',
  gold_block: 'block/gold_block.png',
  diamond_block: 'block/diamond_block.png',
};

export function textureFor(kind: BlockKind): string {
  return MC_BLOCK_TEXTURES[TEXTURE_FILES[kind]] ?? MC_BLOCK_TEXTURES['block/stone.png']!;
}

export function pickKind(): BlockKind {
  return KIND_POOL[Math.floor(Math.random() * KIND_POOL.length)] ?? 'grass';
}

// 方块外观：原版 16×16 贴图铺满窗口，用像素化缩放保持硬边，再叠一圈原版物品栏那种内阴影。
export function blockMarkup(kind: BlockKind, _id: string): string {
  const url = textureFor(kind);
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
html,body{margin:0;padding:0;width:100%;height:100%;background:transparent;overflow:hidden;-webkit-user-select:none;user-select:none;cursor:default;}
.face{position:absolute;left:4px;top:4px;right:4px;bottom:4px;background-image:url("${url}");background-size:100% 100%;image-rendering:pixelated;image-rendering:crisp-edges;
box-shadow:inset 0 0 0 1px rgba(0,0,0,.55), inset 2px 2px 0 rgba(255,255,255,.22), inset -2px -2px 0 rgba(0,0,0,.32), 0 2px 6px rgba(0,0,0,.45);}
</style></head><body><div class="face"></div></body></html>`;
}
