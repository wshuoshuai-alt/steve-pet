import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { AnniversaryStore, parseAnniversaries } from '../../src/main/anniversary';
import {
  anniversaryDateKey,
  anniversaryLabel,
  anniversaryOrdinal,
  daysUntilAnniversary,
  nextAnniversary,
  parseAnniversaryDate,
} from '../../src/shared/anniversary';
import type { Anniversary } from '../../src/shared/contracts';

function item(overrides: Partial<Anniversary> = {}): Anniversary {
  return {
    id: 'a1',
    title: '相识纪念日',
    startDate: '2020-10-01',
    cycleUnit: 'year',
    cycleEvery: 1,
    ...overrides,
  };
}

test('纪念日解析：丢掉非法项，保留合法项，并迁移旧版月-日字段', () => {
  const parsed = parseAnniversaries({
    version: 1,
    items: [
      { id: 'ok', title: '生日', month: 6, day: 18, year: 2005 },
      { id: 'bad1', title: '坏月份', month: 13, day: 1 },
      { id: 'bad2', title: '', month: 1, day: 1 },
      { title: '没有 id', month: 2, day: 2 },
      { id: 'badPhoto', title: '坏照片', startDate: '2026-01-01', cycleUnit: 'year', cycleEvery: 1, photoFile: '../secret.png' },
    ],
  });
  assert.equal(parsed.length, 3);
  assert.equal(parsed[0]!.startDate, '2005-06-18');
  assert.equal(parsed[0]!.cycleUnit, 'year');
  assert.equal(parsed[1]!.startDate, `${new Date().getFullYear()}-02-02`);
  assert.equal(parsed[2]!.photoFile, undefined);
});

test('旧版年份提醒键迁移成具体日期，避免升级当天重复弹', () => {
  const parsed = parseAnniversaries([{
    id: 'old', title: '生日', month: 6, day: 18, year: 2005, lastRemindedKey: 'old:2026',
  }]);
  assert.equal(parsed[0]!.lastRemindedKey, 'old:2026-06-18');
});

test('下一次纪念日：年周期从锚点推进，闰日收拢到 2 月 28 日', () => {
  const from = new Date(2026, 10, 27);
  const next = nextAnniversary(item({ startDate: '2020-10-01' }), from);
  assert.equal(anniversaryDateKey(next), '2027-10-01');

  const leap = nextAnniversary(item({ startDate: '2020-02-29' }), new Date(2026, 0, 1));
  assert.equal(anniversaryDateKey(leap), '2026-02-28');
  const leapNext = nextAnniversary(item({ startDate: '2020-02-29' }), new Date(2027, 2, 1));
  assert.equal(anniversaryDateKey(leapNext), '2028-02-29');
});

test('月/季周期按锚点收拢月底，不漂移', () => {
  const monthly = item({ startDate: '2026-01-31', cycleUnit: 'month', cycleEvery: 1 });
  assert.equal(anniversaryDateKey(nextAnniversary(monthly, new Date(2026, 1, 10))), '2026-02-28');
  assert.equal(anniversaryDateKey(nextAnniversary(monthly, new Date(2026, 2, 10))), '2026-03-31');

  const quarterly = item({ startDate: '2026-01-31', cycleUnit: 'quarter', cycleEvery: 1 });
  assert.equal(anniversaryDateKey(nextAnniversary(quarterly, new Date(2026, 3, 1))), '2026-04-30');
});

test('周/日周期支持每 N 周、每 N 天', () => {
  const weekly = item({ startDate: '2026-11-01', cycleUnit: 'week', cycleEvery: 1 });
  assert.equal(anniversaryDateKey(nextAnniversary(weekly, new Date(2026, 10, 27))), '2026-11-29');

  const everyThreeDays = item({ startDate: '2026-11-20', cycleUnit: 'day', cycleEvery: 3 });
  assert.equal(anniversaryDateKey(nextAnniversary(everyThreeDays, new Date(2026, 10, 27))), '2026-11-29');
});

test('纪念日倒计时、第几次和提醒键', () => {
  const from = new Date(2026, 10, 27);
  const today = item({ startDate: '2000-11-27' });
  assert.equal(daysUntilAnniversary(today, from), 0);
  assert.equal(anniversaryLabel(today, from), '今天');
  assert.equal(anniversaryLabel(item({ startDate: '2000-11-28' }), from), '明天');
  assert.equal(anniversaryLabel(item({ startDate: '2000-12-25' }), from), '还有 28 天');
  assert.equal(anniversaryOrdinal(today, from), 27);
  assert.equal(anniversaryOrdinal(item({ startDate: '2021-06-01', cycleUnit: 'year', cycleEvery: 2 }), new Date(2027, 5, 1)), 4);
  assert.equal(anniversaryDateKey(nextAnniversary(today, from)), '2026-11-27');
});

test('纪念日日期解析拒绝非法日期', () => {
  assert.equal(parseAnniversaryDate('2026-02-29'), undefined);
  assert.equal(parseAnniversaryDate('2024-02-29')?.getDate(), 29);
  assert.equal(parseAnniversaryDate('2026-13-01'), undefined);
});

test('纪念日存储：增改删、照片、持久化、只提醒一次', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'anniversary-'));
  const file = path.join(dir, 'anniversaries.json');
  const store = new AnniversaryStore(file);
  await store.load();
  let items = await store.add({
    title: '生日', startDate: '2005-06-18', cycleUnit: 'year', cycleEvery: 1, note: '别忘了蛋糕',
  });
  assert.equal(items.length, 1);
  const id = items[0]!.id;
  items = await store.update(id, {
    title: '生日', startDate: '2005-06-18', cycleUnit: 'year', cycleEvery: 2, note: '两年一次',
  });
  assert.equal(items[0]!.cycleEvery, 2);
  items = await store.setPhoto(id, 'anniversary-photos/test-id.jpg');
  assert.equal(items[0]!.photoFile, 'anniversary-photos/test-id.jpg');
  await store.markReminded(id, `${id}:2026-06-18`);

  const reloaded = new AnniversaryStore(file);
  await reloaded.load();
  assert.equal(reloaded.list()[0]!.lastRemindedKey, `${id}:2026-06-18`);
  assert.equal(reloaded.list()[0]!.note, '两年一次');
  assert.equal(reloaded.list()[0]!.photoFile, 'anniversary-photos/test-id.jpg');

  items = await reloaded.setPhoto(id, undefined);
  assert.equal(items[0]!.photoFile, undefined);
  assert.equal((await reloaded.remove(id)).length, 0);
  await rm(dir, { recursive: true, force: true });
});
