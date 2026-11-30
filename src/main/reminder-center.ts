import type { CardActionId, CardKind, CardStatus, CompanionFocus, Reminder, ReminderCard, ReminderPrefs } from '../shared/contracts';

export const MAX_SNOOZE_COUNT = 3;
export const DEFAULT_SNOOZE_PRESETS = [5, 10, 30];

export const DEFAULT_REMINDER_PREFS: ReminderPrefs = {
  quietHours: { enabled: true, start: '22:30', end: '08:00' },
  snoozePresets: DEFAULT_SNOOZE_PRESETS,
  focusPresets: [25, 45, 60],
  taskLeadMinutes: 10,
  maxCardsOnScreen: 3,
  dedupeWindowMinutes: 5,
  silentWhenFullscreen: true,
};

const CARD_KINDS: CardKind[] = ['custom', 'focus', 'break', 'achievement', 'task', 'anniversary'];
const CARD_STATUSES: CardStatus[] = ['pending', 'snoozed', 'done', 'dismissed'];
const CARD_ACTIONS: CardActionId[] = ['complete', 'snooze', 'dismiss', 'break5', 'nextRound'];

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

function clampText(value: string, max: number): string {
  return value.trim().slice(0, max);
}

function isIso(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

/** 提醒偏好：缺字段一律回落到默认值，坏数据不传染。 */
export function parseReminderPrefs(value: unknown): ReminderPrefs {
  const record = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const quiet = record.quietHours && typeof record.quietHours === 'object'
    ? record.quietHours as Record<string, unknown>
    : {};
  const start = typeof quiet.start === 'string' && HHMM.test(quiet.start) ? quiet.start : DEFAULT_REMINDER_PREFS.quietHours.start;
  const end = typeof quiet.end === 'string' && HHMM.test(quiet.end) ? quiet.end : DEFAULT_REMINDER_PREFS.quietHours.end;
  const presets = Array.isArray(record.snoozePresets)
    ? record.snoozePresets.filter((item): item is number => typeof item === 'number' && Number.isFinite(item) && item >= 1 && item <= 720).slice(0, 5)
    : [];
  const focusPresets = Array.isArray(record.focusPresets)
    ? record.focusPresets.filter((item): item is number => typeof item === 'number' && Number.isFinite(item) && item >= 1 && item <= 120).slice(0, 5)
    : [];
  const positive = (input: unknown, fallback: number, min: number, max: number): number =>
    typeof input === 'number' && Number.isFinite(input) ? Math.min(max, Math.max(min, Math.round(input))) : fallback;
  return {
    quietHours: {
      enabled: typeof quiet.enabled === 'boolean' ? quiet.enabled : DEFAULT_REMINDER_PREFS.quietHours.enabled,
      start,
      end,
    },
    snoozePresets: presets.length > 0 ? presets : [...DEFAULT_SNOOZE_PRESETS],
    focusPresets: focusPresets.length > 0 ? focusPresets : [...DEFAULT_REMINDER_PREFS.focusPresets],
    taskLeadMinutes: positive(record.taskLeadMinutes, DEFAULT_REMINDER_PREFS.taskLeadMinutes, 0, 120),
    maxCardsOnScreen: positive(record.maxCardsOnScreen, DEFAULT_REMINDER_PREFS.maxCardsOnScreen, 1, 6),
    dedupeWindowMinutes: positive(record.dedupeWindowMinutes, DEFAULT_REMINDER_PREFS.dedupeWindowMinutes, 0, 120),
    silentWhenFullscreen: typeof record.silentWhenFullscreen === 'boolean' ? record.silentWhenFullscreen : DEFAULT_REMINDER_PREFS.silentWhenFullscreen,
  };
}

export function mergeReminderPrefs(current: ReminderPrefs, patch: unknown): ReminderPrefs {
  if (!patch || typeof patch !== 'object') return current;
  const record = patch as Record<string, unknown>;
  const merged: Record<string, unknown> = { ...current };
  if (record.quietHours && typeof record.quietHours === 'object') {
    merged.quietHours = { ...current.quietHours, ...(record.quietHours as Record<string, unknown>) };
  }
  for (const key of ['snoozePresets', 'focusPresets', 'taskLeadMinutes', 'maxCardsOnScreen', 'dedupeWindowMinutes', 'silentWhenFullscreen'] as const) {
    if (record[key] !== undefined) merged[key] = record[key];
  }
  return parseReminderPrefs(merged);
}

/** 旧版 reminders.json（裸数组）→ 提醒卡；id 保持不变，方便和小屋列表对齐。 */
export function migrateLegacyReminders(value: unknown): ReminderCard[] {
  if (!Array.isArray(value)) return [];
  const now = new Date().toISOString();
  const cards: ReminderCard[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    if (typeof record.id !== 'string' || !record.id) continue;
    if (typeof record.text !== 'string' || !record.text.trim()) continue;
    if (!isIso(record.dueAt)) continue;
    cards.push({
      id: record.id,
      kind: 'custom',
      title: '提醒',
      body: clampText(record.text, 120),
      dueAt: new Date(record.dueAt).toISOString(),
      createdAt: isIso(record.createdAt) ? new Date(record.createdAt).toISOString() : now,
      status: 'pending',
      priority: 0,
      actions: ['complete', 'snooze', 'dismiss'],
    });
  }
  return cards.slice(-60);
}

/** 读取 cards.json：坏卡直接丢，不让一条脏数据把队列弄挂。 */
export function parseCards(value: unknown): ReminderCard[] {
  if (!Array.isArray(value)) return [];
  const cards: ReminderCard[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    if (typeof record.id !== 'string' || !record.id) continue;
    if (typeof record.kind !== 'string' || !CARD_KINDS.includes(record.kind as CardKind)) continue;
    if (typeof record.status !== 'string' || !CARD_STATUSES.includes(record.status as CardStatus)) continue;
    if (!isIso(record.dueAt) || !isIso(record.createdAt)) continue;
    if (typeof record.body !== 'string' || !record.body.trim()) continue;
    const actions = Array.isArray(record.actions)
      ? record.actions.filter((action): action is CardActionId => typeof action === 'string' && CARD_ACTIONS.includes(action as CardActionId))
      : [];
    cards.push({
      id: record.id,
      kind: record.kind as CardKind,
      title: typeof record.title === 'string' && record.title.trim() ? clampText(record.title, 24) : '提醒',
      body: clampText(record.body, 120),
      dueAt: new Date(record.dueAt).toISOString(),
      createdAt: new Date(record.createdAt).toISOString(),
      status: record.status as CardStatus,
      priority: record.priority === 2 ? 2 : record.priority === 1 ? 1 : 0,
      ...(typeof record.percent === 'number' && Number.isFinite(record.percent)
        ? { percent: Math.max(0, Math.min(100, Math.round(record.percent))) } : {}),
      ...(isIso(record.snoozeUntil) ? { snoozeUntil: new Date(record.snoozeUntil).toISOString() } : {}),
      ...(typeof record.snoozeCount === 'number' && Number.isFinite(record.snoozeCount) && record.snoozeCount > 0
        ? { snoozeCount: Math.min(MAX_SNOOZE_COUNT, Math.round(record.snoozeCount)) } : {}),
      ...(typeof record.sourceId === 'string' && record.sourceId ? { sourceId: record.sourceId.slice(0, 100) } : {}),
      ...(typeof record.minutes === 'number' && Number.isFinite(record.minutes) && record.minutes > 0
        ? { minutes: Math.min(120, Math.round(record.minutes)) } : {}),
      actions: actions.length > 0 ? actions : ['complete', 'snooze', 'dismiss'],
    });
  }
  // 已结束的卡片只留最近 20 条，避免文件无限长大。
  const active = cards.filter((card) => card.status === 'pending' || card.status === 'snoozed');
  const finished = cards.filter((card) => card.status === 'done' || card.status === 'dismissed').slice(-20);
  return [...finished, ...active];
}

export function createCustomCard(input: { id: string; text: string; dueAt: string; createdAt?: string }): ReminderCard {
  const now = new Date().toISOString();
  return {
    id: input.id,
    kind: 'custom',
    title: '提醒',
    body: clampText(input.text, 120),
    dueAt: new Date(input.dueAt).toISOString(),
    createdAt: input.createdAt ?? now,
    status: 'pending',
    priority: 0,
    actions: ['complete', 'snooze', 'dismiss'],
  };
}

/** 专注 / 休息结束卡：带「完成本轮 / 休息 5 分钟 / 再来一轮」三个动作。 */
export function createFocusCard(
  data: { mode: CompanionFocus['mode']; minutes: number; completedCount: number; streak: number },
  id: string,
  now = new Date(),
): ReminderCard {
  const isBreak = data.mode === 'break';
  return {
    id,
    kind: isBreak ? 'break' : 'focus',
    title: isBreak ? '休息结束' : '专注完成',
    body: isBreak
      ? `休息 ${data.minutes} 分钟结束，回来继续吧。`
      : `专注 ${data.minutes} 分钟完成！已完成 ${data.completedCount} 轮，连续 ${data.streak} 天。`,
    dueAt: now.toISOString(),
    createdAt: now.toISOString(),
    status: 'pending',
    priority: 1,
    minutes: data.minutes,
    actions: isBreak ? ['nextRound', 'dismiss'] : ['complete', 'break5', 'nextRound'],
  };
}

function minutesOfDay(hhmm: string): number {
  const [hour, minute] = hhmm.split(':').map(Number);
  return (hour ?? 0) * 60 + (minute ?? 0);
}

/** 静默时段（支持跨夜，如 22:30–08:00）。 */
export function isQuietAt(prefs: ReminderPrefs, now: Date): boolean {
  if (!prefs.quietHours.enabled) return false;
  const start = minutesOfDay(prefs.quietHours.start);
  const end = minutesOfDay(prefs.quietHours.end);
  if (start === end) return false;
  const current = now.getHours() * 60 + now.getMinutes();
  return start < end ? current >= start && current < end : current >= start || current < end;
}

/** 静默时段的结束时刻（用于「明早补弹」定时器）。 */
export function quietEndAt(prefs: ReminderPrefs, now: Date): Date {
  const end = minutesOfDay(prefs.quietHours.end);
  const result = new Date(now);
  result.setHours(Math.floor(end / 60), end % 60, 0, 0);
  if (result.getTime() <= now.getTime()) result.setDate(result.getDate() + 1);
  return result;
}

export function isDue(card: ReminderCard, now = new Date()): boolean {
  if (card.status !== 'pending' && card.status !== 'snoozed') return false;
  const at = card.status === 'snoozed' && card.snoozeUntil ? card.snoozeUntil : card.dueAt;
  return Date.parse(at) <= now.getTime();
}

export function sortCards(cards: ReminderCard[]): ReminderCard[] {
  return [...cards].sort((a, b) => {
    if (a.priority !== b.priority) return b.priority - a.priority;
    return Date.parse(a.dueAt) - Date.parse(b.dueAt);
  });
}

export function dueCards(cards: ReminderCard[], now = new Date(), limit = 99): ReminderCard[] {
  const due = cards.filter((card) => isDue(card, now));
  return sortCards(due).slice(0, limit);
}

/** 同一来源 + 同一正文在窗口期内重复出现时不再造新卡。 */
export function dedupeHit(cards: ReminderCard[], candidate: Pick<ReminderCard, 'kind' | 'body'> & { sourceId?: string }, windowMinutes: number, now = new Date()): ReminderCard | undefined {
  if (windowMinutes <= 0) return undefined;
  const cutoff = now.getTime() - windowMinutes * 60_000;
  return cards.find((card) => card.kind === candidate.kind
    && card.body === candidate.body
    && card.sourceId === candidate.sourceId
    && Date.parse(card.createdAt) >= cutoff);
}

/** 稍后：最多 3 次；超过就不再接受。 */
export function snoozeCard(card: ReminderCard, minutes: number, now = new Date()): { card: ReminderCard; ok: boolean } {
  const count = card.snoozeCount ?? 0;
  if (count >= MAX_SNOOZE_COUNT) return { card, ok: false };
  const safeMinutes = Math.min(720, Math.max(1, Math.round(minutes)));
  const until = new Date(now.getTime() + safeMinutes * 60_000).toISOString();
  return {
    ok: true,
    card: { ...card, status: 'snoozed', snoozeUntil: until, snoozeCount: count + 1 },
  };
}

/** 定时器到点后把 snoozed 卡转回 pending，dueAt 改成「现在」。 */
export function reviveCard(card: ReminderCard, now = new Date()): ReminderCard {
  if (card.status !== 'snoozed') return card;
  return { ...card, status: 'pending', dueAt: now.toISOString(), snoozeUntil: undefined };
}
