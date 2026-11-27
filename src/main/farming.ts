// 原版作物阶段与桌面世界生长规则。
// 阶段数、湿润加速、收获物按 1.20.1；唯一的有意偏差是不检查光照。
import type { CropState, ItemStack } from '../shared/mc-catalog';

export type CropKind = CropState['kind'];

interface CropDef {
  maxStage: number;
  /** 每个阶段的基础等待区间（毫秒）；湿润耕地按 0.75 缩时。 */
  stageMs: [number, number];
  texture: (stage: number) => string;
}

export const CROP_DEFS: Record<CropKind, CropDef> = {
  wheat: {
    maxStage: 7,
    stageMs: [150_000, 360_000],
    texture: (stage) => `block/wheat_stage${Math.max(0, Math.min(7, stage))}`,
  },
  carrots: {
    maxStage: 3,
    stageMs: [120_000, 240_000],
    texture: (stage) => `block/carrots_stage${Math.max(0, Math.min(3, stage))}`,
  },
  potatoes: {
    maxStage: 3,
    stageMs: [120_000, 240_000],
    texture: (stage) => `block/potatoes_stage${Math.max(0, Math.min(3, stage))}`,
  },
  beetroots: {
    maxStage: 3,
    stageMs: [150_000, 300_000],
    texture: (stage) => `block/beetroots_stage${Math.max(0, Math.min(3, stage))}`,
  },
};

export function cropTexture(kind: CropKind, stage: number): string {
  return CROP_DEFS[kind].texture(stage);
}

export function seedCrop(seed: string): CropKind | undefined {
  if (seed === 'wheat_seeds') return 'wheat';
  if (seed === 'beetroot_seeds') return 'beetroots';
  if (seed === 'carrot') return 'carrots';
  if (seed === 'potato') return 'potatoes';
  return undefined;
}

export function newCrop(kind: CropKind, now: number, wet: boolean): CropState {
  return {
    kind,
    stage: 0,
    maxStage: CROP_DEFS[kind].maxStage,
    plantedAt: now,
    nextGrowthAt: now + stageDelay(kind, wet),
  };
}

export function stageDelay(kind: CropKind, wet: boolean, random = Math.random): number {
  const [min, max] = CROP_DEFS[kind].stageMs;
  const delay = min + random() * (max - min);
  return Math.round(wet ? delay * 0.75 : delay);
}

/** 推进一株作物；返回是否成熟。每次只推进一个阶段，避免长时间挂起后一次跳完。 */
export function growCrop(crop: CropState, now: number, wet: boolean, random = Math.random): boolean {
  if (crop.stage >= crop.maxStage || now < crop.nextGrowthAt) return crop.stage >= crop.maxStage;
  crop.stage = Math.min(crop.maxStage, crop.stage + 1);
  crop.nextGrowthAt = now + stageDelay(crop.kind, wet, random);
  return crop.stage >= crop.maxStage;
}

export function cropLabel(kind: CropKind): string {
  return kind === 'wheat' ? '小麦' : kind === 'carrots' ? '胡萝卜' : kind === 'potatoes' ? '马铃薯' : '甜菜';
}

/** 原版成熟收获物；直接进背包，不生成掉落物。 */
export function harvestCrop(crop: CropState, random = Math.random): ItemStack[] {
  if (crop.stage < crop.maxStage) return [];
  const roll = (min: number, max: number): number => min + Math.floor(random() * (max - min + 1));
  if (crop.kind === 'wheat') {
    return [
      { id: 'wheat', count: 1 },
      { id: 'wheat_seeds', count: roll(1, 3) },
    ];
  }
  if (crop.kind === 'carrots') return [{ id: 'carrot', count: roll(1, 4) }];
  if (crop.kind === 'potatoes') {
    const items: ItemStack[] = [{ id: 'potato', count: roll(1, 4) }];
    if (random() < 0.05) items.push({ id: 'poisonous_potato', count: 1 });
    return items;
  }
  return [
    { id: 'beetroot', count: roll(1, 4) },
    { id: 'beetroot_seeds', count: roll(1, 3) },
  ];
}

export function isMature(crop: CropState): boolean {
  return crop.stage >= crop.maxStage;
}
