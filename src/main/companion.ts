import path from 'node:path';
import type { CompanionAchievement, CompanionFocus, CompanionSnapshot } from '../shared/contracts';
import { atomicWriteJson, readValidatedJson } from './persistence';
import { localDateKey } from './data-validation';

const FOCUS_LIMIT_MINUTES = 120;

const ACHIEVEMENT_DEFS: Array<Pick<CompanionAchievement, 'id' | 'title' | 'desc' | 'category' | 'rarity'>> = [
  { id: 'first_focus', title: '第一次专注', desc: '陪史蒂夫安静地做完一轮专注。', category: '专注', rarity: '普通' },
  { id: 'focus_3', title: '三连专注', desc: '累计完成 3 轮专注。', category: '专注', rarity: '普通' },
  { id: 'focus_10', title: '专注矿工', desc: '累计完成 10 轮专注。', category: '专注', rarity: '稀有' },
  { id: 'streak_3', title: '连续三天', desc: '连续 3 天完成至少一轮专注。', category: '专注', rarity: '史诗' },
  { id: 'first_mine', title: '第一次挖矿', desc: '在桌面方块世界挖掉第一个方块。', category: '世界', rarity: '普通' },
  { id: 'first_place', title: '第一次搭建', desc: '把第一个方块放到桌面上。', category: '世界', rarity: '普通' },
  { id: 'first_tnt', title: '第一次引爆', desc: '第一次点燃 TNT，并让它炸开。', category: '世界', rarity: '稀有' },
  { id: 'first_fluid', title: '第一次收水', desc: '用空桶收起一个水源或岩浆源。', category: '世界', rarity: '稀有' },
];

function dateKeyOffset(offsetDays: number): string {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  return localDateKey(date);
}

function parseFocus(value: unknown): CompanionFocus {
  const empty: CompanionFocus = {
    active: false,
    mode: 'focus',
    minutes: 25,
    startedAt: 0,
    endsAt: 0,
    completedCount: 0,
    streak: 0,
    lastCompletedDate: '',
  };
  if (!value || typeof value !== 'object') return empty;
  const record = value as Record<string, unknown>;
  const minutes = typeof record.minutes === 'number' && Number.isFinite(record.minutes) ? Math.round(record.minutes) : 25;
  return {
    active: record.active === true,
    mode: record.mode === 'break' ? 'break' : 'focus',
    minutes: Math.min(FOCUS_LIMIT_MINUTES, Math.max(1, minutes)),
    startedAt: typeof record.startedAt === 'number' && Number.isFinite(record.startedAt) ? record.startedAt : 0,
    endsAt: typeof record.endsAt === 'number' && Number.isFinite(record.endsAt) ? record.endsAt : 0,
    completedCount: typeof record.completedCount === 'number' && Number.isFinite(record.completedCount) ? Math.max(0, Math.round(record.completedCount)) : 0,
    streak: typeof record.streak === 'number' && Number.isFinite(record.streak) ? Math.max(0, Math.round(record.streak)) : 0,
    lastCompletedDate: typeof record.lastCompletedDate === 'string' ? record.lastCompletedDate : '',
  };
}

function parseAchievements(value: unknown): CompanionAchievement[] {
  const unlocked = new Map<string, string>();
  if (Array.isArray(value)) {
    for (const item of value) {
      if (!item || typeof item !== 'object') continue;
      const record = item as Record<string, unknown>;
      if (typeof record.id !== 'string' || typeof record.unlockedAt !== 'string') continue;
      if (ACHIEVEMENT_DEFS.some((def) => def.id === record.id)) unlocked.set(record.id, record.unlockedAt);
    }
  }
  return ACHIEVEMENT_DEFS.map((def) => ({ ...def, unlockedAt: unlocked.get(def.id) }));
}

interface PersistedCompanion {
  focus: CompanionFocus;
  achievements: CompanionAchievement[];
  xp: number;
}

function parseXp(value: unknown): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : 0;
  return Math.max(0, Math.min(9_999_999, n));
}

function parsePersisted(value: unknown): PersistedCompanion {
  const record = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const stats = record.stats && typeof record.stats === 'object' ? record.stats as Record<string, unknown> : {};
  return {
    focus: parseFocus(record.focus),
    achievements: parseAchievements(record.achievements),
    xp: parseXp(record.xp ?? stats.xp),
  };
}

export function companionFilePath(userData: string): string {
  return path.join(userData, 'companion.json');
}

export class CompanionStore {
  private focus: CompanionFocus;
  private achievements: CompanionAchievement[];
  private xp = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private disposed = false;

  events: {
    onChange?: (snapshot: CompanionSnapshot) => void;
    onFocusDue?: (data: { mode: CompanionFocus['mode']; minutes: number; completedCount: number; streak: number }) => void;
    onAchievement?: (achievement: CompanionAchievement) => void;
  } = {};

  constructor(private readonly filePath: string) {
    this.focus = parseFocus(undefined);
    this.achievements = parseAchievements([]);
  }

  async load(): Promise<void> {
    const persisted = await readValidatedJson(this.filePath, {
      focus: parseFocus(undefined),
      achievements: parseAchievements([]),
      xp: 0,
    }, parsePersisted);
    this.focus = persisted.focus;
    this.achievements = persisted.achievements;
    this.xp = persisted.xp;
    await this.resumeTimer();
    // 旧版任务板已经删除：第一次启动就把存档里的 tasks 字段清掉，只保留专注/成就/XP。
    await this.persist();
  }

  snapshot(): CompanionSnapshot {
    return {
      focus: { ...this.focus },
      achievements: this.achievements.map((achievement) => ({
        ...achievement,
        ...(achievement.unlockedAt
          ? { progress: 100 }
          : (() => {
            const progress = this.achievementProgress(achievement.id);
            return progress === undefined ? {} : { progress };
          })()),
      })),
      stats: {
        achievementsUnlocked: this.achievements.filter((achievement) => Boolean(achievement.unlockedAt)).length,
        xp: this.xp,
      },
    };
  }

  /** 成就进度：只给可累计的成就算，世界类一次性成就不显示进度条。 */
  private achievementProgress(id: string): number | undefined {
    const pct = (value: number, target: number): number => Math.max(0, Math.min(100, Math.round((value / target) * 100)));
    switch (id) {
      case 'focus_3': return pct(this.focus.completedCount, 3);
      case 'focus_10': return pct(this.focus.completedCount, 10);
      case 'streak_3': return pct(this.focus.streak, 3);
      default: return undefined;
    }
  }

  async startFocus(minutes: number, mode: CompanionFocus['mode'] = 'focus'): Promise<CompanionSnapshot> {
    const safeMinutes = Math.min(FOCUS_LIMIT_MINUTES, Math.max(1, Math.round(minutes)));
    this.clearTimer();
    this.focus = {
      ...this.focus,
      active: true,
      mode,
      minutes: safeMinutes,
      startedAt: Date.now(),
      endsAt: Date.now() + safeMinutes * 60_000,
    };
    this.scheduleTimer();
    await this.persist();
    this.emitChange();
    return this.snapshot();
  }

  async cancelFocus(): Promise<CompanionSnapshot> {
    this.clearTimer();
    this.focus = { ...this.focus, active: false, startedAt: 0, endsAt: 0 };
    await this.persist();
    this.emitChange();
    return this.snapshot();
  }

  async startBreak(): Promise<CompanionSnapshot> {
    return this.startFocus(5, 'break');
  }

  unlock(id: string): CompanionAchievement | undefined {
    const achievement = this.achievements.find((item) => item.id === id);
    if (!achievement || achievement.unlockedAt) return undefined;
    achievement.unlockedAt = new Date().toISOString();
    this.events.onAchievement?.({ ...achievement });
    void this.persist();
    this.emitChange();
    return { ...achievement };
  }

  dispose(): void {
    this.disposed = true;
    this.clearTimer();
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
  }

  private scheduleTimer(): void {
    this.clearTimer();
    if (!this.focus.active) return;
    this.timer = setTimeout(() => {
      void this.finishFocus();
    }, Math.max(0, this.focus.endsAt - Date.now()));
  }

  private async resumeTimer(): Promise<void> {
    if (!this.focus.active) return;
    if (this.focus.endsAt <= Date.now()) {
      // 上次退出/关机时残留的一轮专注：静默作废，不在下次启动时弹「专注完成」卡。
      this.focus = { ...this.focus, active: false, startedAt: 0, endsAt: 0 };
      await this.persist();
      this.emitChange();
      return;
    }
    this.scheduleTimer();
  }

  private async finishFocus(): Promise<void> {
    if (this.disposed || !this.focus.active) return;
    this.clearTimer();
    const completedMode = this.focus.mode;
    const minutes = this.focus.minutes;
    this.focus = { ...this.focus, active: false, startedAt: 0, endsAt: 0 };
    if (completedMode === 'focus') {
      const today = localDateKey(new Date());
      if (this.focus.lastCompletedDate !== today) {
        const yesterday = dateKeyOffset(-1);
        this.focus.streak = this.focus.lastCompletedDate === yesterday ? this.focus.streak + 1 : 1;
        this.focus.lastCompletedDate = today;
      }
      this.focus.completedCount += 1;
      if (this.focus.completedCount >= 1) this.unlock('first_focus');
      if (this.focus.completedCount >= 3) this.unlock('focus_3');
      if (this.focus.completedCount >= 10) this.unlock('focus_10');
      if (this.focus.streak >= 3) this.unlock('streak_3');
    }
    await this.persist();
    this.emitChange();
    this.events.onFocusDue?.({
      mode: completedMode,
      minutes,
      completedCount: this.focus.completedCount,
      streak: this.focus.streak,
    });
  }

  private emitChange(): void {
    if (this.disposed) return;
    this.events.onChange?.(this.snapshot());
  }

  private async persist(): Promise<void> {
    if (this.disposed) return;
    await atomicWriteJson(this.filePath, this.snapshot());
  }
}
