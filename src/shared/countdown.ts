export type CountdownUnit = 'seconds' | 'minutes' | 'hours';

export interface CountdownUnitSpec {
  id: CountdownUnit;
  /** 单位切换按钮上的短标签 */
  label: string;
  /** 自定义输入框右侧的单位文案 */
  suffix: string;
  ms: number;
  max: number;
  defaultAmount: number;
  presets: readonly number[];
}

export const COUNTDOWN_UNITS: readonly CountdownUnitSpec[] = [
  {
    id: 'seconds',
    label: '秒',
    suffix: '秒',
    ms: 1_000,
    max: 86_400,
    defaultAmount: 30,
    presets: [10, 20, 30, 45, 60, 120, 300],
  },
  {
    id: 'minutes',
    label: '分',
    suffix: '分钟',
    ms: 60_000,
    max: 1_440,
    defaultAmount: 5,
    presets: [1, 3, 5, 10, 15, 30, 60],
  },
  {
    id: 'hours',
    label: '小时',
    suffix: '小时',
    ms: 3_600_000,
    max: 24,
    defaultAmount: 1,
    presets: [1, 2, 3, 6, 12, 24],
  },
];

export const COUNTDOWN_DEFAULT_UNIT: CountdownUnit = 'minutes';
export const COUNTDOWN_DEFAULT_AMOUNT = 5;

export function countdownUnitSpec(unit: CountdownUnit): CountdownUnitSpec {
  return COUNTDOWN_UNITS.find((item) => item.id === unit) ?? COUNTDOWN_UNITS[1]!;
}

/** 把“数量 + 单位”换算成毫秒。数量会按该单位的上下限取整并夹紧。 */
export function countdownAmountToMs(amount: number, unit: CountdownUnit): number {
  const spec = countdownUnitSpec(unit);
  if (!Number.isFinite(amount)) return spec.defaultAmount * spec.ms;
  const safe = Math.max(1, Math.min(spec.max, Math.round(amount)));
  return safe * spec.ms;
}

export function countdownPresetLabel(amount: number, unit: CountdownUnit): string {
  if (unit === 'seconds') {
    if (amount < 60) return `${amount} 秒`;
    return `${amount / 60} 分`;
  }
  if (unit === 'hours') return `${amount} 小时`;
  return `${amount} 分`;
}

/** 时钟：不足一小时用 MM:SS，超过一小时用 H:MM:SS。 */
export function formatCountdownClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1_000));
  const hours = Math.floor(total / 3_600);
  const minutes = Math.floor((total % 3_600) / 60);
  const seconds = total % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** 给“预选 5 分钟 / 1 小时 30 分钟”这类文案用，不包含前缀。 */
export function countdownDurationText(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1_000));
  const hours = Math.floor(total / 3_600);
  const minutes = Math.floor((total % 3_600) / 60);
  const seconds = total % 60;
  const parts: string[] = [];
  if (hours > 0) parts.push(`${hours} 小时`);
  if (minutes > 0) parts.push(`${minutes} 分钟`);
  if (seconds > 0) parts.push(`${seconds} 秒`);
  return parts.length > 0 ? parts.join(' ') : '0 秒';
}
