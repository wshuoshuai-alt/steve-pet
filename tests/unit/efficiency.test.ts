import test from 'node:test';
import assert from 'node:assert/strict';
import { searchEfficiency } from '../../src/main/efficiency/search';
import { parseSettings } from '../../src/main/data-validation';
import { searchSettingsGroups, settingsTextMatches } from '../../src/shared/settings-search';
import { ORB_LAYOUT_PRESET, petStageCenter } from '../../src/shared/orb-layout';
import {
  annotationBounds,
  hitAnnotation,
  hitAnnotationIndex,
  translateAnnotation,
  type Annotation,
} from '../../src/renderer/capture/annotation-math';
import {
  assertEfficiencyHotkeys,
  assertEfficiencyItemInput,
  assertOrbFunctions,
  commandConditionChoices,
  commandConditionMatches,
  commandFieldValues,
  commandFieldVisibility,
  commandFieldIssue,
  commandFieldIssues,
  commandFieldsForTarget,
  commandOptionValues,
  computeOrbLayout,
  DEFAULT_ORB_FUNCTIONS,
  EFFICIENCY_ACTIONS,
  expandCommandNumbers,
  hitOrbBall,
  isCriticalProcessName,
  joinCommandOption,
  normalizeEfficiencyItemInput,
  normalizeOrbFunctions,
  ORB_ACTIONS,
  orbHoverZone,
  orbToastPlacement,
  orbToastTop,
  parseCommandFieldNames,
  renderCommandText,
  renderCommandWithFields,
  resultActionsFor,
  splitCommandOption,
  visibleCommandFields,
  type CommandField,
  type EfficiencyItem,
} from '../../src/shared/efficiency';

function item(name: string, target: string, category: EfficiencyItem['category'], note?: string): EfficiencyItem {
  const now = new Date().toISOString();
  return {
    id: `item-${name}`,
    name,
    category,
    target,
    note,
    createdAt: now,
    updatedAt: now,
    useCount: 0,
  };
}

const items: EfficiencyItem[] = [
  item('回收站', 'C:\\Windows\\RecycleBin', 'folder', '系统回收站'),
  item('PCL2 启动器', 'D:\\你的世界\\你的世界启动器pcl2.exe', 'launch', 'Minecraft 启动器'),
  item('复制指令', '/give @s diamond 64', 'mc-command', 'MC 测试指令'),
];

test('efficiency search matches Chinese and full pinyin by default', () => {
  assert.equal(searchEfficiency(items, '回收', false)[0]?.name, '回收站');
  assert.equal(searchEfficiency(items, 'huishouzhan', false)[0]?.name, '回收站');
});

test('pinyin initials are optional and disabled by default', () => {
  assert.equal(searchEfficiency(items, 'hs', false).some((entry) => entry.name === '回收站'), false);
  assert.equal(searchEfficiency(items, 'hs', true).some((entry) => entry.name === '回收站'), true);
});

test('multi-word search matches tokens across different fields', () => {
  const result = searchEfficiency(items, 'pcl 启动', false);
  assert.equal(result[0]?.name, 'PCL2 启动器');
  assert.equal(searchEfficiency(items, 'mc 指令', false).some((entry) => entry.name === '复制指令'), true);
});

test('builtin tools are searchable by pinyin and Chinese', () => {
  assert.equal(searchEfficiency(items, 'jietu', false).some((entry) => entry.builtin === 'capture'), true);
  assert.equal(searchEfficiency(items, '截图', false).some((entry) => entry.builtin === 'capture'), true);
});

test('full pinyin switch is honored by efficiency search', () => {
  const off = { pinyinFull: false, pinyinInitials: false };
  assert.equal(searchEfficiency(items, 'huishouzhan', off).some((entry) => entry.name === '回收站'), false);
  assert.equal(searchEfficiency(items, 'jietu', off).some((entry) => entry.builtin === 'capture'), false);
  assert.equal(searchEfficiency(items, '截图', off).some((entry) => entry.builtin === 'capture'), true);
});

test('pinyin initials switch is independent from full pinyin', () => {
  const initialsOnly = { pinyinFull: false, pinyinInitials: true };
  assert.equal(searchEfficiency(items, 'hs', initialsOnly).some((entry) => entry.name === '回收站'), true);
  assert.equal(searchEfficiency(items, 'huishouzhan', initialsOnly).some((entry) => entry.name === '回收站'), false);
});

test('settings search honors full pinyin and initials switches', () => {
  const off = { pinyinFull: false, pinyinInitials: false };
  assert.equal(settingsTextMatches('置顶显示', 'zhiding', off), false);
  assert.equal(settingsTextMatches('置顶显示', 'zhiding', { pinyinFull: true, pinyinInitials: false }), true);
  assert.equal(settingsTextMatches('回收站', 'hs', off), false);
  assert.equal(settingsTextMatches('回收站', 'hs', { pinyinFull: false, pinyinInitials: true }), true);
  assert.deepEqual(searchSettingsGroups('zhiding', off), []);
  assert.equal(searchSettingsGroups('zhiding', { pinyinFull: true, pinyinInitials: false }).some((group) => group.id === 'window'), true);
});

test('system and assistant host processes are protected from system boost', () => {
  assert.equal(isCriticalProcessName('System'), true);
  assert.equal(isCriticalProcessName('explorer.exe'), true);
  assert.equal(isCriticalProcessName('Doubao'), true);
  assert.equal(isCriticalProcessName('chrome'), false);
});

test('v3 defaults: three non-duplicate orbs and no global hotkeys', () => {
  const settings = parseSettings({
    edgeSnap: true, alwaysOnTop: true, typingReaction: false, clickThrough: false,
    petScale: 1, hotkeySearch: 'Control+K', hotkeyCapture: 'Control+Shift+S',
  });
  assert.deepEqual(settings.orbFunctions, ['safe-boost', 'search', 'screenshot']);
  assert.equal(settings.orbEnabled, true);
  assert.deepEqual(settings.hotkeys, {});
  assert.equal(settings.hotkeySearch, '');
  assert.equal(settings.hotkeyCapture, '');
});

test('orb functions allow 1–6, reject zero, overflow, duplicates and screenshot-only actions', () => {
  assert.throws(() => assertOrbFunctions([]), /1–6/);
  assert.throws(() => assertOrbFunctions([...EFFICIENCY_ACTIONS, 'search']), /1–6/);
  assert.throws(() => assertOrbFunctions(['search', 'search']), /重复/);
  assert.throws(() => assertOrbFunctions(['search', 'ocr']), /截图/);
  assert.throws(() => assertOrbFunctions(['search', 'color']), /截图/);
  assert.doesNotThrow(() => assertOrbFunctions([...ORB_ACTIONS]));
});

test('screenshot-only actions are dropped when loading old settings', () => {
  assert.deepEqual(normalizeOrbFunctions(['search', 'ocr', 'color', 'screenshot']), ['search', 'screenshot']);
  assert.deepEqual(normalizeOrbFunctions(['ocr', 'color']), [...DEFAULT_ORB_FUNCTIONS]);
});

test('悬浮球使用导出的身体正中预设，8 个及以上环绕且贴边不越界', () => {
  const area = { x: 0, y: 0, width: 1920, height: 1080 };
  const pet = { x: 850, y: 400, width: 220, height: 220 };
  const center = petStageCenter(pet);
  assert.deepEqual(center, { x: 960, y: 502 }, '原点取实际渲染舞台中心（扣掉脚底 HUD 留白）');
  assert.deepEqual(ORB_LAYOUT_PRESET.layouts.body['3']?.map(({ offsetX, offsetY }) => ({ offsetX, offsetY })), [
    { offsetX: -52, offsetY: -37 },
    { offsetX: 0, offsetY: -80 },
    { offsetX: 52, offsetY: -37 },
  ]);
  assert.deepEqual(ORB_LAYOUT_PRESET.layouts.body['4']?.map(({ offsetX, offsetY }) => ({ offsetX, offsetY })), [
    { offsetX: -53, offsetY: -35 },
    { offsetX: -25, offsetY: -80 },
    { offsetX: 25, offsetY: -80 },
    { offsetX: 53, offsetY: -35 },
  ]);
  assert.deepEqual(ORB_LAYOUT_PRESET.symmetry.body['4'], { axis: [], pairs: [[0, 3], [1, 2]] });
  assert.deepEqual(ORB_LAYOUT_PRESET.symmetry.body['5'], { axis: [2], pairs: [[0, 4], [1, 3]] });
  const three = computeOrbLayout(pet, DEFAULT_ORB_FUNCTIONS, area);
  assert.deepEqual(three.map((ball) => [ball.x, ball.y]), [[908, 465], [960, 422], [1012, 465]]);
  assert.equal(three.length, 3);
  assert.equal(three[0]?.size, 48);
  assert.ok((three[0]?.x ?? 0) < (three[1]?.x ?? 0) && (three[1]?.x ?? 0) < (three[2]?.x ?? 0), 'three orbs run left to right');
  assert.equal((three[0]?.x ?? 0) + (three[2]?.x ?? 0), center.x * 2, 'side orbs are symmetric around body center');
  assert.ok((three[1]?.y ?? 0) < (three[0]?.y ?? 0));
  assert.equal(three[0]?.y, three[2]?.y);
  for (let index = 1; index < three.length; index += 1) {
    assert.ok((three[index]?.x ?? 0) - (three[index - 1]?.x ?? 0) >= 48 + 4, 'three orbs stay compact without overlapping');
  }
  const four = computeOrbLayout(pet, EFFICIENCY_ACTIONS.slice(0, 4), area);
  assert.deepEqual(four.map((ball) => [ball.x, ball.y]), [[907, 467], [935, 422], [985, 422], [1013, 467]], '全身 4 个球使用导出的预设');
  const five = computeOrbLayout(pet, EFFICIENCY_ACTIONS.slice(0, 5), area);
  assert.deepEqual(five.map((ball) => [ball.x, ball.y]), [[898, 505], [915, 453], [960, 422], [1005, 453], [1022, 505]]);
  const six = computeOrbLayout(pet, EFFICIENCY_ACTIONS.slice(0, 6), area);
  assert.deepEqual(six.map((ball) => [ball.x, ball.y]), [[898, 515], [903, 470], [932, 422], [988, 422], [1017, 470], [1022, 515]]);
  const eight = computeOrbLayout(pet, EFFICIENCY_ACTIONS, area);
  assert.equal(eight.length, 8);
  assert.equal(eight[0]?.size, 42);
  const eightRadii = eight.map((ball) => Math.hypot(ball.x - center.x, ball.y - center.y));
  assert.ok(Math.max(...eightRadii) - Math.min(...eightRadii) <= 1, 'eight orbs form a full ring');
  for (const ball of eight) {
    assert.ok(ball.x >= 27 && ball.x <= area.width - 27);
    assert.ok(ball.y >= 27 && ball.y <= area.height - 27);
  }
  const corner = computeOrbLayout({ x: 0, y: 0, width: 220, height: 220 }, EFFICIENCY_ACTIONS, area);
  for (const ball of corner) {
    assert.ok(ball.x >= 27 && ball.y >= 27, 'edge positions are clamped inside the work area');
  }
});

test('办公头模式：3 个球在头顶微弧，4 个以上围绕头部成圆且不盖住头', () => {
  const area = { x: 0, y: 0, width: 1920, height: 1040 };
  const head = { x: 1600, y: 700, width: 44, height: 44 };
  const center = petStageCenter(head);
  const three = computeOrbLayout(head, DEFAULT_ORB_FUNCTIONS, area, 'head');
  for (const ball of three) {
    assert.ok(ball.y + ball.size / 2 <= head.y - 3, 'three head orbs stay fully above the head');
  }
  assert.equal((three[1]?.y ?? 0) + 30, three[0]?.y);
  const balls = computeOrbLayout(head, EFFICIENCY_ACTIONS, area, 'head');
  const radii = balls.map((ball) => Math.hypot(ball.x - center.x, ball.y - center.y));
  assert.ok(Math.max(...radii) - Math.min(...radii) <= 1);
  for (const ball of balls) {
    assert.ok(Math.hypot(ball.x - center.x, ball.y - center.y) >= Math.hypot(head.width, head.height) / 2 + ball.size / 2 - 1);
  }
});

test('orb hit area covers the hover-scaled edge and stops outside it', () => {
  const ball = { action: 'safe-boost' as const, x: 100, y: 100, size: 48 };
  assert.equal(hitOrbBall({ x: 100, y: 100 }, [ball]), 'safe-boost');
  assert.equal(hitOrbBall({ x: 131, y: 100 }, [ball]), 'safe-boost');
  assert.equal(hitOrbBall({ x: 133, y: 100 }, [ball]), undefined);
});

test('1–2 个悬浮球按导出预设紧凑排布', () => {
  const area = { x: 0, y: 0, width: 1920, height: 1080 };
  const pet = { x: 850, y: 400, width: 220, height: 220 };
  const two = computeOrbLayout(pet, EFFICIENCY_ACTIONS.slice(0, 2), area);
  assert.deepEqual(two.map((ball) => [ball.x, ball.y]), [[929, 422], [991, 422]]);
  assert.ok((two[0]?.x ?? 0) < (two[1]?.x ?? 0), 'orbs run left to right');
});

test('orb hover zone covers Steve and the orb cluster, rejects far points', () => {
  const area = { x: 0, y: 0, width: 1920, height: 1080 };
  const pet = { x: 850, y: 400, width: 220, height: 220 };
  const three = computeOrbLayout(pet, DEFAULT_ORB_FUNCTIONS, area);
  const topOrb = three[1]!;
  assert.equal(orbHoverZone({ x: 960, y: 510 }, pet, three), true, 'inside Steve');
  assert.equal(orbHoverZone({ x: 960, y: 420 }, pet, three), true, 'upper area of Steve');
  assert.equal(orbHoverZone({ x: topOrb.x, y: topOrb.y }, pet, three), true, 'on the top orb');
  assert.equal(orbHoverZone({ x: 200, y: 200 }, pet, three), false, 'far away');
  assert.equal(orbHoverZone({ x: 960, y: 370 }, pet, three), false, 'above the preset cluster');
});

test('result actions differ by target type', () => {
  assert.deepEqual(resultActionsFor({ category: 'file' }), ['open', 'reveal', 'open-with', 'edit']);
  assert.deepEqual(resultActionsFor({ category: 'folder' }), ['open', 'reveal', 'edit']);
  assert.deepEqual(resultActionsFor({ category: 'web' }), ['open', 'copy', 'edit']);
  assert.deepEqual(resultActionsFor({ category: 'mc-command' }), ['copy', 'edit']);
  assert.deepEqual(resultActionsFor({ builtin: 'capture', category: 'tool' }), ['run']);
});

test('global hotkeys may be empty and cannot reuse one accelerator', () => {
  assert.doesNotThrow(() => assertEfficiencyHotkeys({}));
  assert.doesNotThrow(() => assertEfficiencyHotkeys({ search: '', screenshot: 'Control+Shift+S' }));
  assert.throws(() => assertEfficiencyHotkeys({ search: 'Control+K', screenshot: 'control+k' }), /重复/);
});

test('悬浮球结果 toast 放在球簇上方，不落进史蒂夫窗口', () => {
  const area = { x: 0, y: 0, width: 1920, height: 1080 };
  const pet = { x: 850, y: 400, width: 220, height: 220 };
  const balls = computeOrbLayout(pet, DEFAULT_ORB_FUNCTIONS, area);
  const top = orbToastTop(balls, 44);
  assert.ok(top >= 8);
  assert.ok(top < pet.y, `toast top ${top} should sit above Steve top ${pet.y}`);
  assert.equal(orbToastTop([], 44), 8);
});

test('悬浮球 toast 不与球簇重叠：上方放得下放上方，贴屏幕顶时改放球簇下方且不越界', () => {
  const area = { x: 0, y: 0, width: 1920, height: 1080 };
  const pet = { x: 850, y: 400, width: 220, height: 220 };
  const balls = computeOrbLayout(pet, DEFAULT_ORB_FUNCTIONS, area);
  const above = orbToastPlacement(balls, 240, 44, { width: 1920, height: 1080 });
  const topEdge = Math.min(...balls.map((ball) => ball.y - ball.size / 2));
  assert.equal(above.placement, 'above');
  assert.ok(above.top + 44 <= topEdge, `toast bottom ${above.top + 44} should clear ball top ${topEdge}`);
  assert.ok(above.left - 120 >= 8 && above.left + 120 <= 1912);

  const nearTop = computeOrbLayout({ x: 850, y: 0, width: 220, height: 220 }, DEFAULT_ORB_FUNCTIONS, area);
  const below = orbToastPlacement(nearTop, 240, 44, { width: 1920, height: 1080 });
  const bottomEdge = Math.max(...nearTop.map((ball) => ball.y + ball.size / 2));
  assert.equal(below.placement, 'below');
  assert.ok(below.top >= bottomEdge + 10, `toast top ${below.top} should sit below ball bottom ${bottomEdge}`);

  const edge = orbToastPlacement(balls, 380, 44, { width: 500, height: 1080 });
  assert.ok(edge.left - 190 >= 8, `toast left ${edge.left - 190} should stay inside viewport`);
  assert.ok(edge.left + 190 <= 492, `toast right ${edge.left + 190} should stay inside viewport`);
});

test('MC 指令占位：解析、渲染与按占位整理字段', () => {
  const target = '/give @s diamond $(数量)';
  assert.deepEqual(parseCommandFieldNames(target), ['数量']);
  assert.deepEqual(parseCommandFieldNames('$(a) $(b) $(a)'), ['a', 'b']);
  assert.equal(renderCommandText(target, { 数量: '64' }), '/give @s diamond 64');
  assert.equal(renderCommandText('$(a) $(b)', { a: '1' }), '1 $(b)', '没给值的字段保留占位');
  assert.equal(renderCommandText(target, {}), target);

  const merged = commandFieldsForTarget('/tp @s $(x) $(y) $(z)', [
    { name: 'y', kind: 'number', value: '64', step: 2 },
    { name: 'gone', kind: 'text', value: 'x' },
  ]);
  assert.deepEqual(merged.map((field) => field.name), ['x', 'y', 'z'], '顺序跟指令一致，多余字段丢掉');
  assert.equal(merged[1]?.step, 2, '已有字段的步长要保住');
  assert.equal(merged[0]?.kind, 'text', '缺定义的字段先按文本补');
  assert.deepEqual(commandFieldValues(merged), { x: '', y: '64', z: '' });
});

test('MC 指令：把独立数字拆成字段，不动已有占位和 ID', () => {
  const once = expandCommandNumbers('/give @s diamond 64');
  assert.equal(once.target, '/give @s diamond $(数量)');
  assert.deepEqual(once.fields, [{ name: '数量', kind: 'number', value: '64', step: 1 }]);

  const twice = expandCommandNumbers('/setblock ~1 ~-2 ~3 minecraft:stone');
  assert.equal(twice.target, '/setblock ~$(数量) ~$(数量2) ~$(数量3) minecraft:stone');
  assert.deepEqual(twice.fields.map((field) => field.value), ['1', '-2', '3']);

  const keep = expandCommandNumbers('/give @s diamond $(数量) 8');
  assert.equal(keep.target, '/give @s diamond $(数量) $(数量2)', '已有占位里的数字不能被再拆一次');
  assert.equal(keep.fields.length, 1);
  assert.equal(keep.fields[0]?.name, '数量2');

  assert.equal(expandCommandNumbers('/give @s minecraft:diamond_sword').fields.length, 0, 'ID 里的字符不拆');
});

test('MC 指令字段校验与归一化', () => {
  const base = { name: '给钻石', category: 'mc-command' as const, target: '/give @s diamond $(数量)' };
  assert.doesNotThrow(() => assertEfficiencyItemInput({ ...base, fields: [{ name: '数量', kind: 'number', value: '64', step: 1 }] }));
  assert.throws(() => assertEfficiencyItemInput({ ...base, fields: [{ name: '数量', kind: 'bones', value: '1' }] }), /类型/);
  assert.throws(() => assertEfficiencyItemInput({ ...base, fields: [{ name: '数量 空格', kind: 'text', value: '1' }] }), /字段名/);
  assert.throws(() => assertEfficiencyItemInput({ ...base, fields: [
    { name: '数量', kind: 'text', value: '1' },
    { name: '数量', kind: 'text', value: '2' },
  ] }), /重复/);
  assert.throws(() => assertEfficiencyItemInput({ ...base, fields: [{ name: '数量', kind: 'number', value: '1', step: Number.NaN }] }), /步长/);

  const noted = commandFieldsForTarget('/tp @s $(x) $(y) $(z)', [
    { name: 'x', kind: 'number', value: '1', note: '横坐标' },
    { name: 'y', kind: 'list', value: 'a', options: ['a // 甲'], note: '纵坐标' },
    { name: 'z', kind: 'toggle', value: 'true', onText: 'true', offText: 'false', note: '是否启用' },
  ]);
  assert.deepEqual(noted.map((field) => field.note), ['横坐标', '纵坐标', '是否启用'], '三种字段的备注都要保住');
  assert.doesNotThrow(() => assertEfficiencyItemInput({ ...base, fields: [
    { name: '数量', kind: 'number', value: '1', step: 1, note: '要挖多少个' },
  ] }));
  assert.throws(() => assertEfficiencyItemInput({ ...base, fields: [
    { name: '数量', kind: 'number', value: '1', step: 1, note: 'x'.repeat(41) },
  ] }), /备注/);

  const normalized = normalizeEfficiencyItemInput({
    ...base,
    fields: [{ name: '数量', kind: 'number', value: ' 8 ' }],
  });
  assert.deepEqual(normalized.fields, [{ name: '数量', kind: 'number', value: '8', step: 1 }]);
  assert.equal(normalizeEfficiencyItemInput({ ...base, target: '/give @s diamond 64' }).fields, undefined, '没有占位就不留字段');
  assert.equal(normalizeEfficiencyItemInput({
    name: '网页', category: 'web', target: 'https://example.com', fields: [{ name: 'x', kind: 'text', value: '1' }],
  }).fields, undefined, '非 MC 指令不存字段');
});

test('MC 指令下拉与开关字段', () => {
  const base = { name: '模式', category: 'mc-command' as const, target: '/gamemode $(模式) @s' };

  assert.doesNotThrow(() => assertEfficiencyItemInput({
    ...base,
    fields: [{ name: '模式', kind: 'list', value: 'survival', options: ['survival', 'creative'] }],
  }));
  assert.throws(() => assertEfficiencyItemInput({
    ...base, fields: [{ name: '模式', kind: 'list', value: 'survival' }],
  }), /下拉选项/);
  assert.throws(() => assertEfficiencyItemInput({
    ...base, fields: [{ name: '模式', kind: 'list', value: 'survival', options: ['survival', 'survival'] }],
  }), /重复/);
  assert.doesNotThrow(() => assertEfficiencyItemInput({
    ...base, fields: [{ name: '模式', kind: 'toggle', value: 'true', onText: 'true', offText: 'false' }],
  }));
  assert.throws(() => assertEfficiencyItemInput({
    ...base, fields: [{ name: '模式', kind: 'toggle', value: 'true', onText: 'same', offText: 'same' }],
  }), /同一个词/);

  const normalized = normalizeEfficiencyItemInput({
    ...base,
    fields: [{ name: '模式', kind: 'list', value: 'unknown', options: ['survival', 'creative'] }],
  });
  assert.equal(normalized.fields?.[0]?.value, 'survival', '值不在选项里就归到第一项');

  const toggle = commandFieldsForTarget('/gamerule keepInventory $(开关)', [
    { name: '开关', kind: 'toggle', value: '' },
  ]);
  assert.deepEqual(toggle[0], {
    name: '开关', kind: 'toggle', value: 'true', onText: 'true', offText: 'false',
  });

  assert.equal(commandFieldIssue({ name: '数量', kind: 'number', value: '99', min: 1, max: 64 }), '不能大于 64');
  assert.equal(commandFieldIssue({ name: '数量', kind: 'number', value: '7', min: 1, max: 64 }), undefined);
  assert.equal(commandFieldIssue({ name: '模式', kind: 'list', value: 'x', options: ['a'] }), '不在下拉选项里');
  assert.equal(commandFieldIssue({ name: '开关', kind: 'toggle', value: 'on', onText: 'true', offText: 'false' }), '开关值不对');
  assert.deepEqual(commandFieldIssues([
    { name: '数量', kind: 'number', value: '' },
    { name: '开关', kind: 'toggle', value: 'true' },
  ]), [{ name: '数量', problem: '还空着' }]);
});

test('MC 指令：选项和开关词可以带 // 备注', () => {
  assert.deepEqual(splitCommandOption('survival // 生存模式'), { value: 'survival', note: '生存模式' });
  assert.deepEqual(splitCommandOption('creative # 创造'), { value: 'creative', note: '创造' });
  assert.deepEqual(splitCommandOption('adventure'), { value: 'adventure', note: '' });
  assert.equal(joinCommandOption('survival', '生存模式'), 'survival // 生存模式');
  assert.equal(joinCommandOption(' survival ', ''), 'survival');
  // 备注里再出现分隔符时只切第一处，余下原样留在备注里。
  assert.deepEqual(splitCommandOption('survival // 生存 // 补充'), { value: 'survival', note: '生存 // 补充' });
  // 40 字值 + 4 字分隔符 + 40 字备注要能存下（上限放到 96）。
  assert.doesNotThrow(() => assertEfficiencyItemInput({
    name: '模式',
    category: 'mc-command',
    target: '/gamemode $(模式) @s',
    fields: [{ name: '模式', kind: 'list', value: 's'.repeat(40), options: [joinCommandOption('s'.repeat(40), 'n'.repeat(40))] }],
  }));

  const options = ['survival // 生存模式', 'creative // 创造'];
  assert.deepEqual(commandOptionValues(options), ['survival', 'creative']);

  const base = { name: '模式', category: 'mc-command' as const, target: '/gamemode $(模式) @s' };
  assert.doesNotThrow(() => assertEfficiencyItemInput({
    ...base,
    fields: [{ name: '模式', kind: 'list', value: 'survival', options }],
  }));
  // 按值判重：备注不一样也算同一个选项
  assert.throws(() => assertEfficiencyItemInput({
    ...base,
    fields: [{ name: '模式', kind: 'list', value: 'survival', options: ['survival // A', 'survival // B'] }],
  }), /重复/);
  assert.throws(() => assertEfficiencyItemInput({
    ...base,
    fields: [{ name: '模式', kind: 'toggle', value: 'true', onText: 'true', offText: 'false', onNote: 'x'.repeat(41) }],
  }), /开关备注/);

  const normalized = normalizeEfficiencyItemInput({
    ...base,
    fields: [{ name: '模式', kind: 'list', value: 'creative', options }],
  });
  assert.equal(normalized.fields?.[0]?.value, 'creative');
  assert.deepEqual(normalized.fields?.[0]?.options, options, '备注原样存下来');

  assert.equal(commandFieldIssue({ name: '模式', kind: 'list', value: 'survival', options }), undefined);
  assert.equal(commandFieldIssue({ name: '模式', kind: 'list', value: '生存模式', options }), '不在下拉选项里');

  const toggle = commandFieldsForTarget('/gamerule keepInventory $(开关)', [
    { name: '开关', kind: 'toggle', value: 'true', onText: 'keep', offText: 'drop', onNote: '保留', offNote: '掉落' },
  ]);
  assert.deepEqual(toggle[0], {
    name: '开关', kind: 'toggle', value: 'keep', onText: 'keep', offText: 'drop', onNote: '保留', offNote: '掉落',
  });
});

test('MC 指令文本字段：默认空白，但复制前必须填写；复制后可按上次值回填', () => {
  const fields: CommandField[] = [
    { name: '内容', kind: 'text', value: '' },
  ];
  assert.doesNotThrow(() => assertEfficiencyItemInput({
    name: '说话', category: 'mc-command', target: '/say $(内容)', fields,
  }));
  assert.deepEqual(commandFieldIssues(fields), [{ name: '内容', problem: '还空着' }]);
  assert.deepEqual(commandFieldIssues(fields, { 内容: '你好' }), []);
  assert.equal(renderCommandWithFields('/say $(内容)', fields, { 内容: '你好' }), '/say 你好');
});

test('MC 指令显示条件：条件不满足时不显示、不校验、不参与复制', () => {
  const fields: CommandField[] = [
    { name: '模式', kind: 'list', value: '生存', options: ['生存 // 普通', '创造 // 飞行'] },
    { name: '数量', kind: 'number', value: '64', step: 1 },
    {
      name: '附加文本', kind: 'text', value: '',
      conditions: [{ field: '模式', value: '创造' }, { field: '数量', value: '64' }],
      conditionMode: 'all',
    },
  ];
  assert.deepEqual(commandFieldVisibility(fields, { 模式: '创造', 数量: '64' }), { 模式: true, 数量: true, 附加文本: true });
  assert.deepEqual(commandFieldVisibility(fields, { 模式: '创造', 数量: '32' }), { 模式: true, 数量: true, 附加文本: false });
  assert.deepEqual(commandFieldVisibility(fields, { 模式: '生存', 数量: '64' }), { 模式: true, 数量: true, 附加文本: false });
  assert.deepEqual(visibleCommandFields(fields, { 模式: '生存', 数量: '64' }).map((field) => field.name), ['模式', '数量']);

  // 隐藏的文本字段空着也不能拦复制
  assert.deepEqual(commandFieldIssues(fields, { 模式: '生存', 数量: '64', 附加文本: '' }), []);
  assert.deepEqual(commandFieldIssues(fields, { 模式: '创造', 数量: '64', 附加文本: '' }), [
    { name: '附加文本', problem: '还空着' },
  ]);
  assert.equal(
    renderCommandWithFields('/give @s diamond $(数量) $(附加文本)', fields, { 模式: '生存', 数量: '64', 附加文本: 'x' }),
    '/give @s diamond 64',
  );
  assert.equal(
    renderCommandWithFields('/give @s diamond $(数量) $(附加文本)', fields, { 模式: '创造', 数量: '64', 附加文本: 'x' }),
    '/give @s diamond 64 x',
  );

  // any 模式：任一条件满足就显示
  const anyFields: CommandField[] = fields.map((field) => (
    field.name === '附加文本' ? { ...field, conditionMode: 'any' as const } : field
  ));
  assert.deepEqual(commandFieldVisibility(anyFields, { 模式: '创造', 数量: '32' }).附加文本, true);
  assert.deepEqual(commandFieldVisibility(anyFields, { 模式: '生存', 数量: '64' }).附加文本, true);
  assert.deepEqual(commandFieldVisibility(anyFields, { 模式: '生存', 数量: '32' }).附加文本, false);
});

test('MC 指令显示条件：嵌套依赖与循环兜底', () => {
  const fields: CommandField[] = [
    { name: '开关', kind: 'toggle', value: '开', onText: '开', offText: '关' },
    { name: '二', kind: 'text', value: '内容', conditions: [{ field: '开关', value: '开' }] },
    { name: '三', kind: 'text', value: '内容', conditions: [{ field: '二', value: '内容' }] },
  ];
  assert.equal(commandFieldVisibility(fields, { 开关: '开', 二: '内容', 三: '内容' }).三, true);
  assert.equal(commandFieldVisibility(fields, { 开关: '关', 二: '内容', 三: '内容' }).二, false);
  assert.equal(commandFieldVisibility(fields, { 开关: '关', 二: '内容', 三: '内容' }).三, false);

  const cyclic: CommandField[] = [
    { name: 'A', kind: 'text', value: 'x', conditions: [{ field: 'B', value: 'x' }] },
    { name: 'B', kind: 'text', value: 'x', conditions: [{ field: 'A', value: 'x' }] },
  ];
  assert.deepEqual(commandFieldVisibility(cyclic, { A: 'x', B: 'x' }), { A: false, B: false });
});

test('MC 指令显示条件校验与数字比较', () => {
  const base = {
    name: '条件测试',
    category: 'mc-command' as const,
    target: '/say $(模式) $(数量) $(文本)',
  };
  const valid = [
    { name: '模式', kind: 'list' as const, value: '创造', options: ['生存', '创造'] },
    { name: '数量', kind: 'number' as const, value: '1', step: 1 },
    { name: '文本', kind: 'text' as const, value: '', conditions: [{ field: '模式', value: '创造' }, { field: '数量', value: '1.0' }], conditionMode: 'any' as const },
  ];
  assert.doesNotThrow(() => assertEfficiencyItemInput({ ...base, fields: valid }));
  assert.equal(commandConditionMatches({ field: '数量', value: '1' }, valid[1]!, '1.0'), true);
  assert.equal(commandConditionMatches({ field: '数量', value: '1' }, valid[1]!, '2'), false);
  assert.deepEqual(commandConditionChoices(valid[0]!), [
    { value: '生存', note: '' },
    { value: '创造', note: '' },
  ]);

  assert.throws(() => assertEfficiencyItemInput({
    ...base,
    fields: [
      { name: '模式', kind: 'list', value: '创造', options: ['生存', '创造'] },
      { name: '文本', kind: 'text', value: '', conditions: [{ field: '模式', value: '飞行' }] },
    ],
  }), /选项/);
  assert.throws(() => assertEfficiencyItemInput({
    ...base,
    fields: [
      { name: '文本', kind: 'text', value: '', conditions: [{ field: '文本', value: 'x' }] },
    ],
  }), /自己|不存在/);
  assert.throws(() => assertEfficiencyItemInput({
    ...base,
    fields: [
      { name: 'A', kind: 'text', value: 'x', conditions: [{ field: 'B', value: 'x' }] },
      { name: 'B', kind: 'text', value: 'x', conditions: [{ field: 'A', value: 'x' }] },
    ],
  }), /循环/);
  assert.throws(() => assertEfficiencyItemInput({
    ...base,
    fields: [
      { name: '模式', kind: 'list', value: '创造', options: ['生存', '创造'] },
      { name: '文本', kind: 'text', value: '', conditionMode: 'xor', conditions: [{ field: '模式', value: '创造' }] },
    ],
  }), /条件组合/);

  const merged = commandFieldsForTarget('/say $(模式) $(文本)', [
    ...valid,
    { name: '被删', kind: 'text', value: 'x', conditions: [{ field: '已不存在', value: 'x' }] },
  ]);
  assert.equal(merged.length, 2);
  assert.deepEqual(merged[1]?.conditions, [{ field: '模式', value: '创造' }]);
  assert.equal(merged[1]?.conditionMode, undefined, '单条条件不需要保存组合方式');

  const render = renderCommandText('/give @s $(a) $(b) 1', { a: '1' }, { hiddenFields: ['b'] });
  assert.equal(render, '/give @s 1 1');
  assert.equal(renderCommandText('$(b) /say hi', {}, { hiddenFields: ['b'] }), '/say hi');
});

test('截图标注：描边命中、空心形状不挡内部作画、平移不改原对象', () => {
  const pen: Annotation = { type: 'pen', points: [{ x: 0, y: 0 }, { x: 100, y: 0 }], color: '#f00', width: 1 };
  assert.equal(hitAnnotation(pen, { x: 50, y: 3 }), true);
  assert.equal(hitAnnotation(pen, { x: 50, y: 30 }), false);

  const arrow: Annotation = { type: 'arrow', x1: 0, y1: 0, x2: 100, y2: 0, color: '#f00', width: 1 };
  assert.equal(hitAnnotation(arrow, { x: 50, y: 4 }), true);
  assert.equal(hitAnnotation(arrow, { x: 50, y: 25 }), false);

  const rect: Annotation = { type: 'rect', x1: 10, y1: 10, x2: 110, y2: 60, color: '#f00', width: 1 };
  assert.equal(hitAnnotation(rect, { x: 60, y: 10 }), true);
  assert.equal(hitAnnotation(rect, { x: 60, y: 35 }), false);

  const ellipse: Annotation = { type: 'ellipse', x1: 10, y1: 10, x2: 110, y2: 60, color: '#f00', width: 1 };
  assert.equal(hitAnnotation(ellipse, { x: 60, y: 10 }), true);
  assert.equal(hitAnnotation(ellipse, { x: 60, y: 35 }), false);

  const mosaic: Annotation = { type: 'mosaic', x1: 10, y1: 10, x2: 50, y2: 50 };
  assert.equal(hitAnnotation(mosaic, { x: 30, y: 30 }), true);
  assert.equal(hitAnnotation(mosaic, { x: 70, y: 30 }), false);

  const text: Annotation = { type: 'text', x: 20, y: 20, text: 'hello', color: '#f00', size: 10 };
  assert.equal(hitAnnotation(text, { x: 40, y: 30 }), true);
  assert.equal(hitAnnotation(text, { x: 120, y: 30 }), false);

  assert.equal(hitAnnotationIndex([pen, text], { x: 80, y: 0 }), 0);
  assert.equal(hitAnnotationIndex([pen, text], { x: 150, y: 30 }), -1);

  const moved = translateAnnotation(pen, 5, -3);
  assert.deepEqual(moved, { ...pen, points: [{ x: 5, y: -3 }, { x: 105, y: -3 }] });
  assert.deepEqual(pen.points[0], { x: 0, y: 0 });
  const movedRect = translateAnnotation(rect, 5, -3);
  assert.deepEqual(annotationBounds(movedRect), { x: 15, y: 7, w: 100, h: 50 });
});
