import test from 'node:test';
import assert from 'node:assert/strict';
import {
  coerceEfficiencyImportItem,
  efficiencyImportExample,
  efficiencyImportTemplateCsv,
  parseEfficiencyImportPayload,
} from '../../src/shared/efficiency-import';

test('parses a JSON array and fills missing field kinds', () => {
  const raw = parseEfficiencyImportPayload(
    JSON.stringify([
      {
        name: '嗜血本能',
        target: '/attribute $(目标) ageofmythology:blood_power base set $(数值)',
        fields: [
          { name: '目标', value: '@s' },
          { name: '数值', value: '10' },
        ],
      },
    ]),
  );
  assert.equal(raw.length, 1);
  const input = coerceEfficiencyImportItem(raw[0]);
  assert.equal(input.category, 'mc-command');
  assert.equal(input.fields?.[0]?.name, '目标');
  assert.equal(input.fields?.[0]?.kind, 'text');
  assert.equal(input.fields?.[1]?.kind, 'number');
  assert.equal(input.fields?.[1]?.step, 1);
});

test('accepts a wrapped { items: [...] } payload', () => {
  const raw = parseEfficiencyImportPayload(JSON.stringify({ items: [{ name: 'A', target: '/say hi' }] }));
  assert.equal(raw.length, 1);
  assert.equal(coerceEfficiencyImportItem(raw[0]).name, 'A');
});

test('falls back to default category and trims text', () => {
  const input = coerceEfficiencyImportItem({ name: '  测试  ', target: '  /say hi  ' }, 'mc-command');
  assert.equal(input.name, '测试');
  assert.equal(input.target, '/say hi');
  assert.equal(input.category, 'mc-command');
});

test('parses pipe lines with optional note', () => {
  const raw = parseEfficiencyImportPayload('嗜血本能 | /attribute @s a:b base set 1 | 仅愚者\n/say hi | /say hi', 'mc-command');
  assert.equal(raw.length, 2);
  const first = coerceEfficiencyImportItem(raw[0]);
  assert.equal(first.name, '嗜血本能');
  assert.equal(first.note, '仅愚者');
  assert.equal(coerceEfficiencyImportItem(raw[1]).name, '/say hi');
});

test('rejects an item without name or target', () => {
  assert.throws(() => coerceEfficiencyImportItem({ target: '/say hi' }), /缺少 name/);
  assert.throws(() => coerceEfficiencyImportItem({ name: 'A' }), /缺少 target/);
});

test('rejects malformed JSON and short pipe lines', () => {
  assert.throws(() => parseEfficiencyImportPayload('[{'), /JSON 解析失败/);
  assert.throws(() => parseEfficiencyImportPayload('只有一行'), /缺少「名称 \| 指令」/);
});

test('example payload parses back into one importable item', () => {
  const text = efficiencyImportExample('mc-command');
  const raw = parseEfficiencyImportPayload(text);
  const input = coerceEfficiencyImportItem(raw[0]);
  assert.equal(input.fields?.length, 2);
  assert.equal(input.fields?.[0]?.kind, 'list');
  assert.equal(input.fields?.[0]?.options?.length, 4);
  assert.equal(input.fields?.[1]?.kind, 'number');
});

test('parses an Excel style CSV table with grouped fields', () => {
  const csv = [
    '名称,指令原文,条目备注,字段名,类型,默认值,字段备注,下拉选项,最小值,最大值,步长,开值,关值,开备注,关备注',
    '嗜血本能,/attribute $(目标) ageofmythology:blood_power base set $(数值),仅愚者,目标,下拉,@s,对象,@s // 自己|@a // 所有玩家,,,,,,',
    '嗜血本能,/attribute $(目标) ageofmythology:blood_power base set $(数值),仅愚者,数值,数字,,点数,,0,1000,1,,,',
    '修改nbt,/ftblibrary nbtedit item,手持物品,,,,,,,,,,,',
  ].join('\n');
  const raw = parseEfficiencyImportPayload(csv);
  assert.equal(raw.length, 2);
  const first = coerceEfficiencyImportItem(raw[0]);
  assert.equal(first.note, '仅愚者');
  assert.equal(first.fields?.length, 2);
  assert.equal(first.fields?.[0]?.kind, 'list');
  assert.equal(first.fields?.[0]?.options?.length, 2);
  assert.equal(first.fields?.[1]?.kind, 'number');
  assert.equal(first.fields?.[1]?.max, 1000);
  const second = coerceEfficiencyImportItem(raw[1]);
  assert.equal(second.fields, undefined);
});

test('parses tab separated rows copied from Excel', () => {
  const tsv = [
    '名称\t指令原文\t字段名\t类型\t默认值',
    '传送到高空\t/tp @s 0 100 0\t\t\t',
    '游戏规则\t/gamerule $(选项) $(开关)\t开关\t开关\ttrue',
  ].join('\n');
  const raw = parseEfficiencyImportPayload(tsv);
  assert.equal(raw.length, 2);
  const rules = coerceEfficiencyImportItem(raw[1]);
  assert.equal(rules.fields?.[1]?.name, '开关');
  assert.equal(rules.fields?.[1]?.kind, 'toggle');
  assert.equal(rules.fields?.[1]?.onText, 'true');
  assert.equal(rules.fields?.[1]?.offText, 'false');
});

test('template CSV parses back into importable items', () => {
  const raw = parseEfficiencyImportPayload(efficiencyImportTemplateCsv());
  const items = raw.map((entry) => coerceEfficiencyImportItem(entry));
  assert.equal(items.length, 3);
  const blood = items.find((item) => item.name === '嗜血本能');
  assert.equal(blood?.fields?.length, 2);
  const nbt = items.find((item) => item.name === '修改nbt');
  assert.equal(nbt?.fields, undefined);
  const rules = items.find((item) => item.name === '游戏规则');
  assert.equal(rules?.fields?.[1]?.kind, 'toggle');
});

test('imports text fields and multi-condition display rules from JSON', () => {
  const raw = parseEfficiencyImportPayload(JSON.stringify([{
    name: '条件指令',
    target: '/give @s diamond $(数量) $(备注)',
    fields: [
      { name: '数量', kind: 'number', value: '64', step: 1 },
      { name: '备注', kind: 'text', value: '', conditions: [{ field: '数量', value: '64' }] },
    ],
  }]));
  const input = coerceEfficiencyImportItem(raw[0]);
  assert.equal(input.fields?.[1]?.kind, 'text');
  assert.equal(input.fields?.[1]?.value, '');
  assert.deepEqual(input.fields?.[1]?.conditions, [{ field: '数量', value: '64' }]);
});

test('parses display condition columns from Excel style tables', () => {
  const csv = [
    '名称,指令原文,字段名,类型,默认值,下拉选项,显示条件,条件组合',
    '条件指令,/give @s $(模式) $(数量) $(附魔),模式,下拉,生存,生存|创造,,',
    '条件指令,/give @s $(模式) $(数量) $(附魔),数量,数字,64,,,,',
    '条件指令,/give @s $(模式) $(数量) $(附魔),附魔,文本,,,"模式=创造|数量=64",任一',
  ].join('\n');
  const raw = parseEfficiencyImportPayload(csv);
  const input = coerceEfficiencyImportItem(raw[0]);
  assert.equal(input.fields?.[2]?.kind, 'text');
  assert.deepEqual(input.fields?.[2]?.conditions, [{ field: '模式', value: '创造' }, { field: '数量', value: '64' }]);
  assert.equal(input.fields?.[2]?.conditionMode, 'any');
  assert.throws(() => parseEfficiencyImportPayload([
    '名称,指令原文,字段名,类型,默认值,显示条件',
    '条件指令,/give @s $(模式),模式,文本,,模式创造',
  ].join('\n')), /显示条件/);
});
