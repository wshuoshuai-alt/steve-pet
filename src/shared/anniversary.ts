import type { Anniversary, AnniversaryCycleUnit, LunarDateParts } from './contracts';
import { addLunarMonths, addLunarYears, lunarDateLabel, lunarToSolar, solarToLunar } from './lunar';

export const ANNIVERSARY_CYCLE_UNITS: Array<{ value: AnniversaryCycleUnit; label: string; short: string }> = [
  { value: 'year', label: '年', short: '每年' },
  { value: 'quarter', label: '季', short: '每季' },
  { value: 'month', label: '月', short: '每月' },
  { value: 'week', label: '周', short: '每周' },
  { value: 'day', label: '日', short: '每天' },
];

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function daysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

function dayNumber(date: Date): number {
  return Math.round(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000);
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

/** 按月推进并把 31 号收拢到当月最后一天；始终从锚点算，避免 1/31→2/28→3/28 的漂移。 */
function addMonthsClamped(anchor: Date, months: number): Date {
  const total = anchor.getFullYear() * 12 + anchor.getMonth() + months;
  const year = Math.floor(total / 12);
  const month = total - year * 12;
  return new Date(year, month, Math.min(anchor.getDate(), daysInMonth(year, month + 1)));
}

export function parseAnniversaryDate(value: unknown): Date | undefined {
  if (typeof value !== 'string') return undefined;
  const match = value.trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!match) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return undefined;
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return undefined;
  return date;
}

export function anniversaryDateKey(value: Date): string {
  return [
    String(value.getFullYear()).padStart(4, '0'),
    String(value.getMonth() + 1).padStart(2, '0'),
    String(value.getDate()).padStart(2, '0'),
  ].join('-');
}

export function anniversaryAnchor(item: Anniversary): Date | undefined {
  return parseAnniversaryDate(item.startDate);
}

/** 从当前日期起第一次命中的纪念日；今天算今天，不会跳到下一次。 */
export function nextAnniversary(item: Anniversary, from: Date = new Date()): Date {
  const anchor = anniversaryAnchor(item);
  if (!anchor) return startOfDay(from);
  const today = startOfDay(from);
  if (anchor >= today) return anchor;

  const every = Math.max(1, Math.round(item.cycleEvery || 1));
  if (item.cycleUnit === 'day' || item.cycleUnit === 'week') {
    const step = item.cycleUnit === 'week' ? every * 7 : every;
    const diff = dayNumber(today) - dayNumber(anchor);
    const cycles = Math.max(1, Math.ceil(diff / step));
    return addDays(anchor, cycles * step);
  }

  // 农历纪念日：年/季/月必须按农历月推进，不能直接拿公历月份加。
  if (item.calendar === 'lunar' && item.lunar) {
    const lunar = item.lunar;
    const stepMonths = item.cycleUnit === 'quarter' ? every * 3 : every;
    for (let cycle = 1; cycle <= 2400; cycle += 1) {
      const candidate = item.cycleUnit === 'year'
        ? addLunarYears(lunar, cycle * every)
        : addLunarMonths(lunar, cycle * stepMonths);
      if (!candidate) break;
      const solar = lunarToSolar(candidate);
      if (solar && solar >= today) return solar;
    }
  }

  const monthsPerCycle = item.cycleUnit === 'year' ? every * 12 : item.cycleUnit === 'quarter' ? every * 3 : every;
  const monthsDiff = (today.getFullYear() - anchor.getFullYear()) * 12 + (today.getMonth() - anchor.getMonth());
  let cycles = Math.max(1, Math.ceil(monthsDiff / monthsPerCycle));
  let next = addMonthsClamped(anchor, cycles * monthsPerCycle);
  while (next < today) {
    cycles += 1;
    next = addMonthsClamped(anchor, cycles * monthsPerCycle);
  }
  return next;
}

/** 纪念日从锚点到今天已经过去多少天；未来日期返回 0。 */
export function anniversaryDaysElapsed(item: Anniversary, from: Date = new Date()): number {
  const anchor = anniversaryAnchor(item);
  if (!anchor) return 0;
  return Math.max(0, dayNumber(startOfDay(from)) - dayNumber(anchor));
}

/** 纪念日日期展示：公历日期 + 农历（阴历）日期。 */
export function anniversaryCalendarLabel(value: Date | undefined): string {
  if (!value) return '';
  const parts = solarToLunar(value);
  return `公历 ${anniversaryDateKey(value)} · 农历 ${lunarDateLabel(parts)}`;
}

export function lunarPartsLabel(parts: LunarDateParts | undefined): string {
  return parts ? `农历 ${lunarDateLabel(parts)}` : '';
}

/** 距离下一次纪念日还有几天（今天为 0）。 */
export function daysUntilAnniversary(item: Anniversary, from: Date = new Date()): number {
  return dayNumber(nextAnniversary(item, from)) - dayNumber(startOfDay(from));
}

export function anniversaryLabel(item: Anniversary, from: Date = new Date()): string {
  const days = daysUntilAnniversary(item, from);
  if (days === 0) return '今天';
  if (days === 1) return '明天';
  return `还有 ${days} 天`;
}

export function anniversaryCycleLabel(item: Anniversary): string {
  const every = Math.max(1, Math.round(item.cycleEvery || 1));
  switch (item.cycleUnit) {
    case 'year': return every === 1 ? '每年' : `每 ${every} 年`;
    case 'quarter': return every === 1 ? '每季' : `每 ${every} 季`;
    case 'month': return every === 1 ? '每月' : `每 ${every} 月`;
    case 'week': return every === 1 ? '每周' : `每 ${every} 周`;
    default: return every === 1 ? '每天' : `每 ${every} 天`;
  }
}

/** 第 N 年（年周期）/ 第 N 次（其他周期）。 */
export function anniversaryOrdinal(item: Anniversary, from: Date = new Date()): number {
  const anchor = anniversaryAnchor(item);
  const occurrence = nextAnniversary(item, from);
  if (!anchor) return 1;
  const every = Math.max(1, Math.round(item.cycleEvery || 1));
  if (item.cycleUnit === 'year') {
    const years = occurrence.getFullYear() - anchor.getFullYear();
    return Math.max(1, Math.round(years / every) + 1);
  }
  if (item.cycleUnit === 'quarter' || item.cycleUnit === 'month') {
    const months = (occurrence.getFullYear() - anchor.getFullYear()) * 12 + (occurrence.getMonth() - anchor.getMonth());
    const per = item.cycleUnit === 'quarter' ? every * 3 : every;
    return Math.max(1, Math.round(months / per) + 1);
  }
  const days = dayNumber(occurrence) - dayNumber(anchor);
  const per = item.cycleUnit === 'week' ? every * 7 : every;
  return Math.max(1, Math.round(days / per) + 1);
}

export function anniversaryOrdinalLabel(item: Anniversary, from: Date = new Date()): string {
  const n = anniversaryOrdinal(item, from);
  return item.cycleUnit === 'year' ? `第 ${n} 年` : `第 ${n} 次`;
}

/** 同一次周期只提醒一次：id + 本次命中的本地日期。 */
export function anniversaryKey(item: Anniversary, from: Date = new Date()): string {
  return `${item.id}:${anniversaryDateKey(nextAnniversary(item, from))}`;
}

export function anniversaryDateLabel(item: Anniversary): string {
  const anchor = anniversaryAnchor(item);
  return anniversaryCalendarLabel(anchor) || anniversaryDateKey(anchor ?? new Date());
}
