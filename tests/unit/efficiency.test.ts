import test from 'node:test';
import assert from 'node:assert/strict';
import { searchEfficiency } from '../../src/main/efficiency/search';
import { parseSettings } from '../../src/main/data-validation';
import { searchSettingsGroups, settingsTextMatches } from '../../src/shared/settings-search';
import {
  assertEfficiencyHotkeys,
  assertOrbFunctions,
  computeOrbLayout,
  DEFAULT_ORB_FUNCTIONS,
  EFFICIENCY_ACTIONS,
  hitOrbBall,
  isCriticalProcessName,
  normalizeOrbFunctions,
  ORB_ACTIONS,
  orbHoverZone,
  orbToastTop,
  resultActionsFor,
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

test('orb layout is an arc around Steve, not a horizontal row', () => {
  const area = { x: 0, y: 0, width: 1920, height: 1080 };
  const pet = { x: 850, y: 400, width: 220, height: 220 };
  const three = computeOrbLayout(pet, DEFAULT_ORB_FUNCTIONS, area);
  assert.equal(three.length, 3);
  assert.equal(three[0]?.size, 48);
  assert.ok((three[0]?.y ?? 0) < pet.y + pet.height, 'side orb sits above the body center');
  assert.ok((three[0]?.x ?? 0) < (three[1]?.x ?? 0), 'orbs run left to right');
  assert.ok((three[1]?.y ?? 0) < (three[2]?.y ?? 0), 'middle orb is the highest point of the arc');
  const eight = computeOrbLayout(pet, EFFICIENCY_ACTIONS, area);
  assert.equal(eight.length, 8);
  assert.equal(eight[0]?.size, 42);
  for (const ball of eight) {
    assert.ok(ball.x >= 0 && ball.x <= area.width);
    assert.ok(ball.y >= 0 && ball.y <= area.height);
  }
  const corner = computeOrbLayout({ x: 0, y: 0, width: 220, height: 220 }, EFFICIENCY_ACTIONS, area);
  for (const ball of corner) {
    assert.ok(ball.x >= 27 && ball.y >= 27, 'edge positions are clamped inside the work area');
  }
});

test('office head orbs sit fully above the head instead of covering the face', () => {
  const area = { x: 0, y: 0, width: 1920, height: 1040 };
  const head = { x: 1800, y: 700, width: 44, height: 44 };
  for (const functions of [DEFAULT_ORB_FUNCTIONS, EFFICIENCY_ACTIONS]) {
    for (const ball of computeOrbLayout(head, functions, area, 'head')) {
      assert.ok(ball.y + ball.size / 2 <= head.y, 'bottom edge of every orb stays above the head top');
    }
  }
});

test('orb hit area covers the hover-scaled edge and stops outside it', () => {
  const ball = { action: 'safe-boost' as const, x: 100, y: 100, size: 48 };
  assert.equal(hitOrbBall({ x: 100, y: 100 }, [ball]), 'safe-boost');
  assert.equal(hitOrbBall({ x: 131, y: 100 }, [ball]), 'safe-boost');
  assert.equal(hitOrbBall({ x: 133, y: 100 }, [ball]), undefined);
});

test('three orbs are a compact cluster, not a wide arc', () => {
  const area = { x: 0, y: 0, width: 1920, height: 1080 };
  const pet = { x: 850, y: 400, width: 220, height: 220 };
  const three = computeOrbLayout(pet, DEFAULT_ORB_FUNCTIONS, area);
  const width = (three[2]?.x ?? 0) - (three[0]?.x ?? 0) + 48;
  assert.ok(width <= 160, `three-orb cluster should stay compact, got ${width}px`);
  assert.ok(width >= 120, `three-orb cluster should not collapse into one ball, got ${width}px`);
});

test('four or more orbs wrap into rows instead of widening with every ball', () => {
  const area = { x: 0, y: 0, width: 1920, height: 1080 };
  const pet = { x: 850, y: 400, width: 220, height: 220 };
  const box = (balls: ReturnType<typeof computeOrbLayout>) => {
    const xs = balls.map((ball) => ball.x);
    const ys = balls.map((ball) => ball.y);
    return {
      width: Math.max(...xs) - Math.min(...xs) + (balls[0]?.size ?? 0),
      height: Math.max(...ys) - Math.min(...ys) + (balls[0]?.size ?? 0),
      rows: new Set(ys.map((y) => Math.round(y))).size,
    };
  };
  const two = box(computeOrbLayout(pet, EFFICIENCY_ACTIONS.slice(0, 2), area));
  const four = box(computeOrbLayout(pet, EFFICIENCY_ACTIONS.slice(0, 4), area));
  const eight = box(computeOrbLayout(pet, EFFICIENCY_ACTIONS, area));
  assert.ok(four.width <= two.width + 12, `4 balls must not be wider than 2, got ${four.width} vs ${two.width}`);
  assert.equal(four.rows, 2, '4 balls stack into 2 rows');
  assert.ok(four.height <= 120, `4-ball block must stay short, got ${four.height}`);
  assert.ok(eight.width <= 230, `8 balls must stay within a narrow block, got ${eight.width}`);
  assert.equal(eight.rows, 2, '8 balls stack into 2 rows of 4');
});

test('orb hover zone bridges the gap between Steve and the top orb', () => {
  const area = { x: 0, y: 0, width: 1920, height: 1080 };
  const pet = { x: 850, y: 400, width: 220, height: 220 };
  const three = computeOrbLayout(pet, DEFAULT_ORB_FUNCTIONS, area);
  assert.equal(orbHoverZone({ x: 960, y: 510 }, pet, three), true, 'inside Steve');
  assert.equal(orbHoverZone({ x: 960, y: 380 }, pet, three), true, 'between Steve top and the top orb');
  assert.equal(orbHoverZone({ x: 960, y: 368 }, pet, three), true, 'on the top orb');
  assert.equal(orbHoverZone({ x: 200, y: 200 }, pet, three), false, 'far away');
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
