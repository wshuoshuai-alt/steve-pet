import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COUNTDOWN_UNITS,
  countdownAmountToMs,
  countdownDurationText,
  countdownPresetLabel,
  formatCountdownClock,
} from '../../src/shared/countdown';

test('countdown units keep second, minute and hour presets', () => {
  assert.deepEqual(COUNTDOWN_UNITS.map((unit) => unit.id), ['seconds', 'minutes', 'hours']);
  assert.equal(countdownPresetLabel(30, 'seconds'), '30 秒');
  assert.equal(countdownPresetLabel(60, 'seconds'), '1 分');
  assert.equal(countdownPresetLabel(15, 'minutes'), '15 分');
  assert.equal(countdownPresetLabel(2, 'hours'), '2 小时');
});

test('countdown amount converts to milliseconds and clamps to 24 hours', () => {
  assert.equal(countdownAmountToMs(30, 'seconds'), 30_000);
  assert.equal(countdownAmountToMs(5, 'minutes'), 300_000);
  assert.equal(countdownAmountToMs(1, 'hours'), 3_600_000);
  assert.equal(countdownAmountToMs(0.4, 'seconds'), 1_000);
  assert.equal(countdownAmountToMs(9_999, 'hours'), 86_400_000);
  assert.equal(countdownAmountToMs(Number.NaN, 'minutes'), 300_000);
});

test('countdown clock and selection copy read correctly', () => {
  assert.equal(formatCountdownClock(45_000), '00:45');
  assert.equal(formatCountdownClock(300_000), '05:00');
  assert.equal(formatCountdownClock(3_600_000), '1:00:00');
  assert.equal(formatCountdownClock(86_400_000), '24:00:00');
  assert.equal(countdownDurationText(5 * 60_000), '5 分钟');
  assert.equal(countdownDurationText(90_000), '1 分钟 30 秒');
  assert.equal(countdownDurationText(5_400_000), '1 小时 30 分钟');
});
