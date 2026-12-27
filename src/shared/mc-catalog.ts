// 原版物品/方块清单：所有贴图路径都指向 src/assets/mc 下由本机客户端抽取的原图。
// 这里只记录方块面、掉落、食物/药水/护甲数值和创造背包分类，不包含任何手绘素材。

export type ToolKind = 'pickaxe' | 'axe' | 'shovel' | 'hoe' | 'sword' | 'none';
export type ArmorSlot = 'head' | 'chest' | 'legs' | 'feet';
// 创造背包 10 个分类对齐 Java 原版顺序与命名；药水并入「食物与饮品」，工作方块归「功能方块」。
export type CreativeCategory =
  | 'building' | 'colored' | 'nature' | 'functional' | 'redstone'
  | 'tools' | 'combat' | 'food' | 'ingredients' | 'spawn_eggs';
export type BlockShape = 'stairs' | 'slab' | 'fence' | 'door';
export type WorkBlockKind = 'crafting_table' | 'furnace' | 'anvil' | 'enchanting_table' | 'bookshelf' | 'brewing_stand' | 'loom' | 'campfire';
export type PetSpecies = 'wolf' | 'cat' | 'cow' | 'sheep' | 'chicken' | 'pig';
export type LivestockSpecies = 'cow' | 'sheep' | 'chicken' | 'pig';
export const LIVESTOCK_SPECIES: readonly LivestockSpecies[] = ['cow', 'sheep', 'chicken', 'pig'];
export function isLivestockSpecies(species: PetSpecies): species is LivestockSpecies {
  return species === 'cow' || species === 'sheep' || species === 'chicken' || species === 'pig';
}
export const PET_SPECIES_LABELS: Record<PetSpecies, string> = {
  wolf: '狼', cat: '猫', cow: '牛', sheep: '羊', chicken: '鸡', pig: '猪',
};
export type PetMood = 'happy' | 'neutral' | 'hungry' | 'sleepy';

/** Java 原版 11 种猫。all_black 和 black 是两套原版纹理，游戏里视觉也有区别。 */
export const CAT_VARIANTS = [
  'tabby',
  'black',
  'red',
  'siamese',
  'british_shorthair',
  'calico',
  'persian',
  'ragdoll',
  'white',
  'jellie',
  'all_black',
] as const;
export type CatVariant = typeof CAT_VARIANTS[number];
export const DEFAULT_CAT_VARIANT: CatVariant = 'red';

export const CAT_VARIANT_LABELS: Record<CatVariant, string> = {
  tabby: '虎斑猫',
  black: '黑猫',
  red: '橘猫',
  siamese: '暹罗猫',
  british_shorthair: '英国短毛猫',
  calico: '三花猫',
  persian: '波斯猫',
  ragdoll: '布偶猫',
  white: '白猫',
  jellie: 'Jellie 猫',
  all_black: '全黑猫',
};

export function isCatVariant(value: unknown): value is CatVariant {
  return typeof value === 'string' && (CAT_VARIANTS as readonly string[]).includes(value);
}

export function catVariantLabel(variant: CatVariant | undefined): string {
  return CAT_VARIANT_LABELS[variant ?? DEFAULT_CAT_VARIANT];
}

/** 品种对应的原版实体纹理路径（和 MC_SKINS 的 key 一致）。 */
export function catVariantTexture(variant: CatVariant | undefined): string {
  return `entity/cat/${variant ?? DEFAULT_CAT_VARIANT}.png`;
}

/** 生成蛋随机品种：只在 cat 上调用。 */
export function randomCatVariant(random = Math.random): CatVariant {
  return CAT_VARIANTS[Math.min(CAT_VARIANTS.length - 1, Math.floor(random() * CAT_VARIANTS.length))]!;
}

/** 宠物卡片/提示里用的短称呼；有自定义名字时优先用名字。 */
export function petSpeciesLabel(species: PetSpecies, variant?: CatVariant): string {
  if (species === 'wolf') return '狼';
  if (species === 'cat') return catVariantLabel(variant);
  return PET_SPECIES_LABELS[species];
}

/** 宠物完整状态。与 pet-ai.ts 的 PetBrain 字段一致，跨进程传输用这个结构。 */
export interface PetState {
  species: PetSpecies;
  /** 猫的原版品种；狼忽略。旧存档没有这个字段时按橘猫处理。 */
  variant?: CatVariant;
  /** 每只猫狗独立的显示名；未命名时 UI 回退成“小狼 / 小猫”。 */
  name?: string;
  tame: boolean;
  sitting: boolean;
  mood: PetMood;
  health: number;
  hunger: number;
  /** 亲密度 0-100（陌生/熟悉/亲近/亲密/挚爱五段）。 */
  affinity: number;
  /** 跟随开关：开=站立时跟着史蒂夫走；关=站立时在原地附近游荡。坐姿不受影响。 */
  followEnabled?: boolean;
  facing: 1 | -1;
  /** 是否叼着礼物 / 互动中，供渲染层选择姿态。 */
  activity?: 'idle' | 'eat' | 'happy';
  activityUntil?: number;
  /** 正在 pet 窗口前景层演出：世界层必须隐藏，避免同一只出现两次。 */
  interaction?: 'feed' | 'pet' | 'carry';
  /** 当前待机小动作与结束时间；渲染层据此切姿态。 */
  idleAction?: 'shake' | 'look' | 'tailswing';
  idleUntil?: number;
  /** 上一步的起点格与起步时间：渲染层把格子跳步补成连续移动，走路不再一格一格。 */
  moveFromCol?: number;
  moveFromRow?: number;
  moveStartedAt?: number;
  /** 牛/羊/鸡/猪的幼崽标记；成年后省略。幼崽体型更小，不能繁殖。 */
  baby?: boolean;
  /** 幼崽成年的时间戳（ms）。 */
  growAt?: number;
  /** 喂过繁殖饲料后的心动期截止时间（ms）：两只同种成年牲畜同时心动就生一只幼崽。 */
  inLoveUntil?: number;
  /** 繁殖冷却结束时间（ms）。 */
  breedReadyAt?: number;
}

export interface BlockDef {
  id: string;
  name: string;
  category: CreativeCategory;
  top: string;
  side: string;
  bottom: string;
  hardness: number;
  blastResistance: number;
  tool: ToolKind;
  flammable?: boolean;
  transparent?: boolean;
  noParticleTexture?: boolean;
  /** 非整格形状：只影响渲染、占位高度和菜单文案，不改变网格坐标。 */
  shape?: BlockShape;
  /** 门的上半格与下半格贴图。 */
  doorTop?: string;
  doorBottom?: string;
  /** 两格高对象：门。 */
  heightCells?: number;
  /** 工作方块：靠近后菜单会出现对应工作。 */
  work?: WorkBlockKind;
  /** 耕地：泥土/草方块用锄头开垦得到，不作为创造物品出现。 */
  farmland?: boolean;
  /** 下界传送门方块：不可挖掘、不可放入背包，拆掉黑曜石框后自动熄灭。 */
  portal?: boolean;
  hiddenFromCreative?: boolean;
}

export interface CropState {
  kind: 'wheat' | 'carrots' | 'potatoes' | 'beetroots';
  stage: number;
  maxStage: number;
  plantedAt: number;
  nextGrowthAt: number;
}

export interface EffectSpec {
  id: string;
  name: string;
  durationSec: number;
  amplifier: number;
  /** 瞬间效果不应进入持续效果列表 */
  instant?: 'heal' | 'harm';
  icon: string;
}

export interface FoodDef {
  hunger: number;
  saturation: number;
  alwaysEdible?: boolean;
  effects?: Array<{ id: string; durationSec: number; amplifier: number }>;
}

export interface PotionDef {
  effects: Array<{ id: string; durationSec: number; amplifier: number }>;
  color: string;
  splash?: boolean;
}

export interface ArmorDef {
  slot: ArmorSlot;
  points: number;
  toughness: number;
  layer: 'leather' | 'chainmail' | 'iron' | 'gold' | 'diamond' | 'netherite' | 'turtle';
}

export interface ItemDef {
  id: string;
  name: string;
  category: CreativeCategory;
  texture: string;
  maxStack: number;
  kind: 'block' | 'tool' | 'food' | 'potion' | 'armor' | 'bucket' | 'tnt' | 'bed' | 'misc' | 'weapon' | 'spawn_egg';
  /** 生成蛋：右键放置时生成对应野生宠物。 */
  spawnEgg?: PetSpecies;
  block?: string;
  tool?: { kind: ToolKind; tier: number };
  food?: FoodDef;
  potion?: PotionDef;
  armor?: ArmorDef;
  glint?: boolean;
  bucket?: 'empty' | 'water' | 'lava' | 'milk';
  clearEffects?: boolean;
  /** 盾牌：使用独立的三维盾面模型，而不是普通平面物品卡。 */
  shield?: boolean;
  /** 种子/作物种植：对应作物种类。 */
  seed?: CropState['kind'];
}

export interface ItemStack {
  id: string;
  count: number;
}

export interface SurvivalEffect {
  id: string;
  name: string;
  amplifier: number;
  endsAt: string;
  icon: string;
}

export interface SurvivalSnapshot {
  health: number;
  maxHealth: number;
  absorption: number;
  hunger: number;
  saturation: number;
  exhaustion: number;
  air: number;
  maxAir: number;
  armorPoints: number;
  armorToughness: number;
  effects: SurvivalEffect[];
  dead: boolean;
  inWater: boolean;
  inLava: boolean;
  onFire: boolean;
  respawnAt?: string;
}

export interface InventorySnapshot {
  main: Array<ItemStack | null>;
  armor: Array<ItemStack | null>;
  offhand: ItemStack | null;
  selected: number;
  version: number;
}

export interface EquipmentSnapshot {
  mainHand: ItemStack | null;
  offhand: ItemStack | null;
  armor: Array<ItemStack | null>;
  selected: number;
}

export type WorldObjectKind = 'block' | 'tnt' | 'fluid' | 'bed' | 'item' | 'pet';

/**
 * 世界物体所在层级。
 * desktop = 只在没被别的软件窗口盖住的桌面上出现；
 * top = 浮在所有窗口之上。默认 desktop。
 */
export type ObjectLayer = 'desktop' | 'top';

export interface WorldObject {
  id: string;
  kind: WorldObjectKind;
  x: number;
  y: number;
  size: number;
  layer?: ObjectLayer;
  block?: string;
  item?: string;
  count?: number;
  fluid?: 'water' | 'lava';
  source?: boolean;
  level?: number;
  originId?: string;
  distance?: number;
  fuseEndsAt?: number;
  primedAt?: number;
  ignitedBy?: string;
  burningAt?: number;
  originX?: number;
  originY?: number;
  shape?: BlockShape;
  facing?: 1 | -1;
  open?: boolean;
  heightCells?: number;
  wet?: boolean;
  crop?: CropState;
  /** 宠物对象：kind === 'pet' 时必填。位置在 col/row，朝向在 facing。 */
  pet?: PetState;
}

export interface WorldSelection {
  centerCol: number;
  centerRow: number;
  anchorCol: number;
  anchorRow: number;
  columns: number;
  rows: number;
  mode: 'normal' | 'precision';
  visible: boolean;
}

export interface StoredPet {
  id: string;
  pet: PetState;
  layer?: ObjectLayer;
}

export interface WorldSnapshot {
  width: number;
  height: number;
  originX: number;
  originY: number;
  cell: number;
  objects: WorldObject[];
  /** 已收回背包的猫狗（不在世界层渲染，但保留完整状态）。 */
  storedPets?: StoredPet[];
  version: number;
  selection?: WorldSelection | null;
}

export interface WorldHit {
  id: string;
  kind: WorldObjectKind;
  primed?: boolean;
}

export interface WorldEvent {
  type: 'explode' | 'fire' | 'splash' | 'fluid' | 'mine' | 'place' | 'tnt-prime' | 'damage' | 'grow' | 'work';
  x: number;
  y: number;
  power?: number;
  underwater?: boolean;
  source?: string;
}

const B = (
  id: string,
  name: string,
  category: CreativeCategory,
  top: string,
  side: string,
  bottom: string,
  hardness: number,
  blastResistance: number,
  tool: ToolKind,
  extra: Partial<BlockDef> = {},
): BlockDef => ({
  id, name, category, top: `block/${top}`, side: `block/${side}`, bottom: `block/${bottom}`,
  hardness, blastResistance, tool, ...extra,
});

export const BLOCK_DEFS: BlockDef[] = [
  B('grass_block', '草方块', 'nature', 'grass_block_top_tinted', 'grass_block_side', 'dirt', 0.6, 0.6, 'shovel'),
  B('dirt', '泥土', 'nature', 'dirt', 'dirt', 'dirt', 0.5, 0.5, 'shovel'),
  B('coarse_dirt', '粗泥土', 'nature', 'coarse_dirt', 'coarse_dirt', 'dirt', 0.5, 0.5, 'shovel'),
  B('stone', '石头', 'building', 'stone', 'stone', 'stone', 1.5, 6, 'pickaxe'),
  B('cobblestone', '圆石', 'building', 'cobblestone', 'cobblestone', 'cobblestone', 2, 6, 'pickaxe'),
  B('mossy_cobblestone', '苔石', 'building', 'mossy_cobblestone', 'mossy_cobblestone', 'mossy_cobblestone', 2, 6, 'pickaxe'),
  B('stone_bricks', '石砖', 'building', 'stone_bricks', 'stone_bricks', 'stone_bricks', 1.5, 6, 'pickaxe'),
  B('cracked_stone_bricks', '裂纹石砖', 'building', 'cracked_stone_bricks', 'cracked_stone_bricks', 'cracked_stone_bricks', 1.5, 6, 'pickaxe'),
  B('mossy_stone_bricks', '苔石砖', 'building', 'mossy_stone_bricks', 'mossy_stone_bricks', 'mossy_stone_bricks', 1.5, 6, 'pickaxe'),
  B('chiseled_stone_bricks', '錾制石砖', 'building', 'chiseled_stone_bricks', 'chiseled_stone_bricks', 'chiseled_stone_bricks', 1.5, 6, 'pickaxe'),
  B('bricks', '砖块', 'building', 'bricks', 'bricks', 'bricks', 2, 6, 'pickaxe'),
  B('sand', '沙子', 'nature', 'sand', 'sand', 'sand', 0.5, 0.5, 'shovel'),
  B('red_sand', '红沙', 'nature', 'red_sand', 'red_sand', 'red_sand', 0.5, 0.5, 'shovel'),
  B('sandstone', '砂岩', 'building', 'sandstone_top', 'sandstone', 'sandstone_bottom', 0.8, 0.8, 'pickaxe'),
  B('red_sandstone', '红砂岩', 'building', 'red_sandstone_top', 'red_sandstone', 'red_sandstone_bottom', 0.8, 0.8, 'pickaxe'),
  B('gravel', '沙砾', 'nature', 'gravel', 'gravel', 'gravel', 0.6, 0.6, 'shovel'),
  B('oak_planks', '橡木木板', 'building', 'oak_planks', 'oak_planks', 'oak_planks', 2, 3, 'axe', { flammable: true }),
  B('spruce_planks', '云杉木板', 'building', 'spruce_planks', 'spruce_planks', 'spruce_planks', 2, 3, 'axe', { flammable: true }),
  B('birch_planks', '白桦木板', 'building', 'birch_planks', 'birch_planks', 'birch_planks', 2, 3, 'axe', { flammable: true }),
  B('dark_oak_planks', '深色橡木木板', 'building', 'dark_oak_planks', 'dark_oak_planks', 'dark_oak_planks', 2, 3, 'axe', { flammable: true }),
  B('crimson_planks', '绯红木板', 'building', 'crimson_planks', 'crimson_planks', 'crimson_planks', 2, 3, 'axe'),
  B('warped_planks', '诡异木板', 'building', 'warped_planks', 'warped_planks', 'warped_planks', 2, 3, 'axe'),
  B('mangrove_planks', '红树木板', 'building', 'mangrove_planks', 'mangrove_planks', 'mangrove_planks', 2, 3, 'axe', { flammable: true }),
  B('cherry_planks', '樱花木板', 'building', 'cherry_planks', 'cherry_planks', 'cherry_planks', 2, 3, 'axe', { flammable: true }),
  B('bamboo_planks', '竹板', 'building', 'bamboo_planks', 'bamboo_planks', 'bamboo_planks', 2, 3, 'axe', { flammable: true }),
  B('oak_log', '橡木原木', 'nature', 'oak_log_top', 'oak_log', 'oak_log_top', 2, 2, 'axe', { flammable: true }),
  B('birch_log', '白桦原木', 'nature', 'birch_log_top', 'birch_log', 'birch_log_top', 2, 2, 'axe', { flammable: true }),
  B('crimson_stem', '绯红菌柄', 'nature', 'crimson_stem_top', 'crimson_stem', 'crimson_stem_top', 2, 2, 'axe'),
  B('oak_leaves', '橡树树叶', 'nature', 'oak_leaves_tinted', 'oak_leaves_tinted', 'oak_leaves_tinted', 0.2, 0.2, 'none', { flammable: true, transparent: true }),
  B('birch_leaves', '白桦树叶', 'nature', 'birch_leaves_tinted', 'birch_leaves_tinted', 'birch_leaves_tinted', 0.2, 0.2, 'none', { flammable: true, transparent: true }),
  B('bookshelf', '书架', 'functional', 'oak_planks', 'bookshelf', 'oak_planks', 1.5, 1.5, 'axe', { flammable: true, work: 'bookshelf' }),
  B('crafting_table', '工作台', 'functional', 'crafting_table_top', 'crafting_table_side', 'oak_planks', 2.5, 2.5, 'axe', { flammable: true, work: 'crafting_table' }),
  B('furnace', '熔炉', 'functional', 'furnace_top', 'furnace_side', 'furnace_top', 3.5, 3.5, 'pickaxe', { work: 'furnace' }),
  B('glass', '玻璃', 'building', 'glass', 'glass', 'glass', 0.3, 0.3, 'none', { transparent: true }),
  B('white_wool', '白色羊毛', 'functional', 'white_wool', 'white_wool', 'white_wool', 0.8, 0.8, 'none', { flammable: true }),
  B('red_wool', '红色羊毛', 'functional', 'red_wool', 'red_wool', 'red_wool', 0.8, 0.8, 'none', { flammable: true }),
  B('blue_wool', '蓝色羊毛', 'functional', 'blue_wool', 'blue_wool', 'blue_wool', 0.8, 0.8, 'none', { flammable: true }),
  B('green_wool', '绿色羊毛', 'functional', 'green_wool', 'green_wool', 'green_wool', 0.8, 0.8, 'none', { flammable: true }),
  B('black_wool', '黑色羊毛', 'functional', 'black_wool', 'black_wool', 'black_wool', 0.8, 0.8, 'none', { flammable: true }),
  B('hay_block', '干草捆', 'functional', 'hay_block_top', 'hay_block_side', 'hay_block_top', 0.5, 0.5, 'none', { flammable: true }),
  B('pumpkin', '南瓜', 'functional', 'pumpkin_top', 'pumpkin_side', 'pumpkin_top', 1, 1, 'axe'),
  B('melon', '西瓜', 'functional', 'melon_top', 'melon_side', 'melon_top', 1, 1, 'axe'),
  B('netherrack', '下界岩', 'nature', 'netherrack', 'netherrack', 'netherrack', 0.4, 0.4, 'pickaxe'),
  B('nether_bricks', '下界砖块', 'building', 'nether_bricks', 'nether_bricks', 'nether_bricks', 2, 6, 'pickaxe'),
  B('soul_sand', '灵魂沙', 'nature', 'soul_sand', 'soul_sand', 'soul_sand', 0.5, 0.5, 'shovel'),
  B('glowstone', '荧石', 'functional', 'glowstone', 'glowstone', 'glowstone', 0.3, 0.3, 'pickaxe'),
  B('obsidian', '黑曜石', 'building', 'obsidian', 'obsidian', 'obsidian', 50, 6000, 'pickaxe'),
  B('bedrock', '基岩', 'building', 'bedrock', 'bedrock', 'bedrock', 999, 9999999, 'pickaxe'),
  B('tuff', '凝灰岩', 'building', 'tuff', 'tuff', 'tuff', 1.5, 6, 'pickaxe'),
  B('deepslate', '深板岩', 'building', 'deepslate', 'deepslate', 'deepslate', 3, 6, 'pickaxe'),
  B('calcite', '方解石', 'building', 'calcite', 'calcite', 'calcite', 0.75, 0.75, 'pickaxe'),
  B('quartz_block', '石英块', 'building', 'quartz_block_top', 'quartz_block_side', 'quartz_block_bottom', 0.8, 0.8, 'pickaxe'),
  B('quartz_bricks', '石英砖', 'building', 'quartz_bricks', 'quartz_bricks', 'quartz_bricks', 0.8, 0.8, 'pickaxe'),
  B('iron_block', '铁块', 'building', 'iron_block', 'iron_block', 'iron_block', 5, 6, 'pickaxe'),
  B('gold_block', '金块', 'building', 'gold_block', 'gold_block', 'gold_block', 3, 6, 'pickaxe'),
  B('diamond_block', '钻石块', 'building', 'diamond_block', 'diamond_block', 'diamond_block', 5, 6, 'pickaxe'),
  B('emerald_block', '绿宝石块', 'building', 'emerald_block', 'emerald_block', 'emerald_block', 5, 6, 'pickaxe'),
  B('lapis_block', '青金石块', 'building', 'lapis_block', 'lapis_block', 'lapis_block', 3, 3, 'pickaxe'),
  B('copper_block', '铜块', 'building', 'copper_block', 'copper_block', 'copper_block', 3, 6, 'pickaxe'),
  B('netherite_block', '下界合金块', 'building', 'netherite_block', 'netherite_block', 'netherite_block', 50, 6000, 'pickaxe'),
  B('coal_ore', '煤矿石', 'nature', 'coal_ore', 'coal_ore', 'coal_ore', 3, 3, 'pickaxe'),
  B('iron_ore', '铁矿石', 'nature', 'iron_ore', 'iron_ore', 'iron_ore', 3, 3, 'pickaxe'),
  B('copper_ore', '铜矿石', 'nature', 'copper_ore', 'copper_ore', 'copper_ore', 3, 3, 'pickaxe'),
  B('gold_ore', '金矿石', 'nature', 'gold_ore', 'gold_ore', 'gold_ore', 3, 3, 'pickaxe'),
  B('diamond_ore', '钻石矿石', 'nature', 'diamond_ore', 'diamond_ore', 'diamond_ore', 3, 3, 'pickaxe'),
  B('emerald_ore', '绿宝石矿石', 'nature', 'emerald_ore', 'emerald_ore', 'emerald_ore', 3, 3, 'pickaxe'),
  B('lapis_ore', '青金石矿石', 'nature', 'lapis_ore', 'lapis_ore', 'lapis_ore', 3, 3, 'pickaxe'),
  B('redstone_ore', '红石矿石', 'redstone', 'redstone_ore', 'redstone_ore', 'redstone_ore', 3, 3, 'pickaxe'),
  B('snow', '雪块', 'nature', 'snow', 'snow', 'snow', 0.2, 0.2, 'shovel'),
  B('ice', '冰', 'nature', 'ice', 'ice', 'ice', 0.5, 0.5, 'pickaxe'),
  B('packed_ice', '浮冰', 'nature', 'packed_ice', 'packed_ice', 'packed_ice', 0.5, 0.5, 'pickaxe'),
  B('blue_ice', '蓝冰', 'nature', 'blue_ice', 'blue_ice', 'blue_ice', 2.8, 2.8, 'pickaxe'),
  B('clay', '黏土块', 'nature', 'clay', 'clay', 'clay', 0.6, 0.6, 'shovel'),
  B('terracotta', '陶瓦', 'building', 'terracotta', 'terracotta', 'terracotta', 1.25, 4.2, 'pickaxe'),
  B('prismarine', '海晶石', 'building', 'prismarine', 'prismarine', 'prismarine', 1.5, 6, 'pickaxe'),
  B('sea_lantern', '海晶灯', 'functional', 'sea_lantern', 'sea_lantern', 'sea_lantern', 0.3, 0.3, 'pickaxe'),
  B('shroomlight', '菌光体', 'functional', 'shroomlight', 'shroomlight', 'shroomlight', 1, 1, 'axe'),
  B('moss_block', '苔藓块', 'nature', 'moss_block', 'moss_block', 'moss_block', 0.1, 0.1, 'none'),
  B('mycelium', '菌丝体', 'nature', 'mycelium_top', 'mycelium_side', 'dirt', 0.6, 0.6, 'shovel'),
  B('podzol', '灰化土', 'nature', 'podzol_top', 'podzol_side', 'dirt', 0.5, 0.5, 'shovel'),
  B('mud_bricks', '泥砖', 'building', 'mud_bricks', 'mud_bricks', 'mud_bricks', 1.5, 3, 'pickaxe'),
  B('cut_copper', '切制铜块', 'building', 'cut_copper', 'cut_copper', 'cut_copper', 3, 6, 'pickaxe'),
  B('exposed_copper', '斑驳的铜块', 'building', 'exposed_copper', 'exposed_copper', 'exposed_copper', 3, 6, 'pickaxe'),
  B('weathered_copper', '锈蚀的铜块', 'building', 'weathered_copper', 'weathered_copper', 'weathered_copper', 3, 6, 'pickaxe'),
  B('oxidized_copper', '氧化的铜块', 'building', 'oxidized_copper', 'oxidized_copper', 'oxidized_copper', 3, 6, 'pickaxe'),
  B('amethyst_block', '紫水晶块', 'functional', 'amethyst_block', 'amethyst_block', 'amethyst_block', 1.5, 1.5, 'pickaxe'),
  B('sculk', '幽匿块', 'functional', 'sculk', 'sculk', 'sculk', 1.5, 1.5, 'pickaxe'),
];

// ---- 扩展建筑方块：全部来自 1.20.1 原版 block/ 贴图 ----
const CONCRETE: Array<[string, string]> = [
  ['white_concrete', '白色混凝土'], ['orange_concrete', '橙色混凝土'], ['magenta_concrete', '品红色混凝土'],
  ['light_blue_concrete', '淡蓝色混凝土'], ['yellow_concrete', '黄色混凝土'], ['lime_concrete', '黄绿色混凝土'],
  ['pink_concrete', '粉红色混凝土'], ['gray_concrete', '灰色混凝土'], ['light_gray_concrete', '淡灰色混凝土'],
  ['cyan_concrete', '青色混凝土'], ['purple_concrete', '紫色混凝土'], ['blue_concrete', '蓝色混凝土'],
  ['brown_concrete', '棕色混凝土'], ['green_concrete', '绿色混凝土'], ['red_concrete', '红色混凝土'],
  ['black_concrete', '黑色混凝土'],
];
for (const [id, name] of CONCRETE) {
  BLOCK_DEFS.push(B(id, name, 'building', id, id, id, 1.8, 1.8, 'pickaxe'));
}

BLOCK_DEFS.push(
  B('polished_andesite', '抛光安山岩', 'building', 'polished_andesite', 'polished_andesite', 'polished_andesite', 1.5, 6, 'pickaxe'),
  B('polished_diorite', '抛光闪长岩', 'building', 'polished_diorite', 'polished_diorite', 'polished_diorite', 1.5, 6, 'pickaxe'),
  B('polished_granite', '抛光花岗岩', 'building', 'polished_granite', 'polished_granite', 'polished_granite', 1.5, 6, 'pickaxe'),
  B('polished_deepslate', '抛光深板岩', 'building', 'polished_deepslate', 'polished_deepslate', 'polished_deepslate', 3.5, 6, 'pickaxe'),
  B('deepslate_bricks', '深板岩砖', 'building', 'deepslate_bricks', 'deepslate_bricks', 'deepslate_bricks', 3.5, 6, 'pickaxe'),
  B('deepslate_tiles', '深板岩瓦', 'building', 'deepslate_tiles', 'deepslate_tiles', 'deepslate_tiles', 3.5, 6, 'pickaxe'),
  B('smooth_stone', '平滑石头', 'building', 'smooth_stone', 'smooth_stone', 'smooth_stone', 2, 6, 'pickaxe'),
  B('smooth_sandstone', '平滑砂岩', 'building', 'cut_sandstone', 'cut_sandstone', 'cut_sandstone', 0.8, 0.8, 'pickaxe'),
  B('cut_sandstone', '切制砂岩', 'building', 'cut_sandstone', 'cut_sandstone', 'cut_sandstone', 0.8, 0.8, 'pickaxe'),
  B('chiseled_sandstone', '錾制砂岩', 'building', 'chiseled_sandstone', 'chiseled_sandstone', 'chiseled_sandstone', 0.8, 0.8, 'pickaxe'),
  B('red_nether_bricks', '红色下界砖块', 'building', 'red_nether_bricks', 'red_nether_bricks', 'red_nether_bricks', 2, 6, 'pickaxe'),
  B('purpur_block', '紫珀块', 'building', 'purpur_block', 'purpur_block', 'purpur_block', 1.5, 6, 'pickaxe'),
  B('purpur_pillar', '紫珀柱', 'building', 'purpur_pillar_top', 'purpur_pillar', 'purpur_pillar_top', 1.5, 6, 'pickaxe'),
  B('end_stone_bricks', '末地石砖', 'building', 'end_stone_bricks', 'end_stone_bricks', 'end_stone_bricks', 0.8, 0.8, 'pickaxe'),
  B('prismarine_bricks', '海晶石砖', 'building', 'prismarine_bricks', 'prismarine_bricks', 'prismarine_bricks', 1.5, 6, 'pickaxe'),
  B('dark_prismarine', '暗海晶石', 'building', 'dark_prismarine', 'dark_prismarine', 'dark_prismarine', 1.5, 6, 'pickaxe'),

  // 楼梯 / 台阶 / 栅栏 / 门：贴图沿用对应原版基础方块，形状由渲染层裁切。
  B('oak_stairs', '橡木楼梯', 'building', 'oak_planks', 'oak_planks', 'oak_planks', 2, 3, 'axe', { flammable: true, shape: 'stairs' }),
  B('cobblestone_stairs', '圆石楼梯', 'building', 'cobblestone', 'cobblestone', 'cobblestone', 2, 6, 'pickaxe', { shape: 'stairs' }),
  B('stone_brick_stairs', '石砖楼梯', 'building', 'stone_bricks', 'stone_bricks', 'stone_bricks', 1.5, 6, 'pickaxe', { shape: 'stairs' }),
  B('oak_slab', '橡木台阶', 'building', 'oak_planks', 'oak_planks', 'oak_planks', 2, 3, 'axe', { flammable: true, shape: 'slab' }),
  B('cobblestone_slab', '圆石台阶', 'building', 'cobblestone', 'cobblestone', 'cobblestone', 2, 6, 'pickaxe', { shape: 'slab' }),
  B('stone_brick_slab', '石砖台阶', 'building', 'stone_bricks', 'stone_bricks', 'stone_bricks', 1.5, 6, 'pickaxe', { shape: 'slab' }),
  B('smooth_stone_slab', '平滑石头台阶', 'building', 'smooth_stone', 'smooth_stone', 'smooth_stone', 2, 6, 'pickaxe', { shape: 'slab' }),
  B('oak_fence', '橡木栅栏', 'building', 'oak_planks', 'oak_planks', 'oak_planks', 2, 3, 'axe', { flammable: true, shape: 'fence' }),
  B('spruce_fence', '云杉栅栏', 'building', 'spruce_planks', 'spruce_planks', 'spruce_planks', 2, 3, 'axe', { flammable: true, shape: 'fence' }),
  B('birch_fence', '白桦栅栏', 'building', 'birch_planks', 'birch_planks', 'birch_planks', 2, 3, 'axe', { flammable: true, shape: 'fence' }),
  B('oak_door', '橡木门', 'functional', 'oak_door_top', 'oak_door_bottom', 'oak_door_bottom', 3, 3, 'axe', { flammable: true, shape: 'door', doorTop: 'block/oak_door_top', doorBottom: 'block/oak_door_bottom', heightCells: 2 }),
  B('spruce_door', '云杉门', 'functional', 'spruce_door_top', 'spruce_door_bottom', 'spruce_door_bottom', 3, 3, 'axe', { flammable: true, shape: 'door', doorTop: 'block/spruce_door_top', doorBottom: 'block/spruce_door_bottom', heightCells: 2 }),
  B('iron_door', '铁门', 'functional', 'iron_door_top', 'iron_door_bottom', 'iron_door_bottom', 5, 5, 'pickaxe', { shape: 'door', doorTop: 'block/iron_door_top', doorBottom: 'block/iron_door_bottom', heightCells: 2 }),

  // 工作方块与耕地
  B('anvil', '铁砧', 'functional', 'anvil_top', 'anvil', 'anvil', 5, 5, 'pickaxe', { work: 'anvil' }),
  B('enchanting_table', '附魔台', 'functional', 'enchanting_table_top', 'enchanting_table_side', 'enchanting_table_bottom', 5, 5, 'pickaxe', { work: 'enchanting_table' }),
  B('brewing_stand', '酿造台', 'functional', 'brewing_stand', 'brewing_stand', 'brewing_stand_base', 0.5, 0.5, 'pickaxe', { work: 'brewing_stand' }),
  B('loom', '织布机', 'functional', 'loom_top', 'loom_side', 'loom_bottom', 2.5, 2.5, 'axe', { work: 'loom' }),
  B('campfire', '营火', 'functional', 'campfire_log', 'campfire_log_lit', 'campfire_log', 2, 2, 'axe', { work: 'campfire', shape: 'slab' }),
  B('farmland', '耕地', 'nature', 'farmland', 'farmland', 'dirt', 0.6, 0.6, 'shovel', { farmland: true, hiddenFromCreative: true }),
);

// ---- 扩充建筑与彩色方块（约 70 种），全部沿用 1.20.1 原版贴图 ----
const DYE_COLORS: Array<[string, string]> = [
  ['white', '白色'], ['orange', '橙色'], ['magenta', '品红色'], ['light_blue', '淡蓝色'],
  ['yellow', '黄色'], ['lime', '黄绿色'], ['pink', '粉红色'], ['gray', '灰色'],
  ['light_gray', '淡灰色'], ['cyan', '青色'], ['purple', '紫色'], ['blue', '蓝色'],
  ['brown', '棕色'], ['green', '绿色'], ['red', '红色'], ['black', '黑色'],
];
const EXISTING_WOOL = new Set(['white_wool', 'red_wool', 'blue_wool', 'green_wool', 'black_wool']);
for (const [color, label] of DYE_COLORS) {
  const woolId = `${color}_wool`;
  if (!EXISTING_WOOL.has(woolId)) {
    BLOCK_DEFS.push(B(woolId, `${label}羊毛`, 'colored', woolId, woolId, woolId, 0.8, 0.8, 'none', { flammable: true }));
  }
  const glassId = `${color}_stained_glass`;
  BLOCK_DEFS.push(B(glassId, `${label}染色玻璃`, 'colored', glassId, glassId, glassId, 0.3, 0.3, 'none', { transparent: true }));
  const terraId = `${color}_terracotta`;
  BLOCK_DEFS.push(B(terraId, `${label}陶瓦`, 'colored', terraId, terraId, terraId, 1.25, 4.2, 'pickaxe'));
}
const WOOD_TYPES: Array<[string, string]> = [
  ['oak', '橡木'], ['spruce', '云杉木'], ['birch', '白桦木'], ['dark_oak', '深色橡木'],
  ['mangrove', '红树木'], ['cherry', '樱花木'], ['bamboo', '竹'], ['crimson', '绯红木'], ['warped', '诡异木'],
];
for (const [wood, label] of WOOD_TYPES) {
  const planks = `${wood}_planks`;
  if (wood !== 'oak') {
    BLOCK_DEFS.push(B(`${wood}_stairs`, `${label}楼梯`, 'building', planks, planks, planks, 2, 3, 'axe', {
      flammable: wood !== 'crimson' && wood !== 'warped', shape: 'stairs',
    }));
    BLOCK_DEFS.push(B(`${wood}_slab`, `${label}台阶`, 'building', planks, planks, planks, 2, 3, 'axe', {
      flammable: wood !== 'crimson' && wood !== 'warped', shape: 'slab',
    }));
  }
  if (wood !== 'oak' && wood !== 'spruce' && wood !== 'birch') {
    BLOCK_DEFS.push(B(`${wood}_fence`, `${label}栅栏`, 'building', planks, planks, planks, 2, 3, 'axe', {
      flammable: wood !== 'crimson' && wood !== 'warped', shape: 'fence',
    }));
  }
}
BLOCK_DEFS.push(
  B('andesite', '安山岩', 'building', 'andesite', 'andesite', 'andesite', 1.5, 6, 'pickaxe'),
  B('diorite', '闪长岩', 'building', 'diorite', 'diorite', 'diorite', 1.5, 6, 'pickaxe'),
  B('granite', '花岗岩', 'building', 'granite', 'granite', 'granite', 1.5, 6, 'pickaxe'),
  B('stone_stairs', '石头楼梯', 'building', 'stone', 'stone', 'stone', 1.5, 6, 'pickaxe', { shape: 'stairs' }),
  B('stone_slab', '石头台阶', 'building', 'stone', 'stone', 'stone', 1.5, 6, 'pickaxe', { shape: 'slab' }),
  // 下界传送门：只由打火石点燃黑曜石框生成，不进创造背包，也不可挖取。
  B('nether_portal', '下界传送门', 'functional', 'nether_portal_frame', 'nether_portal_frame', 'nether_portal_frame', 99, 9999999, 'none', {
    transparent: true, portal: true, hiddenFromCreative: true,
  }),
);

// 按原版创造分类标签重排旧方块：彩色方块 / 自然方块 / 功能方块 / 红石方块。
const COLORED_PREFIX = /^(?:white|orange|magenta|light_blue|yellow|lime|pink|gray|light_gray|cyan|purple|blue|brown|green|red|black)_(?:wool|concrete|stained_glass|terracotta)$/;
const NATURAL_BLOCK_IDS = new Set([
  'grass_block', 'dirt', 'coarse_dirt', 'podzol', 'mycelium', 'sand', 'red_sand', 'gravel', 'clay',
  'oak_log', 'birch_log', 'crimson_stem', 'oak_leaves', 'birch_leaves', 'hay_block', 'pumpkin', 'melon',
  'netherrack', 'soul_sand', 'coal_ore', 'iron_ore', 'copper_ore', 'gold_ore', 'diamond_ore',
  'emerald_ore', 'lapis_ore', 'redstone_ore', 'snow', 'ice', 'packed_ice', 'blue_ice', 'moss_block',
  'amethyst_block', 'sculk', 'farmland', 'andesite', 'diorite', 'granite',
  // 原版：石质楼梯/台阶归建筑方块，全部材质栅栏统一归建筑方块（不再按材质拆到功能方块），木楼梯/台阶归建筑方块。
]);
const FUNCTIONAL_BLOCK_IDS = new Set([
  'bookshelf', 'crafting_table', 'furnace', 'anvil', 'enchanting_table', 'brewing_stand', 'loom',
  'campfire', 'glowstone', 'sea_lantern', 'shroomlight', 'nether_portal',
]);
const REDSTONE_BLOCK_IDS = new Set(['oak_door', 'spruce_door', 'iron_door']);
for (const block of BLOCK_DEFS) {
  if (block.shape === 'fence') block.category = 'building';
  else if (block.category === 'colored' || COLORED_PREFIX.test(block.id) || block.id === 'terracotta') block.category = 'colored';
  else if (FUNCTIONAL_BLOCK_IDS.has(block.id)) block.category = 'functional';
  else if (NATURAL_BLOCK_IDS.has(block.id)) block.category = 'nature';
  else if (REDSTONE_BLOCK_IDS.has(block.id)) block.category = 'redstone';
}

export const BLOCK_BY_ID: Record<string, BlockDef> = Object.fromEntries(BLOCK_DEFS.map((block) => [block.id, block]));

export const EFFECT_ICONS: Record<string, string> = {
  speed: 'mob_effect/speed', slowness: 'mob_effect/slowness', haste: 'mob_effect/haste', mining_fatigue: 'mob_effect/mining_fatigue',
  strength: 'mob_effect/strength', instant_health: 'mob_effect/instant_health', instant_damage: 'mob_effect/instant_damage',
  jump_boost: 'mob_effect/jump_boost', nausea: 'mob_effect/nausea', regeneration: 'mob_effect/regeneration',
  resistance: 'mob_effect/resistance', fire_resistance: 'mob_effect/fire_resistance', water_breathing: 'mob_effect/water_breathing',
  invisibility: 'mob_effect/invisibility', blindness: 'mob_effect/blindness', night_vision: 'mob_effect/night_vision',
  hunger: 'mob_effect/hunger', weakness: 'mob_effect/weakness', poison: 'mob_effect/poison', wither: 'mob_effect/wither',
  health_boost: 'mob_effect/health_boost', absorption: 'mob_effect/absorption', saturation: 'mob_effect/saturation',
  glowing: 'mob_effect/glowing', levitation: 'mob_effect/levitation', luck: 'mob_effect/luck', unluck: 'mob_effect/unluck',
  slow_falling: 'mob_effect/slow_falling', conduit_power: 'mob_effect/conduit_power', dolphins_grace: 'mob_effect/dolphins_grace',
  darkness: 'mob_effect/darkness', bad_omen: 'mob_effect/bad_omen', hero_of_the_village: 'mob_effect/hero_of_the_village',
};

export const EFFECT_NAMES: Record<string, string> = {
  speed: '速度', slowness: '缓慢', haste: '急迫', mining_fatigue: '挖掘疲劳', strength: '力量',
  instant_health: '瞬间治疗', instant_damage: '瞬间伤害', jump_boost: '跳跃提升', nausea: '反胃',
  regeneration: '生命恢复', resistance: '抗性提升', fire_resistance: '抗火', water_breathing: '水下呼吸',
  invisibility: '隐身', blindness: '失明', night_vision: '夜视', hunger: '饥饿', weakness: '虚弱',
  poison: '中毒', wither: '凋零', health_boost: '生命提升', absorption: '伤害吸收', saturation: '饱和',
  glowing: '发光', levitation: '漂浮', luck: '幸运', unluck: '霉运', slow_falling: '缓降',
  conduit_power: '潮涌能量', dolphins_grace: '海豚的恩惠', darkness: '黑暗', bad_omen: '不祥之兆',
  hero_of_the_village: '村庄英雄',
};

const item = (
  id: string,
  name: string,
  category: CreativeCategory,
  texture: string,
  kind: ItemDef['kind'],
  maxStack = 64,
  extra: Partial<ItemDef> = {},
): ItemDef => ({ id, name, category, texture, kind, maxStack, ...extra });

const armor = (material: string, name: string, layer: ArmorDef['layer'], slot: ArmorSlot, points: number, toughness: number): ItemDef => {
  const slotName: Record<ArmorSlot, string> = { head: 'helmet', chest: 'chestplate', legs: 'leggings', feet: 'boots' };
  // 皮革甲的原版物品图是灰度图，实际游戏里会按默认皮革色染色；这里直接使用预先染好的原版像素。
  const texture = material === 'leather'
    ? `item/leather_${slotName[slot]}_tinted`
    : `item/${material}_${slotName[slot]}`;
  return item(`${material}_${slotName[slot]}`, name, 'combat', texture, 'armor', 1, {
    armor: { slot, points, toughness, layer },
  });
};

const potion = (
  id: string, name: string, color: string, effects: PotionDef['effects'], splash = false,
): ItemDef => {
  // 原版药水由玻璃瓶底图 + 可染色的药水叠层组成；直接显示底图会全是同一种空瓶。
  const tint = color.replace('#', '').toLowerCase();
  const texture = `item/${splash ? 'splash_potion' : 'potion'}-${tint}`;
  return item(id, name, 'food', texture, 'potion', 1, {
    potion: { effects, color, splash },
  });
};

const rawItems: ItemDef[] = [
  // 工具与战斗
  item('wooden_hoe', '木锄', 'tools', 'item/wooden_hoe', 'tool', 1, { tool: { kind: 'hoe', tier: 1 } }),
  item('stone_hoe', '石锄', 'tools', 'item/stone_hoe', 'tool', 1, { tool: { kind: 'hoe', tier: 2 } }),
  item('iron_hoe', '铁锄', 'tools', 'item/iron_hoe', 'tool', 1, { tool: { kind: 'hoe', tier: 3 } }),
  item('golden_hoe', '金锄', 'tools', 'item/golden_hoe', 'tool', 1, { tool: { kind: 'hoe', tier: 2 } }),
  item('diamond_hoe', '钻石锄', 'tools', 'item/diamond_hoe', 'tool', 1, { tool: { kind: 'hoe', tier: 4 } }),
  item('netherite_hoe', '下界合金锄', 'tools', 'item/netherite_hoe', 'tool', 1, { tool: { kind: 'hoe', tier: 5 } }),
  item('wooden_pickaxe', '木镐', 'tools', 'item/wooden_pickaxe', 'tool', 1, { tool: { kind: 'pickaxe', tier: 1 } }),
  item('stone_pickaxe', '石镐', 'tools', 'item/stone_pickaxe', 'tool', 1, { tool: { kind: 'pickaxe', tier: 2 } }),
  item('iron_pickaxe', '铁镐', 'tools', 'item/iron_pickaxe', 'tool', 1, { tool: { kind: 'pickaxe', tier: 3 } }),
  item('golden_pickaxe', '金镐', 'tools', 'item/golden_pickaxe', 'tool', 1, { tool: { kind: 'pickaxe', tier: 2 } }),
  item('diamond_pickaxe', '钻石镐', 'tools', 'item/diamond_pickaxe', 'tool', 1, { tool: { kind: 'pickaxe', tier: 4 } }),
  item('netherite_pickaxe', '下界合金镐', 'tools', 'item/netherite_pickaxe', 'tool', 1, { tool: { kind: 'pickaxe', tier: 5 } }),
  item('wooden_axe', '木斧', 'tools', 'item/wooden_axe', 'tool', 1, { tool: { kind: 'axe', tier: 1 } }),
  item('stone_axe', '石斧', 'tools', 'item/stone_axe', 'tool', 1, { tool: { kind: 'axe', tier: 2 } }),
  item('iron_axe', '铁斧', 'tools', 'item/iron_axe', 'tool', 1, { tool: { kind: 'axe', tier: 3 } }),
  item('diamond_axe', '钻石斧', 'tools', 'item/diamond_axe', 'tool', 1, { tool: { kind: 'axe', tier: 4 } }),
  item('wooden_shovel', '木锹', 'tools', 'item/wooden_shovel', 'tool', 1, { tool: { kind: 'shovel', tier: 1 } }),
  item('stone_shovel', '石锹', 'tools', 'item/stone_shovel', 'tool', 1, { tool: { kind: 'shovel', tier: 2 } }),
  item('iron_shovel', '铁锹', 'tools', 'item/iron_shovel', 'tool', 1, { tool: { kind: 'shovel', tier: 3 } }),
  item('diamond_shovel', '钻石锹', 'tools', 'item/diamond_shovel', 'tool', 1, { tool: { kind: 'shovel', tier: 4 } }),
  item('wooden_sword', '木剑', 'combat', 'item/wooden_sword', 'weapon', 1, { tool: { kind: 'sword', tier: 1 } }),
  item('stone_sword', '石剑', 'combat', 'item/stone_sword', 'weapon', 1, { tool: { kind: 'sword', tier: 2 } }),
  item('iron_sword', '铁剑', 'combat', 'item/iron_sword', 'weapon', 1, { tool: { kind: 'sword', tier: 3 } }),
  item('diamond_sword', '钻石剑', 'combat', 'item/diamond_sword', 'weapon', 1, { tool: { kind: 'sword', tier: 4 } }),
  item('flint_and_steel', '打火石', 'tools', 'item/flint_and_steel', 'misc', 1),
  item('bucket', '铁桶', 'tools', 'item/bucket', 'bucket', 1, { bucket: 'empty' }),
  item('water_bucket', '水桶', 'tools', 'item/water_bucket', 'bucket', 1, { bucket: 'water' }),
  item('lava_bucket', '岩浆桶', 'tools', 'item/lava_bucket', 'bucket', 1, { bucket: 'lava' }),
  item('milk_bucket', '奶桶', 'food', 'item/milk_bucket', 'bucket', 1, { bucket: 'milk', clearEffects: true }),
  item('totem_of_undying', '不死图腾', 'combat', 'item/totem_of_undying', 'misc', 1),
  item('shield', '盾牌', 'combat', 'item/shield', 'misc', 1, { shield: true }),
  item('experience_bottle', '附魔之瓶', 'ingredients', 'item/experience_bottle', 'misc', 64),
  item('glass_bottle', '玻璃瓶', 'food', 'item/glass_bottle', 'misc', 64),
  item('tnt', 'TNT', 'redstone', 'block/tnt_side', 'tnt', 64),
  item('red_bed', '红色床', 'functional', 'item/red_bed', 'bed', 1),

  // 农耕、驯服与工作道具
  item('wheat_seeds', '小麦种子', 'nature', 'item/wheat_seeds', 'misc', 64, { seed: 'wheat' }),
  item('beetroot_seeds', '甜菜种子', 'nature', 'item/beetroot_seeds', 'misc', 64, { seed: 'beetroots' }),
  item('pumpkin_seeds', '南瓜种子', 'nature', 'item/pumpkin_seeds_warm', 'misc', 64),
  item('melon_seeds', '西瓜种子', 'nature', 'item/melon_seeds', 'misc', 64),
  item('wheat', '小麦', 'ingredients', 'item/wheat', 'misc', 64),
  item('beetroot', '甜菜根', 'food', 'item/beetroot', 'food', 64, { food: { hunger: 1, saturation: 1.2 } }),
  item('bone', '骨头', 'ingredients', 'item/bone', 'misc', 64),
  item('bone_meal', '骨粉', 'ingredients', 'item/bone_meal', 'misc', 64),
  item('book', '书', 'ingredients', 'item/book', 'misc', 64),
  item('iron_ingot', '铁锭', 'ingredients', 'item/iron_ingot', 'misc', 64),
  item('string', '线', 'ingredients', 'item/string', 'misc', 64),
  item('stick', '木棍', 'ingredients', 'item/stick', 'misc', 64),
  item('coal', '煤炭', 'ingredients', 'item/coal', 'misc', 64),
  item('wolf_spawn_egg', '狼生成蛋', 'spawn_eggs', 'item/wolf_spawn_egg', 'spawn_egg', 64, { spawnEgg: 'wolf' }),
  item('cat_spawn_egg', '猫生成蛋', 'spawn_eggs', 'item/cat_spawn_egg', 'spawn_egg', 64, { spawnEgg: 'cat' }),
  item('cow_spawn_egg', '牛生成蛋', 'spawn_eggs', 'item/cow_spawn_egg', 'spawn_egg', 64, { spawnEgg: 'cow' }),
  item('sheep_spawn_egg', '羊生成蛋', 'spawn_eggs', 'item/sheep_spawn_egg', 'spawn_egg', 64, { spawnEgg: 'sheep' }),
  item('chicken_spawn_egg', '鸡生成蛋', 'spawn_eggs', 'item/chicken_spawn_egg', 'spawn_egg', 64, { spawnEgg: 'chicken' }),
  item('pig_spawn_egg', '猪生成蛋', 'spawn_eggs', 'item/pig_spawn_egg', 'spawn_egg', 64, { spawnEgg: 'pig' }),

  // 食物
  item('apple', '苹果', 'food', 'item/apple', 'food', 64, { food: { hunger: 4, saturation: 2.4 } }),
  item('golden_apple', '金苹果', 'food', 'item/golden_apple', 'food', 64, { food: { hunger: 4, saturation: 9.6, alwaysEdible: true, effects: [{ id: 'absorption', durationSec: 120, amplifier: 0 }, { id: 'regeneration', durationSec: 5, amplifier: 1 }] } }),
  item('enchanted_golden_apple', '附魔金苹果', 'food', 'item/golden_apple', 'food', 64, { glint: true, food: { hunger: 4, saturation: 9.6, alwaysEdible: true, effects: [{ id: 'absorption', durationSec: 120, amplifier: 3 }, { id: 'regeneration', durationSec: 20, amplifier: 1 }, { id: 'fire_resistance', durationSec: 300, amplifier: 0 }, { id: 'resistance', durationSec: 300, amplifier: 0 }] } }),
  item('bread', '面包', 'food', 'item/bread', 'food', 64, { food: { hunger: 5, saturation: 6 } }),
  item('carrot', '胡萝卜', 'food', 'item/carrot', 'food', 64, { food: { hunger: 3, saturation: 3.6 } }),
  item('potato', '马铃薯', 'food', 'item/potato', 'food', 64, { food: { hunger: 1, saturation: 0.6 } }),
  item('baked_potato', '烤马铃薯', 'food', 'item/baked_potato', 'food', 64, { food: { hunger: 5, saturation: 6 } }),
  item('beef', '生牛肉', 'food', 'item/beef', 'food', 64, { food: { hunger: 3, saturation: 1.8 } }),
  item('cooked_beef', '熟牛肉', 'food', 'item/cooked_beef', 'food', 64, { food: { hunger: 8, saturation: 12.8 } }),
  item('porkchop', '生猪排', 'food', 'item/porkchop', 'food', 64, { food: { hunger: 3, saturation: 1.8 } }),
  item('cooked_porkchop', '熟猪排', 'food', 'item/cooked_porkchop', 'food', 64, { food: { hunger: 8, saturation: 12.8 } }),
  item('mutton', '生羊肉', 'food', 'item/mutton', 'food', 64, { food: { hunger: 2, saturation: 1.2 } }),
  item('cooked_mutton', '熟羊肉', 'food', 'item/cooked_mutton', 'food', 64, { food: { hunger: 6, saturation: 9.6 } }),
  item('chicken', '生鸡肉', 'food', 'item/chicken', 'food', 64, { food: { hunger: 2, saturation: 1.2, effects: [{ id: 'hunger', durationSec: 30, amplifier: 0 }] } }),
  item('cooked_chicken', '熟鸡肉', 'food', 'item/cooked_chicken', 'food', 64, { food: { hunger: 6, saturation: 7.2 } }),
  item('salmon', '生鲑鱼', 'food', 'item/salmon', 'food', 64, { food: { hunger: 2, saturation: 0.4 } }),
  item('cooked_salmon', '熟鲑鱼', 'food', 'item/cooked_salmon', 'food', 64, { food: { hunger: 6, saturation: 9.6 } }),
  item('cod', '生鳕鱼', 'food', 'item/cod', 'food', 64, { food: { hunger: 2, saturation: 0.4 } }),
  item('tropical_fish', '热带鱼', 'food', 'item/tropical_fish', 'food', 64, { food: { hunger: 1, saturation: 0.2 } }),
  item('pufferfish', '河豚', 'food', 'item/pufferfish', 'food', 64, { food: { hunger: 1, saturation: 0.2, effects: [{ id: 'nausea', durationSec: 15, amplifier: 0 }, { id: 'poison', durationSec: 60, amplifier: 1 }, { id: 'hunger', durationSec: 15, amplifier: 2 }] } }),
  item('melon_slice', '西瓜片', 'food', 'item/melon_slice', 'food', 64, { food: { hunger: 2, saturation: 1.2 } }),
  item('sweet_berries', '甜浆果', 'food', 'item/sweet_berries', 'food', 64, { food: { hunger: 2, saturation: 0.4 } }),
  item('glow_berries', '发光浆果', 'food', 'item/glow_berries', 'food', 64, { food: { hunger: 2, saturation: 0.4 } }),
  item('golden_carrot', '金胡萝卜', 'food', 'item/golden_carrot', 'food', 64, { food: { hunger: 6, saturation: 14.4 } }),
  item('rotten_flesh', '腐肉', 'food', 'item/rotten_flesh', 'food', 64, { food: { hunger: 4, saturation: 0.8, effects: [{ id: 'hunger', durationSec: 30, amplifier: 2 }] } }),
  item('spider_eye', '蜘蛛眼', 'food', 'item/spider_eye', 'food', 64, { food: { hunger: 2, saturation: 3.2, effects: [{ id: 'poison', durationSec: 4, amplifier: 0 }] } }),
  item('poisonous_potato', '毒马铃薯', 'food', 'item/poisonous_potato', 'food', 64, { food: { hunger: 2, saturation: 1.2, effects: [{ id: 'poison', durationSec: 5, amplifier: 0 }] } }),

  // 药水
  potion('potion-regeneration', '再生药水', '#cd5cab', [{ id: 'regeneration', durationSec: 45, amplifier: 0 }]),
  potion('potion-regeneration-long', '再生药水（延长）', '#cd5cab', [{ id: 'regeneration', durationSec: 90, amplifier: 0 }]),
  potion('potion-regeneration-2', '再生药水 II', '#cd5cab', [{ id: 'regeneration', durationSec: 22, amplifier: 1 }]),
  potion('potion-swiftness', '迅捷药水', '#7cafc8', [{ id: 'speed', durationSec: 180, amplifier: 0 }]),
  potion('potion-swiftness-long', '迅捷药水（延长）', '#7cafc8', [{ id: 'speed', durationSec: 480, amplifier: 0 }]),
  potion('potion-swiftness-2', '迅捷药水 II', '#7cafc8', [{ id: 'speed', durationSec: 90, amplifier: 1 }]),
  potion('potion-fire-resistance', '抗火药水', '#ffb35c', [{ id: 'fire_resistance', durationSec: 180, amplifier: 0 }]),
  potion('potion-fire-resistance-long', '抗火药水（延长）', '#ffb35c', [{ id: 'fire_resistance', durationSec: 480, amplifier: 0 }]),
  potion('potion-healing', '治疗药水', '#f82423', [{ id: 'instant_health', durationSec: 0, amplifier: 0 }]),
  potion('potion-healing-2', '治疗药水 II', '#f82423', [{ id: 'instant_health', durationSec: 0, amplifier: 1 }]),
  potion('potion-harming', '伤害药水', '#430a09', [{ id: 'instant_damage', durationSec: 0, amplifier: 0 }]),
  potion('potion-harming-2', '伤害药水 II', '#430a09', [{ id: 'instant_damage', durationSec: 0, amplifier: 1 }]),
  potion('potion-night-vision', '夜视药水', '#c2ff66', [{ id: 'night_vision', durationSec: 180, amplifier: 0 }]),
  potion('potion-night-vision-long', '夜视药水（延长）', '#c2ff66', [{ id: 'night_vision', durationSec: 480, amplifier: 0 }]),
  potion('potion-strength', '力量药水', '#932423', [{ id: 'strength', durationSec: 180, amplifier: 0 }]),
  potion('potion-strength-long', '力量药水（延长）', '#932423', [{ id: 'strength', durationSec: 480, amplifier: 0 }]),
  potion('potion-strength-2', '力量药水 II', '#932423', [{ id: 'strength', durationSec: 90, amplifier: 1 }]),
  potion('potion-leaping', '跳跃药水', '#89c549', [{ id: 'jump_boost', durationSec: 180, amplifier: 0 }]),
  potion('potion-leaping-long', '跳跃药水（延长）', '#89c549', [{ id: 'jump_boost', durationSec: 480, amplifier: 0 }]),
  potion('potion-leaping-2', '跳跃药水 II', '#89c549', [{ id: 'jump_boost', durationSec: 90, amplifier: 1 }]),
  potion('potion-water-breathing', '水下呼吸药水', '#2e7ba6', [{ id: 'water_breathing', durationSec: 180, amplifier: 0 }]),
  potion('potion-water-breathing-long', '水下呼吸药水（延长）', '#2e7ba6', [{ id: 'water_breathing', durationSec: 480, amplifier: 0 }]),
  potion('potion-slow-falling', '缓降药水', '#f5deae', [{ id: 'slow_falling', durationSec: 90, amplifier: 0 }]),
  potion('potion-slow-falling-long', '缓降药水（延长）', '#f5deae', [{ id: 'slow_falling', durationSec: 240, amplifier: 0 }]),
  potion('potion-poison', '剧毒药水', '#4e9331', [{ id: 'poison', durationSec: 45, amplifier: 0 }]),
  potion('potion-poison-long', '剧毒药水（延长）', '#4e9331', [{ id: 'poison', durationSec: 90, amplifier: 0 }]),
  potion('potion-poison-2', '剧毒药水 II', '#4e9331', [{ id: 'poison', durationSec: 22, amplifier: 1 }]),
  potion('potion-weakness', '虚弱药水', '#484d48', [{ id: 'weakness', durationSec: 90, amplifier: 0 }]),
  potion('potion-weakness-long', '虚弱药水（延长）', '#484d48', [{ id: 'weakness', durationSec: 240, amplifier: 0 }]),
  potion('potion-slowness', '缓慢药水', '#5a6b7e', [{ id: 'slowness', durationSec: 90, amplifier: 0 }]),
  potion('potion-slowness-long', '缓慢药水（延长）', '#5a6b7e', [{ id: 'slowness', durationSec: 240, amplifier: 0 }]),
  potion('potion-slowness-4', '缓慢药水 IV', '#5a6b7e', [{ id: 'slowness', durationSec: 20, amplifier: 3 }]),
  potion('potion-turtle-master', '神龟药水', '#8a6f52', [{ id: 'resistance', durationSec: 20, amplifier: 2 }, { id: 'slowness', durationSec: 20, amplifier: 3 }]),
  potion('potion-turtle-master-long', '神龟药水（延长）', '#8a6f52', [{ id: 'resistance', durationSec: 40, amplifier: 2 }, { id: 'slowness', durationSec: 40, amplifier: 3 }]),
  potion('potion-turtle-master-2', '神龟药水 II', '#8a6f52', [{ id: 'resistance', durationSec: 20, amplifier: 2 }, { id: 'slowness', durationSec: 20, amplifier: 3 }]),
  potion('splash-potion-healing', '喷溅治疗药水', '#f82423', [{ id: 'instant_health', durationSec: 0, amplifier: 0 }], true),
  potion('splash-potion-poison', '喷溅剧毒药水', '#4e9331', [{ id: 'poison', durationSec: 45, amplifier: 0 }], true),
  potion('splash-potion-harming', '喷溅伤害药水', '#430a09', [{ id: 'instant_damage', durationSec: 0, amplifier: 0 }], true),

  // 护甲
  armor('leather', '皮革帽子', 'leather', 'head', 1, 0),
  armor('leather', '皮革外套', 'leather', 'chest', 3, 0),
  armor('leather', '皮革裤子', 'leather', 'legs', 2, 0),
  armor('leather', '皮革靴子', 'leather', 'feet', 1, 0),
  armor('chainmail', '锁链头盔', 'chainmail', 'head', 2, 0),
  armor('chainmail', '锁链胸甲', 'chainmail', 'chest', 5, 0),
  armor('chainmail', '锁链护腿', 'chainmail', 'legs', 4, 0),
  armor('chainmail', '锁链靴子', 'chainmail', 'feet', 1, 0),
  armor('iron', '铁头盔', 'iron', 'head', 2, 0),
  armor('iron', '铁胸甲', 'iron', 'chest', 6, 0),
  armor('iron', '铁护腿', 'iron', 'legs', 5, 0),
  armor('iron', '铁靴子', 'iron', 'feet', 2, 0),
  armor('golden', '金头盔', 'gold', 'head', 2, 0),
  armor('golden', '金胸甲', 'gold', 'chest', 5, 0),
  armor('golden', '金护腿', 'gold', 'legs', 3, 0),
  armor('golden', '金靴子', 'gold', 'feet', 1, 0),
  armor('diamond', '钻石头盔', 'diamond', 'head', 3, 2),
  armor('diamond', '钻石胸甲', 'diamond', 'chest', 8, 2),
  armor('diamond', '钻石护腿', 'diamond', 'legs', 6, 2),
  armor('diamond', '钻石靴子', 'diamond', 'feet', 3, 2),
  armor('netherite', '下界合金头盔', 'netherite', 'head', 3, 3),
  armor('netherite', '下界合金胸甲', 'netherite', 'chest', 8, 3),
  armor('netherite', '下界合金护腿', 'netherite', 'legs', 6, 3),
  armor('netherite', '下界合金靴子', 'netherite', 'feet', 3, 3),
  item('turtle_helmet', '海龟壳', 'combat', 'item/turtle_helmet', 'armor', 1, { armor: { slot: 'head', points: 2, toughness: 0, layer: 'turtle' } }),
];

// 背包里的方块图标优先使用最能辨认该方块的那一面：工作台用正面、熔炉用炉口正面。
// 世界层仍然是 2D 平铺方块，这里的覆盖只影响物品图标。
const BLOCK_ITEM_ICON: Record<string, string> = {
  crafting_table: 'block/crafting_table_front',
  furnace: 'block/furnace_front',
  bookshelf: 'block/bookshelf',
  grass_block: 'block/grass_block_side',
  anvil: 'item/anvil',
  enchanting_table: 'block/enchanting_table_top',
  brewing_stand: 'item/brewing_stand',
  loom: 'block/loom_front',
  campfire: 'item/campfire',
  oak_leaves: 'block/oak_leaves_tinted',
  birch_leaves: 'block/birch_leaves_tinted',
  oak_door: 'item/oak_door',
  spruce_door: 'item/spruce_door',
  iron_door: 'item/iron_door',
};

const blockItems: ItemDef[] = BLOCK_DEFS.filter((block) => !block.hiddenFromCreative).map((block) => item(
  block.id,
  block.name,
  block.category,
  BLOCK_ITEM_ICON[block.id] ?? block.side,
  'block',
  64,
  { block: block.id },
));

export const ITEM_CATALOG: Record<string, ItemDef> = Object.fromEntries([...rawItems, ...blockItems].map((entry) => [entry.id, entry]));
export const ALL_ITEMS: ItemDef[] = Object.values(ITEM_CATALOG);
export const CREATIVE_CATEGORIES: Array<{ id: CreativeCategory; name: string }> = [
  { id: 'building', name: '建筑方块' },
  { id: 'colored', name: '彩色方块' },
  { id: 'nature', name: '自然方块' },
  { id: 'functional', name: '功能方块' },
  { id: 'redstone', name: '红石方块' },
  { id: 'tools', name: '工具与实用物品' },
  { id: 'combat', name: '战斗用品' },
  { id: 'food', name: '食物与饮品' },
  { id: 'ingredients', name: '原材料' },
  { id: 'spawn_eggs', name: '生成蛋' },
];

export const ARMOR_SLOTS: ArmorSlot[] = ['head', 'chest', 'legs', 'feet'];
export const ARMOR_SLOT_NAMES: Record<ArmorSlot, string> = { head: '头盔', chest: '胸甲', legs: '护腿', feet: '靴子' };

export function itemDef(id: string | null | undefined): ItemDef | undefined {
  return id ? ITEM_CATALOG[id] : undefined;
}

export function maxStackFor(id: string): number {
  return ITEM_CATALOG[id]?.maxStack ?? 64;
}

export function isBlockItem(id: string): boolean {
  return ITEM_CATALOG[id]?.kind === 'block';
}
