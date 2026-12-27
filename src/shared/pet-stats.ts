// 猫狼的基础数值：按原版 Minecraft 取——驯服狼 20 点生命（10 颗心），猫 10 点（5 颗心）。
// 饥饿是桌宠自己加的行为（原版宠物没有饥饿条），沿用玩家饥饿的 0-20 满值。
// 亲密度是桌宠自己的系统（原版没有 0-100 好感度），五段分级只影响待机表现和互动反馈。
export type PetStatSpecies = 'wolf' | 'cat' | 'cow' | 'sheep' | 'chicken' | 'pig';

// 生命值按原版：牛/猪 10 点、羊 8 点、鸡 4 点；步长按体型给，鸡轻快、牛稳重。
export const PET_MAX_HEALTH: Record<PetStatSpecies, number> = { wolf: 20, cat: 10, cow: 10, sheep: 8, chicken: 4, pig: 10 };
export const PET_MAX_HUNGER = 20;
/** 吃一份食物加多少饥饿/生命——喂食一次就喂到饱的份数要靠它算。 */
export const PET_BITE_HUNGER = 2;
export const PET_BITE_HEALTH = 1;

export function petMaxHealth(species: PetStatSpecies): number {
  return PET_MAX_HEALTH[species] ?? PET_MAX_HEALTH.wolf;
}

// ---------------- 亲密度 ----------------

export const PET_AFFINITY_MAX = 100;

export type AffinityId = 'stranger' | 'familiar' | 'close' | 'intimate' | 'beloved';
export interface AffinityTier { min: number; id: AffinityId; label: string; }

/** 五段：陌生 / 熟悉 / 亲近 / 亲密 / 挚爱。只做阈值，不改数值本身。 */
export const AFFINITY_TIERS: readonly AffinityTier[] = [
  { min: 0, id: 'stranger', label: '陌生' },
  { min: 20, id: 'familiar', label: '熟悉' },
  { min: 40, id: 'close', label: '亲近' },
  { min: 60, id: 'intimate', label: '亲密' },
  { min: 80, id: 'beloved', label: '挚爱' },
] as const;

export function affinityTier(value: number): AffinityTier {
  const clamped = Math.max(0, Math.min(PET_AFFINITY_MAX, Math.round(value) || 0));
  let tier = AFFINITY_TIERS[0]!;
  for (const candidate of AFFINITY_TIERS) {
    if (clamped >= candidate.min) tier = candidate;
  }
  return tier;
}

/** 亲密度增减的全部口径集中在这里，AI 与存档共用同一套数字。 */
export const PET_AFFINITY_RULES = {
  /** 驯服成功瞬间的一次性奖励。 */
  tameBonus: 15,
  /** 摸头：每次 +3，同一只 60 秒内只算一次。 */
  patBonus: 3,
  patCooldownMs: 60_000,
  /** 喂食：每份 +1，每分钟最多累计 +5，避免一口气刷满。 */
  feedBonusPerBite: 1,
  feedBonusWindowMs: 60_000,
  feedBonusCap: 5,
  /** 抱起 / 放下各 +2，10 分钟内各只算一次。 */
  carryBonus: 2,
  carryCooldownMs: 600_000,
  /** 陪伴：驯服后不抱着每 5 分钟 +1，每天最多 +20。 */
  companyBonus: 1,
  companyIntervalMs: 300_000,
  companyDailyCap: 20,
  companyDayMs: 86_400_000,
  /** 饿到 0 时每 2 分钟 -1。 */
  starveDecay: 1,
  starveDecayMs: 120_000,
  /** 连续 6 小时没有任何互动 -5（按 6 小时结算，不会一次扣穿）。 */
  neglectDecay: 5,
  neglectMs: 21_600_000,
} as const;

// ---------------- 步态 ----------------

/** 每一步（一格）的时长；渲染层用同一份数字做补间，走起来才顺。 */
export const PET_STEP_MS: Record<PetStatSpecies, number> = {
  wolf: 300, cat: 320, cow: 460, sheep: 400, chicken: 250, pig: 380,
};

/** 畜种（牛/羊/鸡/猪）喂食繁殖规则，沿用原版饲料，桌面端做了缩短便于体验。 */
export type LivestockStatSpecies = 'cow' | 'sheep' | 'chicken' | 'pig';
export const LIVESTOCK_BREED_FOODS: Record<LivestockStatSpecies, readonly string[]> = {
  cow: ['wheat'],
  sheep: ['wheat'],
  chicken: ['wheat_seeds', 'beetroot_seeds', 'pumpkin_seeds', 'melon_seeds'],
  pig: ['carrot', 'potato', 'beetroot'],
};
/** 喂食后进入心动期，两只同种成年牲畜在心动期内靠近就生出幼崽（原版 30 秒）。 */
export const LIVESTOCK_LOVE_MS = 30_000;
/** 繁殖冷却（原版 5 分钟，桌面端压到 90 秒）。 */
export const LIVESTOCK_BREED_COOLDOWN_MS = 90_000;
/** 幼崽成长时间（原版 20 分钟，桌面端压到 3 分钟），到点自动成年。 */
export const LIVESTOCK_BABY_GROW_MS = 180_000;
export const LIVESTOCK_BABY_SCALE = 0.55;

/** 斜着走一步（col 与 row 同时变）的时长倍数：实际跨度是 √2 格。 */
export const PET_DIAG_FACTOR = 1.4142;

// ---------------- 待机小动作 ----------------

export type PetIdleAction = 'shake' | 'look' | 'tailswing';

export interface PetIdleSpec {
  id: PetIdleAction;
  /** 面板/提示里用的短中文名。 */
  label: string;
  durationMs: number;
  /** 亲密度达到这个值才会随机到它。 */
  minAffinity: number;
  /** 需要贴着史蒂夫（距离 ≤ 1 格）才有意义。 */
  needsNear?: boolean;
}

/** 站立姿态下能做的骨骼级小动作；坐姿不做这些（坐姿只有呼吸和甩尾）。 */
export const PET_IDLE_ACTIONS: readonly PetIdleSpec[] = [
  { id: 'shake', label: '抖毛', durationMs: 900, minAffinity: 0 },
  { id: 'look', label: '张望', durationMs: 1800, minAffinity: 0 },
  { id: 'tailswing', label: '甩尾', durationMs: 1500, minAffinity: 0 },
] as const;

/** 两次待机动作之间的随机间隔：亲密度越高越活泼。 */
export const PET_IDLE_GAP_MS = {
  low: [5000, 11_000] as [number, number],
  high: [3500, 8000] as [number, number],
  /** 达到这个亲密度就用 high 档间隔。 */
  highAt: 60,
} as const;
