import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type {
  CompanionAchievement,
  CompanionFocus,
  CompanionSnapshot,
  CompanionTask,
  CompanionTaskCategory,
  CompanionSubtask,
} from '../shared/contracts';
import { atomicWriteJson, readValidatedJson } from './persistence';
import { localDateKey } from './data-validation';

const FOCUS_LIMIT_MINUTES = 60;

const ACHIEVEMENT_DEFS: Array<Pick<CompanionAchievement, 'id' | 'title' | 'desc'>> = [
  { id: 'first_focus', title: '第一次专注', desc: '陪史蒂夫安静地做完一轮专注。' },
  { id: 'focus_3', title: '三连专注', desc: '累计完成 3 轮专注。' },
  { id: 'focus_10', title: '专注矿工', desc: '累计完成 10 轮专注。' },
  { id: 'task_3', title: '任务清单起步', desc: '完成 3 个 Minecraft 小任务。' },
  { id: 'streak_3', title: '连续三天', desc: '连续 3 天完成至少一轮专注。' },
  { id: 'first_mine', title: '第一次挖矿', desc: '在桌面方块世界挖掉第一个方块。' },
  { id: 'first_place', title: '第一次搭建', desc: '把第一个方块放到桌面上。' },
  { id: 'first_tnt', title: '第一次引爆', desc: '第一次点燃 TNT，并让它炸开。' },
  { id: 'first_fluid', title: '第一次收水', desc: '用空桶收起一个水源或岩浆源。' },
];

function dateKeyOffset(offsetDays: number): string {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  return localDateKey(date);
}

function isTaskCategory(value: unknown): value is CompanionTaskCategory {
  return value === '生存' || value === '建造' || value === '探索' || value === '生活';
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

function parseSubtasks(value: unknown): CompanionSubtask[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const items = value.filter((item): item is CompanionSubtask => {
    if (!item || typeof item !== 'object') return false;
    const record = item as Record<string, unknown>;
    return typeof record.id === 'string' && typeof record.title === 'string' && Boolean(record.title.trim());
  }).slice(0, 12).map((item) => ({ id: item.id, title: item.title.trim().slice(0, 48), done: Boolean(item.done) }));
  return items.length > 0 ? items : undefined;
}

function parseTasks(value: unknown): CompanionTask[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is CompanionTask => {
    if (!item || typeof item !== 'object') return false;
    const record = item as Record<string, unknown>;
    return typeof record.id === 'string'
      && typeof record.title === 'string'
      && Boolean(record.title.trim())
      && isTaskCategory(record.category)
      && typeof record.createdAt === 'string';
  }).map((item) => {
    const record = item as unknown as Record<string, unknown>;
    const dueAt = typeof record.dueAt === 'string' && Number.isFinite(Date.parse(record.dueAt)) ? record.dueAt : undefined;
    const priority: 'low' | 'high' | undefined = record.priority === 'low' || record.priority === 'high' ? record.priority : undefined;
    const subtasks = parseSubtasks(record.subtasks);
    const reminder = Array.isArray(record.remindedAt)
      ? record.remindedAt.filter((entry): entry is string => typeof entry === 'string').slice(-20)
      : undefined;
    return {
      ...item,
      ...(dueAt ? { dueAt } : {}),
      ...(priority ? { priority } : {}),
      ...(subtasks ? { subtasks } : {}),
      ...(reminder && reminder.length > 0 ? { remindedAt: reminder } : {}),
    };
  }).slice(-80);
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
  tasks: CompanionTask[];
  achievements: CompanionAchievement[];
}

function parsePersisted(value: unknown): PersistedCompanion {
  const record = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  return {
    focus: parseFocus(record.focus),
    tasks: parseTasks(record.tasks),
    achievements: parseAchievements(record.achievements),
  };
}

export function companionFilePath(userData: string): string {
  return path.join(userData, 'companion.json');
}

/** 子任务推导进度；没有子任务时返回 undefined（不显示进度条）。 */
export function taskProgress(task: CompanionTask): number | undefined {
  const subtasks = task.subtasks ?? [];
  if (subtasks.length === 0) return undefined;
  return Math.round((subtasks.filter((item) => item.done).length / subtasks.length) * 100);
}

export class CompanionStore {
  private focus: CompanionFocus;
  private tasks: CompanionTask[];
  private achievements: CompanionAchievement[];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private disposed = false;

  events: {
    onChange?: (snapshot: CompanionSnapshot) => void;
    onFocusDue?: (data: { mode: CompanionFocus['mode']; minutes: number; completedCount: number; streak: number }) => void;
    onAchievement?: (achievement: CompanionAchievement) => void;
  } = {};

  constructor(private readonly filePath: string) {
    this.focus = parseFocus(undefined);
    this.tasks = [];
    this.achievements = parseAchievements([]);
  }

  async load(): Promise<void> {
    const persisted = await readValidatedJson(this.filePath, {
      focus: parseFocus(undefined),
      tasks: [],
      achievements: parseAchievements([]),
    }, parsePersisted);
    this.focus = persisted.focus;
    this.tasks = persisted.tasks;
    this.achievements = persisted.achievements;
    this.resumeTimer();
  }

  snapshot(): CompanionSnapshot {
    const doneTasks = this.tasks.filter((task) => task.done).length;
    return {
      focus: { ...this.focus },
      tasks: this.tasks.map((task) => ({ ...task })),
      achievements: this.achievements.map((achievement) => ({ ...achievement })),
      stats: {
        tasksDone: doneTasks,
        tasksTotal: this.tasks.length,
        achievementsUnlocked: this.achievements.filter((achievement) => Boolean(achievement.unlockedAt)).length,
      },
    };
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

  async addTask(
    title: string,
    category: CompanionTaskCategory,
    meta: { dueAt?: string; priority?: 'low' | 'normal' | 'high'; note?: string } = {},
  ): Promise<CompanionSnapshot> {
    const clean = title.trim().slice(0, 48);
    if (!clean) return this.snapshot();
    const dueAt = meta.dueAt && Number.isFinite(Date.parse(meta.dueAt)) ? new Date(meta.dueAt).toISOString() : undefined;
    this.tasks.push({
      id: randomUUID(),
      title: clean,
      category,
      done: false,
      createdAt: new Date().toISOString(),
      ...(dueAt ? { dueAt } : {}),
      ...(meta.priority && meta.priority !== 'normal' ? { priority: meta.priority } : {}),
      ...(meta.note && meta.note.trim() ? { note: meta.note.trim().slice(0, 120) } : {}),
    });
    this.tasks = this.tasks.slice(-80);
    await this.persist();
    this.emitChange();
    return this.snapshot();
  }

  /** 子任务：加 / 勾 / 删；进度由子任务推导，不单独存百分比。 */
  async addSubtask(taskId: string, title: string): Promise<CompanionSnapshot> {
    const task = this.tasks.find((item) => item.id === taskId);
    const clean = title.trim().slice(0, 48);
    if (!task || !clean) return this.snapshot();
    task.subtasks = [...(task.subtasks ?? []), { id: randomUUID(), title: clean, done: false }].slice(0, 12);
    await this.persist();
    this.emitChange();
    return this.snapshot();
  }

  async toggleSubtask(taskId: string, subtaskId: string): Promise<CompanionSnapshot> {
    const task = this.tasks.find((item) => item.id === taskId);
    const subtask = task?.subtasks?.find((item) => item.id === subtaskId);
    if (!task || !subtask) return this.snapshot();
    subtask.done = !subtask.done;
    await this.persist();
    this.emitChange();
    return this.snapshot();
  }

  async removeSubtask(taskId: string, subtaskId: string): Promise<CompanionSnapshot> {
    const task = this.tasks.find((item) => item.id === taskId);
    if (!task) return this.snapshot();
    task.subtasks = (task.subtasks ?? []).filter((item) => item.id !== subtaskId);
    await this.persist();
    this.emitChange();
    return this.snapshot();
  }

  async markReminded(taskId: string, milestone: string): Promise<void> {
    const task = this.tasks.find((item) => item.id === taskId);
    if (!task) return;
    task.remindedAt = [...(task.remindedAt ?? []), milestone].slice(-20);
    await this.persist();
  }

  taskById(id: string): CompanionTask | undefined {
    const task = this.tasks.find((item) => item.id === id);
    return task ? { ...task } : undefined;
  }

  async toggleTask(id: string): Promise<CompanionSnapshot> {
    const task = this.tasks.find((item) => item.id === id);
    if (!task) return this.snapshot();
    task.done = !task.done;
    task.completedAt = task.done ? new Date().toISOString() : undefined;
    if (task.done) {
      const done = this.tasks.filter((item) => item.done).length;
      if (done >= 3) this.unlock('task_3');
    }
    await this.persist();
    this.emitChange();
    return this.snapshot();
  }

  async removeTask(id: string): Promise<CompanionSnapshot> {
    this.tasks = this.tasks.filter((task) => task.id !== id);
    await this.persist();
    this.emitChange();
    return this.snapshot();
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

  private resumeTimer(): void {
    if (this.focus.active && this.focus.endsAt <= Date.now()) {
      void this.finishFocus();
    } else if (this.focus.active) {
      this.scheduleTimer();
    }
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
