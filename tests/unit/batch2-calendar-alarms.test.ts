import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addLunarYears, isValidLunarDate, lunarToSolar, solarToLunar } from '../../src/shared/lunar';
import { nextAlarmOccurrence, parseAlarmTime, validateAlarmInput } from '../../src/shared/alarms';
import { nextAnniversary } from '../../src/shared/anniversary';
import { parseAnniversaries } from '../../src/main/anniversary';
import type { Alarm, Anniversary } from '../../src/shared/contracts';

function key(date: Date | undefined): string | undefined {
  if (!date) return undefined;
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

test('农历转换：平月和闰月都能换算成公历', () => {
  assert.equal(key(lunarToSolar({ year: 2026, month: 10, day: 29 })), '2026-12-07 00:00');
  assert.equal(key(lunarToSolar({ year: 2023, month: 2, day: 15, leap: true })), '2023-04-05 00:00');
  assert.equal(isValidLunarDate({ year: 2026, month: 13, day: 1 }), false);
  assert.equal(isValidLunarDate({ year: 2026, month: 2, day: 30, leap: true }), false);
  assert.deepEqual(solarToLunar(new Date(2026, 11, 7)), { year: 2026, month: 10, day: 29, leap: false });
});

test('农历推进：闰月只在该年存在时保留，否则退回普通月', () => {
  const leap = addLunarYears({ year: 2023, month: 2, day: 15, leap: true }, 0);
  assert.deepEqual(leap, { year: 2023, month: 2, day: 15, leap: true });
  const next = addLunarYears({ year: 2023, month: 2, day: 15, leap: true }, 1);
  assert.equal(next?.leap, false);
  assert.equal(next?.month, 2);
});

test('农历纪念日：下一年按农历月日重新落到公历', () => {
  const item: Anniversary = {
    id: 'lunar-1',
    title: '农历生日',
    startDate: '2026-12-07',
    calendar: 'lunar',
    lunar: { year: 2026, month: 10, day: 29 },
    cycleUnit: 'year',
    cycleEvery: 1,
  };
  assert.equal(key(nextAnniversary(item, new Date(2026, 11, 8))), '2027-11-26 00:00');
});

test('纪念日持久化保留农历字段，并按农历重算公历锚点', () => {
  const parsed = parseAnniversaries({
    version: 2,
    items: [{
      id: 'lunar-2',
      title: '农历生日',
      startDate: '2026-12-07',
      calendar: 'lunar',
      lunar: { year: 2026, month: 10, day: 29 },
      cycleUnit: 'year',
      cycleEvery: 1,
    }],
  });
  assert.equal(parsed[0]?.calendar, 'lunar');
  assert.deepEqual(parsed[0]?.lunar, { year: 2026, month: 10, day: 29, leap: false });
  assert.equal(parsed[0]?.startDate, '2026-12-07');
});

function alarm(overrides: Partial<Alarm> = {}): Alarm {
  return {
    id: 'alarm-1',
    label: '起床',
    time: '08:00',
    repeat: 'daily',
    sound: { preset: 'iphone', volume: 0.8 },
    enabled: true,
    createdAt: '2026-11-29T00:00:00.000Z',
    ...overrides,
  };
}

test('闹钟时间解析与输入校验', () => {
  assert.deepEqual(parseAlarmTime('08:05'), { hour: 8, minute: 5 });
  assert.equal(parseAlarmTime('24:00'), undefined);
  assert.equal(parseAlarmTime('8:5'), undefined);
  assert.equal(validateAlarmInput({
    label: '', time: '08:00', repeat: 'daily', sound: { preset: 'iphone', volume: 0.8 },
  }), '给闹钟起个名字。');
  assert.equal(validateAlarmInput({
    label: '起床', time: '08:00', repeat: 'daily', sound: { preset: 'custom', volume: 0.8 },
  }), '先选择自定义铃声，或者换一个预设铃声。');
});

test('每天闹钟：当天时间未到就是今天，过了就明天', () => {
  assert.equal(key(nextAlarmOccurrence(alarm(), new Date(2026, 10, 29, 7, 0))), '2026-11-29 08:00');
  assert.equal(key(nextAlarmOccurrence(alarm(), new Date(2026, 10, 29, 9, 0))), '2026-11-30 08:00');
});

test('仅一次闹钟：过去后不再安排', () => {
  assert.equal(nextAlarmOccurrence(alarm({ repeat: 'once', date: '2026-11-28' }), new Date(2026, 10, 29, 9, 0)), undefined);
  assert.equal(key(nextAlarmOccurrence(alarm({ repeat: 'once', date: '2026-12-01' }), new Date(2026, 10, 29, 9, 0))), '2026-12-01 08:00');
});

test('每年农历闹钟：下一次落到下一年的对应公历日期', () => {
  const item = alarm({
    repeat: 'yearly',
    calendar: 'lunar',
    lunar: { year: 2026, month: 10, day: 29 },
    time: '09:30',
  });
  assert.equal(key(nextAlarmOccurrence(item, new Date(2026, 11, 8, 0, 0))), '2027-11-26 09:30');
});
