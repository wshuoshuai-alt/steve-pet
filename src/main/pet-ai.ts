// 狼/猫行为 AI：纯逻辑、无副作用、可单测。所有时间在 now 参数里，不读 Date.now()。
// 目标：消除旧版"每 700ms 机械跳一格"的僵硬感——连续迈步 + 自然停顿 + 距离滞回。
// 亲密度、待机小动作也放在这里：AI 决定"什么时候做什么"，渲染层只负责演。
import {
  PET_AFFINITY_RULES,
  PET_DIAG_FACTOR,
  PET_IDLE_ACTIONS,
  PET_IDLE_GAP_MS,
  PET_MAX_HUNGER,
  PET_STEP_MS,
  petMaxHealth,
  type PetIdleAction,
  type PetIdleSpec,
} from '../shared/pet-stats';
import type { CatVariant } from '../shared/mc-catalog';

export type PetSpecies = 'wolf' | 'cat';
export type Mood = 'happy' | 'neutral' | 'hungry' | 'sleepy';

export interface PetBrain {
  species: PetSpecies;
  /** 猫的原版品种；狼没有。 */
  catVariant?: CatVariant;
  /** 用户给这只猫狗起的名字；AI 不关心，只负责不把它弄丢。 */
  name?: string;
  tame: boolean;
  sitting: boolean;
  /** 跟随开关：开=站立时跟着史蒂夫；关=站立时在附近自己游荡（坐姿不受影响）。 */
  followEnabled: boolean;
  col: number;
  row: number;
  facing: 1 | -1;
  mood: Mood;
  health: number;
  hunger: number;
  /** 亲密度 0-100：驯服/互动/陪伴涨，挨饿和长期不管会掉。 */
  affinity: number;
  /** 游荡：连续迈步剩余数；0 表示处在停顿段。 */
  stepsLeft: number;
  /** 这一段的方向：横向 -1/0/1 与纵向 -1/0/1（0 表示这一轴不动）。 */
  stepDir: -1 | 0 | 1;
  stepDirRow: -1 | 0 | 1;
  nextStepAt: number;
  pauseUntil: number;
  homeCol: number;
  homeRow: number;
  /** 互动反应（进食/抚摸），期间不游荡。 */
  reactUntil: number;
  reactionKind?: 'feed' | 'pet';
  /** 被抱起：跳过移动与生存衰减，世界层隐藏。 */
  carried: boolean;
  lastSurvivalAt: number;
  lastHungerAt: number;
  // ---- 亲密度结算时间戳（全部走 now，不读系统时间）----
  lastPatBonusAt: number;
  feedBonusWindowAt: number;
  feedBonusCount: number;
  lastCarryBonusAt: number;
  lastDropBonusAt: number;
  lastCompanyAt: number;
  companyToday: number;
  companyDayAt: number;
  lastAffinityDecayAt: number;
  /** 最近一次任何互动的时间，用于"6 小时没人理"衰减。 */
  lastTouchAt: number;
  // ---- 步态（渲染层用它把格子跳步补成连续移动）----
  moveFromCol: number;
  moveFromRow: number;
  moveStartedAt: number;
  // ---- 待机小动作调度 ----
  nextIdleAt: number;
  idleAction?: PetIdleAction;
  idleUntil: number;
}

export const PET_AI = {
  /** 连续迈步间隔。狼比猫快一点，符合直觉。 */
  stepMs: PET_STEP_MS as Record<PetSpecies, number>,
  /** 连续段步数上限。猫走得更短，动几下就歇。 */
  burst: { wolf: [1, 2], cat: [1, 2] } as Record<PetSpecies, [number, number]>,
  /** 停顿区间。短停顿让画面"活"，长停顿让它不闹。 */
  pauseMs: [3200, 9000] as [number, number],
  /** 跟随距离：超过 enter 开始靠近，进入 leave 才停；滞回防止左右横跳。 */
  followEnter: 3,
  followLeave: 1,
  /** 斜着走（col 与 row 同时变）时一步要更久：实际距离是 √2 格。 */
  diagFactor: PET_DIAG_FACTOR,
  /** 饥饿低于此值主动靠近史蒂夫并冒食物图标。 */
  hungryAt: 6,
  /** 饥饿每 4 分钟降 1 点，20 点满（满到见底约 80 分钟）。 */
  hungerTickMs: 240000,
  /** 空腹每 30 秒扣 1 点血。 */
  damageTickMs: 30000,
} as const;

export function newBrain(species: PetSpecies, col: number, row: number, now: number, catVariant?: CatVariant): PetBrain {
  return {
    species, catVariant: species === 'cat' ? catVariant : undefined,
    tame: false, sitting: false, followEnabled: true, col, row, facing: 1, mood: 'neutral',
    health: petMaxHealth(species), hunger: PET_MAX_HUNGER, affinity: 0,
    stepsLeft: 0, stepDir: 1, stepDirRow: 0, nextStepAt: now + 1200, pauseUntil: now + 900,
    homeCol: col, homeRow: row, reactUntil: 0, carried: false, lastSurvivalAt: now, lastHungerAt: now,
    lastPatBonusAt: now - PET_AFFINITY_RULES.patCooldownMs,
    feedBonusWindowAt: now, feedBonusCount: 0,
    lastCarryBonusAt: now - PET_AFFINITY_RULES.carryCooldownMs,
    lastDropBonusAt: now - PET_AFFINITY_RULES.carryCooldownMs,
    lastCompanyAt: now, companyToday: 0, companyDayAt: now,
    lastAffinityDecayAt: now,
    lastTouchAt: now,
    moveFromCol: col, moveFromRow: row, moveStartedAt: now - PET_STEP_MS[species],
    nextIdleAt: now + 6000, idleAction: undefined, idleUntil: 0,
  };
}

/** 可选随机源，测试时注入固定值。 */
type Rng = () => number;
const defaultRng: Rng = Math.random;

function clampAffinity(brain: PetBrain): void {
  brain.affinity = Math.max(0, Math.min(100, Math.round(brain.affinity)));
}

/** 统一加减入口：任何亲密度变化都必须从这里过，保证不越界。 */
export function grantAffinity(brain: PetBrain, amount: number): number {
  const before = brain.affinity;
  brain.affinity = before + amount;
  clampAffinity(brain);
  return brain.affinity - before;
}

/** 记录一次互动（摸头/喂食/抱起/放下），重置"多久没人理"的计时。 */
export function touchBrain(brain: PetBrain, now: number): void {
  brain.lastTouchAt = now;
}

/** 摸头奖励：+3，同一只 60 秒内只给一次。返回是否真的加了。 */
export function patAffinity(brain: PetBrain, now: number): boolean {
  touchBrain(brain, now);
  if (now - brain.lastPatBonusAt < PET_AFFINITY_RULES.patCooldownMs) return false;
  brain.lastPatBonusAt = now;
  grantAffinity(brain, PET_AFFINITY_RULES.patBonus);
  return true;
}

/** 喂食奖励：每份 +1，每分钟最多累计 +5。返回实际加到的点数。 */
export function feedAffinity(brain: PetBrain, bites: number, now: number): number {
  touchBrain(brain, now);
  if (now - brain.feedBonusWindowAt >= PET_AFFINITY_RULES.feedBonusWindowMs) {
    brain.feedBonusWindowAt = now;
    brain.feedBonusCount = 0;
  }
  const room = Math.max(0, PET_AFFINITY_RULES.feedBonusCap - brain.feedBonusCount);
  const earn = Math.max(0, Math.min(Math.floor(bites), room));
  if (earn <= 0) return 0;
  brain.feedBonusCount += earn;
  return grantAffinity(brain, earn * PET_AFFINITY_RULES.feedBonusPerBite);
}

/** 抱起 / 放下各自 +2，10 分钟内各只算一次。carried=true 是抱起。 */
export function carryAffinity(brain: PetBrain, now: number, carried: boolean): boolean {
  touchBrain(brain, now);
  const last = carried ? brain.lastCarryBonusAt : brain.lastDropBonusAt;
  if (now - last < PET_AFFINITY_RULES.carryCooldownMs) return false;
  if (carried) brain.lastCarryBonusAt = now;
  else brain.lastDropBonusAt = now;
  grantAffinity(brain, PET_AFFINITY_RULES.carryBonus);
  return true;
}

/** 驯服瞬间的一次性奖励。 */
export function tameAffinity(brain: PetBrain, now: number): void {
  brain.lastAffinityDecayAt = now;
  touchBrain(brain, now);
  grantAffinity(brain, PET_AFFINITY_RULES.tameBonus);
}

function pickPause(species: PetSpecies, rng: Rng): number {
  const [lo, hi] = PET_AI.pauseMs;
  const base = lo + rng() * (hi - lo);
  return species === 'cat' ? base * 1.5 : base;
}

function pickBurst(species: PetSpecies, rng: Rng): number {
  const [lo, hi] = PET_AI.burst[species];
  return lo + Math.floor(rng() * (hi - lo + 1));
}

function idleGap(brain: PetBrain, rng: Rng): number {
  const [lo, hi] = brain.affinity >= PET_IDLE_GAP_MS.highAt ? PET_IDLE_GAP_MS.high : PET_IDLE_GAP_MS.low;
  return lo + rng() * (hi - lo);
}

/** 挑一个当前允许的待机动作；亲密度不够/离史蒂夫太远的动作不参与抽取。 */
export function pickIdleAction(brain: PetBrain, distance: number, rng: Rng): PetIdleSpec | undefined {
  const pool = PET_IDLE_ACTIONS.filter((spec) =>
    brain.affinity >= spec.minAffinity && (!spec.needsNear || Math.abs(distance) <= PET_AI.followLeave));
  if (pool.length === 0) return undefined;
  return pool[Math.min(pool.length - 1, Math.floor(rng() * pool.length))];
}

/** 一次推进。返回 true 表示位置/朝向/状态有变，需要刷新快照。 */
export function stepBrain(
  brain: PetBrain,
  now: number,
  ctx: {
    feetCol: number;
    minCol: number;
    maxCol: number;
    /** 史蒂夫脚下所在行；和行范围一起给，宠物才会上下走。 */
    feetRow?: number;
    minRow?: number;
    maxRow?: number;
    occupied: (col: number, row: number) => boolean;
  },
  rng: Rng = defaultRng,
): boolean {
  let changed = false;

  // 抱在怀里时冻结所有 AI 与生存衰减，位置留在原格，放下后继续。
  if (brain.carried) return false;

  // 生存结算：与位置无关，始终跑。
  if (now - brain.lastSurvivalAt >= PET_AI.hungerTickMs) {
    const ticks = Math.floor((now - brain.lastSurvivalAt) / PET_AI.hungerTickMs);
    brain.lastSurvivalAt += ticks * PET_AI.hungerTickMs;
    brain.hunger = Math.max(0, brain.hunger - ticks);
    changed = true;
  }
  if (brain.hunger === 0 && now - brain.lastHungerAt >= PET_AI.damageTickMs) {
    const ticks = Math.floor((now - brain.lastHungerAt) / PET_AI.damageTickMs);
    brain.lastHungerAt += ticks * PET_AI.damageTickMs;
    brain.health = Math.max(0, brain.health - ticks);
    changed = true;
  } else if (brain.hunger > 0) {
    brain.lastHungerAt = now;
  }
  brain.mood = brain.hunger <= PET_AI.hungryAt ? 'hungry' : brain.sitting ? 'sleepy' : 'neutral';

  // ---- 亲密度结算 ----
  const affinityBefore = brain.affinity;
  // 陪伴：驯服后不在怀里，每 5 分钟 +1，每天封顶 20。
  if (brain.tame) {
    if (now - brain.companyDayAt >= PET_AFFINITY_RULES.companyDayMs) {
      brain.companyDayAt = now;
      brain.companyToday = 0;
    }
    if (brain.companyToday < PET_AFFINITY_RULES.companyDailyCap
      && now - brain.lastCompanyAt >= PET_AFFINITY_RULES.companyIntervalMs) {
      const ticks = Math.min(
        PET_AFFINITY_RULES.companyDailyCap - brain.companyToday,
        Math.floor((now - brain.lastCompanyAt) / PET_AFFINITY_RULES.companyIntervalMs),
      );
      brain.lastCompanyAt += ticks * PET_AFFINITY_RULES.companyIntervalMs;
      brain.companyToday += ticks;
      grantAffinity(brain, ticks * PET_AFFINITY_RULES.companyBonus);
    }
  }
  // 挨饿：饿到 0 每 2 分钟 -1（只在空腹时跑）。
  if (brain.hunger === 0 && now - brain.lastAffinityDecayAt >= PET_AFFINITY_RULES.starveDecayMs) {
    const ticks = Math.floor((now - brain.lastAffinityDecayAt) / PET_AFFINITY_RULES.starveDecayMs);
    brain.lastAffinityDecayAt += ticks * PET_AFFINITY_RULES.starveDecayMs;
    grantAffinity(brain, -ticks * PET_AFFINITY_RULES.starveDecay);
  } else if (brain.hunger > 0) {
    brain.lastAffinityDecayAt = now;
  }
  // 长期没人理：每 6 小时 -5，顺带把 lastTouchAt 推到达标时刻，不会一次扣穿。
  if (now - brain.lastTouchAt >= PET_AFFINITY_RULES.neglectMs) {
    const ticks = Math.floor((now - brain.lastTouchAt) / PET_AFFINITY_RULES.neglectMs);
    brain.lastTouchAt += ticks * PET_AFFINITY_RULES.neglectMs;
    grantAffinity(brain, -ticks * PET_AFFINITY_RULES.neglectDecay);
  }
  if (brain.affinity !== affinityBefore) changed = true;

  // 二维位置：col 是横向、row 是纵向（屏幕上向下为正）。
  // 只有世界层给了行范围才允许上下走；单测不传时保持纯水平的老行为。
  const rowsEnabled = ctx.minRow !== undefined && ctx.maxRow !== undefined;
  const feetRow = ctx.feetRow ?? brain.row;
  const distance = ctx.feetCol - brain.col;
  const rowDistance = rowsEnabled ? feetRow - brain.row : 0;
  const absDistance = Math.abs(distance);
  const absRowDistance = Math.abs(rowDistance);
  // 切比雪夫距离：任意一维贴到 1 格内就算"贴住了"，斜着贴近也算。
  const spread = Math.max(absDistance, absRowDistance);

  // 坐下：不移动，但驯服后持续朝向史蒂夫；有滞回区避免抖动。
  if (brain.sitting) {
    if (brain.tame) {
      if (absDistance >= 1) {
        const dir: 1 | -1 = distance > 0 ? 1 : -1;
        if (brain.facing !== dir) { brain.facing = dir; changed = true; }
      }
    }
    return changed;
  }

  // 互动反应期间定住，不做任何移动，也不插待机动作。
  if (now < brain.reactUntil) return changed;

  // 待机小动作播放中：定住，但不影响上面的生存/亲密度结算。
  if (brain.idleAction && now < brain.idleUntil) return changed;
  if (brain.idleAction) {
    // 动作演完，清标记；下一次动作时间已经在播完时就排好了。
    brain.idleAction = undefined;
    brain.idleUntil = 0;
    changed = true;
  }

  // 空闲到点：挑一个待机小动作。跟随时（距离 > 1）先走路，不做表演。
  const approaching = brain.tame && brain.followEnabled && spread > PET_AI.followLeave;
  if (!approaching && now >= brain.nextIdleAt && now >= brain.pauseUntil && now >= brain.nextStepAt) {
    const spec = pickIdleAction(brain, spread, rng);
    if (spec) {
      brain.idleAction = spec.id;
      brain.idleUntil = now + spec.durationMs;
      brain.nextIdleAt = brain.idleUntil + idleGap(brain, rng);
      brain.stepsLeft = 0;
      return true;
    }
  }

  if (now < brain.pauseUntil || now < brain.nextStepAt) return changed;

  // 跟随开：贴近史蒂夫就原地待着（不游荡）；跟随关：和野生一样在附近自己溜达。
  if (brain.tame && brain.followEnabled && spread <= PET_AI.followLeave) return changed;

  // 这一步想往哪走：跟随优先（两轴都差就斜着走），否则按游荡段的方向。
  let stepCol: -1 | 0 | 1 = brain.stepDir;
  let stepRow: -1 | 0 | 1 = rowsEnabled ? brain.stepDirRow : 0;
  if (approaching) {
    stepCol = absDistance >= 1 ? (distance > 0 ? 1 : -1) : 0;
    stepRow = absRowDistance >= 1 ? (rowDistance > 0 ? 1 : -1) : 0;
  } else if (brain.stepsLeft <= 0) {
    const picked = pickWanderDir(brain, rowsEnabled, rng);
    stepCol = picked.col;
    stepRow = picked.row;
    brain.stepsLeft = pickBurst(brain.species, rng);
    brain.stepDir = stepCol;
    brain.stepDirRow = stepRow;
  }

  const canStep = (dc: number, dr: number): boolean => {
    const col = brain.col + dc;
    const row = brain.row + dr;
    if (col < ctx.minCol || col > ctx.maxCol) return false;
    if (rowsEnabled && (row < ctx.minRow! || row > ctx.maxRow!)) return false;
    return !ctx.occupied(col, row);
  };

  // 斜着被挡住时拆成单轴：障碍物前不会一卡就是好几秒。
  if (!canStep(stepCol, stepRow)) {
    if (stepCol !== 0 && stepRow !== 0 && canStep(stepCol, 0)) {
      stepRow = 0;
    } else if (stepCol !== 0 && stepRow !== 0 && canStep(0, stepRow)) {
      stepCol = 0;
    } else if (!canStep(stepCol, stepRow)) {
      brain.stepsLeft = 0;
      brain.pauseUntil = now + pickPause(brain.species, rng);
      return changed;
    }
  }

  // 记下这一格的起点与起步时间：渲染层据此把 64px 的格子跳步补成连续移动。
  brain.moveFromCol = brain.col;
  brain.moveFromRow = brain.row;
  brain.moveStartedAt = now;
  brain.col += stepCol;
  brain.row += stepRow;
  // 纯上下走的时候保持原朝向，不要无意义地翻面。
  if (stepCol !== 0) brain.facing = stepCol > 0 ? 1 : -1;
  brain.stepsLeft = Math.max(0, brain.stepsLeft - 1);
  // 跟随中不停顿；游荡段结束才休息。斜着走一步要更久（对角距离 1.414 格）。
  const diagonal = stepCol !== 0 && stepRow !== 0;
  brain.nextStepAt = now + PET_AI.stepMs[brain.species] * (diagonal ? PET_AI.diagFactor : 1);
  if (brain.stepsLeft === 0 && !approaching) {
    brain.pauseUntil = now + pickPause(brain.species, rng);
  }
  changed = true;
  return changed;
}

/** 游荡方向：八向随机；离家（homeCol/homeRow）超过 4 格就往回走，不会越走越远。 */
function pickWanderDir(brain: PetBrain, rowsEnabled: boolean, rng: Rng): { col: -1 | 0 | 1; row: -1 | 0 | 1 } {
  if (!rowsEnabled) {
    if (Math.abs(brain.col - brain.homeCol) >= 4) {
      return { col: brain.col > brain.homeCol ? -1 : 1, row: 0 };
    }
    return { col: rng() < 0.5 ? -1 : 1, row: 0 };
  }
  const relX = brain.col - brain.homeCol;
  const relY = brain.row - brain.homeRow;
  if (Math.abs(relX) >= 4 || Math.abs(relY) >= 4) {
    return {
      col: Math.abs(relX) >= 4 ? (relX > 0 ? -1 : 1) : 0,
      row: Math.abs(relY) >= 4 ? (relY > 0 ? -1 : 1) : 0,
    };
  }
  // 八向：上下左右 + 四个斜向，权重相同。
  const dirs: Array<{ col: -1 | 0 | 1; row: -1 | 0 | 1 }> = [
    { col: 1, row: 0 }, { col: 1, row: 1 }, { col: 0, row: 1 }, { col: -1, row: 1 },
    { col: -1, row: 0 }, { col: -1, row: -1 }, { col: 0, row: -1 }, { col: 1, row: -1 },
  ];
  const index = Math.min(dirs.length - 1, Math.floor(rng() * dirs.length));
  return dirs[index]!;
}
