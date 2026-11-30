import { Lunar, LunarMonth, LunarYear, Solar } from 'lunar-javascript';
import type { LunarDateParts } from './contracts';

export interface LunarMonthRef {
  year: number;
  month: number;
  leap: boolean;
}

function monthCode(ref: LunarMonthRef): number {
  return ref.leap ? -ref.month : ref.month;
}

export function lunarMonthDays(year: number, month: number, leap = false): number {
  try {
    return LunarMonth.fromYm(year, leap ? -month : month).getDayCount();
  } catch {
    return 30;
  }
}

export function isValidLunarDate(parts: LunarDateParts): boolean {
  if (!Number.isInteger(parts.year) || parts.year < 1900 || parts.year > 2100) return false;
  if (!Number.isInteger(parts.month) || parts.month < 1 || parts.month > 12) return false;
  if (!Number.isInteger(parts.day) || parts.day < 1 || parts.day > 30) return false;
  if (parts.leap) {
    try {
      if (LunarYear.fromYear(parts.year).getLeapMonth() !== parts.month) return false;
    } catch {
      return false;
    }
  }
  return parts.day <= lunarMonthDays(parts.year, parts.month, Boolean(parts.leap));
}

/** 农历年月日 -> 本地公历日期（当天 00:00，避免时区把日期挪一天）。 */
export function lunarToSolar(parts: LunarDateParts): Date | undefined {
  if (!isValidLunarDate(parts)) return undefined;
  try {
    const solar = Lunar.fromYmd(parts.year, monthCode(parts as LunarMonthRef), parts.day).getSolar();
    return new Date(solar.getYear(), solar.getMonth() - 1, solar.getDay());
  } catch {
    return undefined;
  }
}

export function solarToLunar(date: Date): LunarDateParts {
  const ref = Solar.fromYmd(date.getFullYear(), date.getMonth() + 1, date.getDate()).getLunar();
  const month = ref.getMonth();
  return {
    year: ref.getYear(),
    month: Math.abs(month),
    day: ref.getDay(),
    leap: month < 0,
  };
}

export function lunarMonthLabel(parts: LunarDateParts): string {
  const month = parts.month === 1 ? '正' : parts.month === 11 ? '冬' : parts.month === 12 ? '腊'
    : ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十'][parts.month - 1] ?? String(parts.month);
  return `${parts.leap ? '闰' : ''}${month}月`;
}

export function lunarDateLabel(parts: LunarDateParts, includeYear = true): string {
  const dayNames = ['初一', '初二', '初三', '初四', '初五', '初六', '初七', '初八', '初九', '初十',
    '十一', '十二', '十三', '十四', '十五', '十六', '十七', '十八', '十九', '二十',
    '廿一', '廿二', '廿三', '廿四', '廿五', '廿六', '廿七', '廿八', '廿九', '三十'];
  let yearLabel = '';
  if (includeYear) {
    try {
      const lunar = Lunar.fromYmd(parts.year, monthCode(parts as LunarMonthRef), 1);
      yearLabel = `${lunar.getYearInGanZhi()}年`;
    } catch {
      yearLabel = `${parts.year}年`;
    }
  }
  return `${yearLabel}${lunarMonthLabel(parts)}${dayNames[parts.day - 1] ?? `${parts.day}日`}`;
}

/** 某农历年从正月到腊月、含闰月的顺序表。 */
export function lunarMonthsOfYear(year: number): LunarMonthRef[] {
  let leapMonth = 0;
  try {
    leapMonth = LunarYear.fromYear(year).getLeapMonth();
  } catch {
    leapMonth = 0;
  }
  const result: LunarMonthRef[] = [];
  for (let month = 1; month <= 12; month += 1) {
    result.push({ year, month, leap: false });
    if (month === leapMonth) result.push({ year, month, leap: true });
  }
  return result;
}

function sequenceAround(parts: LunarDateParts): LunarMonthRef[] {
  const result: LunarMonthRef[] = [];
  for (let year = Math.max(1900, parts.year - 1); year <= Math.min(2100, parts.year + 220); year += 1) {
    result.push(...lunarMonthsOfYear(year));
  }
  return result;
}

/** 在农历上推进月份；遇到闰月、29 天小月自动处理，日期超出当月时收拢到月末。 */
export function addLunarMonths(parts: LunarDateParts, months: number): LunarDateParts | undefined {
  if (months === 0) return { ...parts };
  const sequence = sequenceAround(parts);
  let index = sequence.findIndex((ref) => ref.year === parts.year && ref.month === parts.month && ref.leap === Boolean(parts.leap));
  if (index < 0) index = sequence.findIndex((ref) => ref.year === parts.year && ref.month === parts.month && !ref.leap);
  if (index < 0) return undefined;
  const target = sequence[index + months];
  if (!target) return undefined;
  return {
    ...target,
    day: Math.min(parts.day, lunarMonthDays(target.year, target.month, target.leap)),
  };
}

/** 在农历上推进年份，闰月不存在时退回普通月，30 日在小月收成 29。 */
export function addLunarYears(parts: LunarDateParts, years: number): LunarDateParts | undefined {
  const year = parts.year + years;
  if (year < 1900 || year > 2100) return undefined;
  let leap = Boolean(parts.leap);
  try {
    const leapMonth = LunarYear.fromYear(year).getLeapMonth();
    if (leap && leapMonth !== parts.month) leap = false;
  } catch {
    leap = false;
  }
  return {
    year,
    month: parts.month,
    day: Math.min(parts.day, lunarMonthDays(year, parts.month, leap)),
    leap,
  };
}

export function solarLabel(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
