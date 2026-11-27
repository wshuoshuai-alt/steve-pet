import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_REMINDER_PREFS,
  createCustomCard,
  createFocusCard,
  dedupeHit,
  dueCards,
  isDue,
  isQuietAt,
  mergeReminderPrefs,
  migrateLegacyReminders,
  parseCards,
  parseReminderPrefs,
  quietEndAt,
  reviveCard,
  snoozeCard,
} from '../../src/main/reminder-center';

function at(hour: number, minute = 0): Date {
  const date = new Date('2026-11-26T00:00:00');
  date.setHours(hour, minute, 0, 0);
  return date;
}

test('偏好解析：坏数据回落默认值', () => {
  const parsed = parseReminderPrefs({ quietHours: { enabled: 'yes', start: '25:99', end: '08:00' }, maxCardsOnScreen: 999 });
  assert.equal(parsed.quietHours.start, DEFAULT_REMINDER_PREFS.quietHours.start);
  assert.equal(parsed.quietHours.end, '08:00');
  assert.equal(parsed.quietHours.enabled, DEFAULT_REMINDER_PREFS.quietHours.enabled);
  assert.equal(parsed.maxCardsOnScreen, 6);
  assert.deepEqual(parsed.snoozePresets, [5, 10, 30]);
});

test('偏好合并：只覆盖传入字段', () => {
  const merged = mergeReminderPrefs(DEFAULT_REMINDER_PREFS, { quietHours: { enabled: false } });
  assert.equal(merged.quietHours.enabled, false);
  assert.equal(merged.quietHours.start, DEFAULT_REMINDER_PREFS.quietHours.start);
  assert.equal(merged.dedupeWindowMinutes, DEFAULT_REMINDER_PREFS.dedupeWindowMinutes);
});

test('旧版 reminders.json 迁移：保 id、丢坏数据', () => {
  const cards = migrateLegacyReminders([
    { id: 'a1', text: '喝水', dueAt: '2026-11-26T13:00:00.000Z', createdAt: '2026-11-25T13:00:00.000Z' },
    { id: '', text: '坏', dueAt: '2026-11-26T13:00:00.000Z', createdAt: '2026-11-25T13:00:00.000Z' },
    { id: 'a2', text: '', dueAt: '2026-11-26T13:00:00.000Z', createdAt: '2026-11-25T13:00:00.000Z' },
    { id: 'a3', text: '坏时间', dueAt: 'nope', createdAt: '2026-11-25T13:00:00.000Z' },
  ]);
  assert.equal(cards.length, 1);
  const first = cards[0];
  assert.ok(first);
  assert.equal(first.id, 'a1');
  assert.equal(first.kind, 'custom');
  assert.equal(first.status, 'pending');
  assert.deepEqual(first.actions, ['complete', 'snooze', 'dismiss']);
});

test('专注卡：动作三键与分钟数', () => {
  const card = createFocusCard({ mode: 'focus', minutes: 45, completedCount: 3, streak: 2 }, 'f1', at(10));
  assert.equal(card.kind, 'focus');
  assert.equal(card.priority, 1);
  assert.equal(card.minutes, 45);
  assert.deepEqual(card.actions, ['complete', 'break5', 'nextRound']);
  const rest = createFocusCard({ mode: 'break', minutes: 5, completedCount: 3, streak: 2 }, 'b1', at(10));
  assert.deepEqual(rest.actions, ['nextRound', 'dismiss']);
  assert.equal(rest.kind, 'break');
});

test('静默时段：跨夜区间与关闭状态', () => {
  const prefs = DEFAULT_REMINDER_PREFS;
  assert.equal(isQuietAt(prefs, at(23, 10)), true);
  assert.equal(isQuietAt(prefs, at(7, 59)), true);
  assert.equal(isQuietAt(prefs, at(8, 0)), false);
  assert.equal(isQuietAt(prefs, at(14, 0)), false);
  assert.equal(isQuietAt({ ...prefs, quietHours: { ...prefs.quietHours, enabled: false } }, at(23)), false);
  assert.equal(isQuietAt({ ...prefs, quietHours: { enabled: true, start: '09:00', end: '18:00' } }, at(11)), true);
  assert.equal(isQuietAt({ ...prefs, quietHours: { enabled: true, start: '09:00', end: '18:00' } }, at(21)), false);
});

test('静默结束时刻：当天已过则顺延到明天', () => {
  const prefs = DEFAULT_REMINDER_PREFS;
  const end = quietEndAt(prefs, at(23, 30));
  assert.equal(end.getHours(), 8);
  assert.equal(end.getMinutes(), 0);
  assert.equal(end.getDate(), at(23, 30).getDate() + 1);
  const sameDay = quietEndAt(prefs, at(6, 0));
  assert.equal(sameDay.getHours(), 8);
  assert.equal(sameDay.getDate(), at(6, 0).getDate());
});

test('到点判定：pending / snoozed / done', () => {
  const base = createCustomCard({ id: 'c1', text: '喝水', dueAt: at(12).toISOString() });
  assert.equal(isDue(base, at(11)), false);
  assert.equal(isDue(base, at(12)), true);
  const snoozed = snoozeCard(base, 10, at(12)).card;
  assert.equal(isDue(snoozed, at(12, 5)), false);
  assert.equal(isDue(snoozed, at(12, 11)), true);
  assert.equal(isDue({ ...base, status: 'done' }, at(12)), false);
});

test('稍后：最多 3 次，到点复活', () => {
  const base = createCustomCard({ id: 'c2', text: '休息', dueAt: at(12).toISOString() });
  let card = base;
  for (let i = 0; i < 3; i += 1) {
    const result = snoozeCard(card, 5, at(12));
    assert.equal(result.ok, true);
    card = result.card;
  }
  assert.equal(card.snoozeCount, 3);
  assert.equal(snoozeCard(card, 5, at(12)).ok, false);
  const revived = reviveCard(card, at(12, 20));
  assert.equal(revived.status, 'pending');
  assert.equal(revived.dueAt, at(12, 20).toISOString());
  assert.equal(revived.snoozeUntil, undefined);
});

test('去重：同源同正文在窗口期内只算一条', () => {
  const first = createCustomCard({ id: 'd1', text: '同一件事', dueAt: at(12).toISOString(), createdAt: at(12).toISOString() });
  const hit = dedupeHit([first], { kind: 'custom', body: '同一件事' }, 5, at(12, 3));
  assert.ok(hit);
  const miss = dedupeHit([first], { kind: 'custom', body: '别的' }, 5, at(12, 3));
  assert.equal(miss, undefined);
  const expired = dedupeHit([first], { kind: 'custom', body: '同一件事' }, 5, at(12, 30));
  assert.equal(expired, undefined);
});

test('队列排序：优先级优先，其次按到点时间', () => {
  const a = createFocusCard({ mode: 'focus', minutes: 25, completedCount: 1, streak: 1 }, 'f1', at(9));
  const b = createCustomCard({ id: 'c3', text: '早点', dueAt: at(8).toISOString(), createdAt: at(8).toISOString() });
  const ordered = dueCards([b, a], at(12), 3);
  assert.deepEqual(ordered.map((card) => card.id), ['f1', 'c3']);
});

test('cards.json 解析：坏卡丢弃、结束卡最多留 20 条', () => {
  const good = createCustomCard({ id: 'g1', text: '正常', dueAt: at(12).toISOString() });
  const parsed = parseCards([good, { id: 'bad' }, null, { id: 'x', kind: 'wtf', status: 'pending', dueAt: 'nope', createdAt: 'nope', body: 'x' }]);
  assert.equal(parsed.length, 1);
  const many = Array.from({ length: 30 }, (_, index) => ({
    ...good,
    id: `done-${index}`,
    status: 'done' as const,
  }));
  const trimmed = parseCards([...many, good]);
  assert.equal(trimmed.filter((card) => card.status === 'done').length, 20);
  assert.equal(trimmed.filter((card) => card.status === 'pending').length, 1);
});
