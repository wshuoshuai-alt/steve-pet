import type { Alarm, AlarmInput, AlarmSoundConfig, CountdownState, LunarDateParts } from './contracts';
import { addLunarYears, lunarDateLabel, lunarToSolar } from './lunar';

export const PRESET_SOUNDS: Array<{ id: 'iphone' | 'vivo'; name: string }> = [
  { id: 'iphone', name: 'iPhone 雷达' },
  { id: 'vivo', name: 'vivo 新世界' },
];

export const DEFAULT_ALARM_SOUND: AlarmSoundConfig = { preset: 'iphone', volume: 0.8 };

export const WEEKDAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

export const ALARM_REPEAT_OPTIONS: Array<{ value: Alarm['repeat']; label: string }> = [
  { value: 'once', label: '仅一次' },
  { value: 'daily', label: '每天' },
  { value: 'weekdays', label: '工作日' },
  { value: 'weekly', label: '每周' },
  { value: 'yearly', label: '每年' },
];

export function parseAlarmTime(value: string): { hour: number; minute: number } | undefined {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (!match) return undefined;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return undefined;
  return { hour, minute };
}

export function parseAlarmDate(value: string | undefined): Date | undefined {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function withTime(date: Date, hour: number, minute: number): Date {
  const result = new Date(date.getFullYear(), date.getMonth(), date.getDate(), hour, minute, 0, 0);
  return result;
}

function addDays(date: Date, days: number): Date {
  const result = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  result.setDate(result.getDate() + days);
  return result;
}

function yearlySolarDate(anchor: Date, year: number, hour: number, minute: number): Date | undefined {
  const month = anchor.getMonth();
  const day = anchor.getDate();
  const candidate = new Date(year, month, day, hour, minute, 0, 0);
  if (candidate.getMonth() !== month) {
    // 2 月 29 日在平年落到 2 月 28 日。
    return new Date(year, month, Math.min(day, new Date(year, month + 1, 0).getDate()), hour, minute, 0, 0);
  }
  return candidate;
}

function nextLunarYearly(alarm: Alarm, from: Date): Date | undefined {
  if (!alarm.lunar) return undefined;
  const time = parseAlarmTime(alarm.time);
  if (!time) return undefined;
  const baseYear = from.getFullYear();
  for (let delta = -1; delta <= 12; delta += 1) {
    const parts = addLunarYears(alarm.lunar, delta);
    if (!parts) continue;
    const solar = lunarToSolar(parts);
    if (!solar) continue;
    const candidate = withTime(solar, time.hour, time.minute);
    if (candidate >= from) return candidate;
  }
  return undefined;
}

/** 下一次响铃时间；仅一次已过期时返回 undefined。 */
export function nextAlarmOccurrence(alarm: Alarm, from: Date = new Date()): Date | undefined {
  if (!alarm.enabled) return undefined;
  const time = parseAlarmTime(alarm.time);
  if (!time) return undefined;
  const day = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  const anchor = parseAlarmDate(alarm.date);

  if (alarm.repeat === 'once') {
    if (!anchor) return undefined;
    const candidate = withTime(anchor, time.hour, time.minute);
    return candidate >= from ? candidate : undefined;
  }

  if (alarm.repeat === 'daily') {
    const today = withTime(day, time.hour, time.minute);
    return today >= from ? today : withTime(addDays(day, 1), time.hour, time.minute);
  }

  if (alarm.repeat === 'weekdays') {
    for (let offset = 0; offset <= 7; offset += 1) {
      const candidateDay = addDays(day, offset);
      const weekday = candidateDay.getDay();
      if (weekday === 0 || weekday === 6) continue;
      const candidate = withTime(candidateDay, time.hour, time.minute);
      if (candidate >= from) return candidate;
    }
    return undefined;
  }

  if (alarm.repeat === 'weekly') {
    const target = alarm.weekdays?.[0] ?? (anchor?.getDay() ?? 1);
    for (let offset = 0; offset <= 7; offset += 1) {
      const candidateDay = addDays(day, offset);
      if (candidateDay.getDay() !== target) continue;
      const candidate = withTime(candidateDay, time.hour, time.minute);
      if (candidate >= from) return candidate;
    }
    return undefined;
  }

  if (alarm.calendar === 'lunar' && alarm.lunar) return nextLunarYearly(alarm, from);
  if (!anchor) return undefined;
  for (let offset = 0; offset <= 8; offset += 1) {
    const candidate = yearlySolarDate(anchor, day.getFullYear() + offset, time.hour, time.minute);
    if (candidate && candidate >= from) return candidate;
  }
  return undefined;
}

export function alarmOccurrenceKey(alarm: Alarm, date: Date): string {
  const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  return `${alarm.id}:${day}:${alarm.time}`;
}

export function describeAlarmRepeat(alarm: Alarm): string {
  if (alarm.repeat === 'daily') return '每天';
  if (alarm.repeat === 'weekdays') return '工作日';
  if (alarm.repeat === 'weekly') return `每${WEEKDAY_NAMES[alarm.weekdays?.[0] ?? 1]}`;
  if (alarm.repeat === 'yearly') {
    if (alarm.calendar === 'lunar' && alarm.lunar) return `每年农历 ${lunarDateLabel(alarm.lunar, false)}`;
    const anchor = parseAlarmDate(alarm.date);
    return anchor ? `每年 ${anchor.getMonth() + 1} 月 ${anchor.getDate()} 日` : '每年';
  }
  return '仅一次';
}

export function nextAlarmLabel(alarm: Alarm, from: Date = new Date()): string {
  const next = nextAlarmOccurrence(alarm, from);
  if (!next) return alarm.repeat === 'once' ? '已过期' : '未安排';
  const today = new Date();
  const sameDay = next.getFullYear() === today.getFullYear() && next.getMonth() === today.getMonth() && next.getDate() === today.getDate();
  const tomorrow = addDays(new Date(today.getFullYear(), today.getMonth(), today.getDate()), 1);
  const isTomorrow = next.getFullYear() === tomorrow.getFullYear() && next.getMonth() === tomorrow.getMonth() && next.getDate() === tomorrow.getDate();
  const clock = `${String(next.getHours()).padStart(2, '0')}:${String(next.getMinutes()).padStart(2, '0')}`;
  if (sameDay) return `今天 ${clock}`;
  if (isTomorrow) return `明天 ${clock}`;
  return `${next.getMonth() + 1} 月 ${next.getDate()} 日 ${clock}`;
}

export function normalizeAlarmSound(value: AlarmSoundConfig | undefined): AlarmSoundConfig {
  const preset = value?.preset === 'vivo' || value?.preset === 'custom' ? value.preset : 'iphone';
  return {
    preset,
    ...(preset === 'custom' && value?.customId ? { customId: value.customId } : {}),
    volume: Math.max(0, Math.min(1, Number(value?.volume ?? 0.8))),
  };
}

export function normalizeCountdown(value: CountdownState | undefined): CountdownState {
  const now = new Date().toISOString();
  return {
    durationMs: Math.max(0, Number(value?.durationMs ?? 5 * 60_000)),
    remainingMs: Math.max(0, Number(value?.remainingMs ?? 5 * 60_000)),
    status: value?.status === 'running' || value?.status === 'paused' || value?.status === 'finished' ? value.status : 'idle',
    ...(value?.endsAt ? { endsAt: value.endsAt } : {}),
    updatedAt: value?.updatedAt ?? now,
    sound: normalizeAlarmSound(value?.sound),
  };
}

export function validateAlarmInput(input: AlarmInput): string | undefined {
  if (!input.label || input.label.trim().length === 0) return '给闹钟起个名字。';
  if (input.label.trim().length > 24) return '名字最多 24 个字。';
  if (!parseAlarmTime(input.time)) return '时间格式不对。';
  if (input.repeat === 'weekly' && (!input.weekdays || input.weekdays.length === 0)) return '选一个重复的星期。';
  if (input.repeat === 'yearly') {
    if (input.calendar === 'lunar' && !input.lunar) return '选农历日期。';
    if (input.calendar !== 'lunar' && !parseAlarmDate(input.date)) return '选一个日期。';
  }
  if (input.repeat === 'once' && !parseAlarmDate(input.date)) return '选一个日期。';
  if (input.sound.preset === 'custom' && !input.sound.customId) return '先选择自定义铃声，或者换一个预设铃声。';
  return undefined;
}

export function lunarPartLabel(parts: LunarDateParts | undefined): string {
  return parts ? `农历 ${lunarDateLabel(parts)}` : '';
}
