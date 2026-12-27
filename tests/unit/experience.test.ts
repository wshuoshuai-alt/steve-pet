import test from 'node:test';
import assert from 'node:assert/strict';
import {
  localDateKey,
  MAX_TIMER_DELAY_MS,
  nextReminderDelay,
  parsePersistedStats,
  parseReminders,
  parseSettings,
} from '../../src/main/data-validation';
import { assertSettingsPatch } from '../../src/shared/contracts';
import { defaultCompanionLayout } from '../../src/shared/companion-layout';
import { trayClickAction } from '../../src/main/tray-click';

test('local date keys use calendar fields instead of UTC serialization', () => {
  const fakeLocalDate = {
    getFullYear: () => 2026,
    getMonth: () => 6,
    getDate: () => 28,
  } as Date;
  assert.equal(localDateKey(fakeLocalDate), '2026-07-28');
});

test('settings accept only complete, finite, whitelisted values', () => {
  const valid = {
    edgeSnap: true, alwaysOnTop: true, typingReaction: false, clickThrough: false, captureHide: false,
    petScale: 0.8,
    precisionPlacement: false, showPlacementGrid: true,
    pinyinFull: true, pinyinInitials: false, dockEnabled: true, dockAutoHideFullscreen: true,
    orbEnabled: true, orbFunctions: ['safe-boost', 'search', 'screenshot'], hotkeys: {},
    hotkeySearch: '', hotkeyCapture: '',
    theme: 'garden' as const,
    activeSkin: '',
    skins: [],
    faceExpressions: true,
    officeMode: { enabled: true, reminderInterrupt: true, hotkey: '' },
    gameMode: {
      enabled: true,
      detectMode: 'whitelist' as const,
      features: {
        hotkeys: true, screenshot: true, ocr: true, colorPick: true,
        clipboard: true, reminderPopup: true, orb: true,
      },
    },
    audio: { deviceAliases: {} },
    doubaoMonitor: { enabled: true },
    mcMonitor: { enabled: true, repeatMinutes: 0, muted: [] },
    companionLayout: defaultCompanionLayout(),
  };
  assert.deepEqual(parseSettings(valid), valid);
  // 截图隐身已取消：旧配置里的 captureHide: true 也必须归一成 false，保证系统截图能拍到史蒂夫。
  assert.equal(parseSettings({ ...valid, captureHide: true }).captureHide, false);
  assert.deepEqual(
    parseSettings({ ...valid, audio: { deviceAliases: { 'endpoint-a': '  主扬声器  ', 'endpoint-b': '   ' } } }).audio,
    { deviceAliases: { 'endpoint-a': '主扬声器' } },
  );
  assert.throws(() => parseSettings({ ...valid, audio: { deviceAliases: { 'endpoint-a': 3 } } }), /audio alias/);
  assert.doesNotThrow(() => assertSettingsPatch({ audio: { deviceAliases: {} } }));
  assert.throws(() => parseSettings({ ...valid, petScale: Number.NaN }), /petScale/);
  assert.throws(() => parseSettings({ ...valid, petScale: 0.4 }), /petScale/);
  assert.doesNotThrow(() => parseSettings({ ...valid, petScale: 0.81 }));
  assert.throws(() => parseSettings({ ...valid, surprise: true }), /Unknown/);
  assert.throws(() => assertSettingsPatch({ edgeSnap: 1 }), /edgeSnap/);
  assert.throws(() => assertSettingsPatch({ constructor: true }), /Unknown/);
  assert.doesNotThrow(() => assertSettingsPatch({ doubaoMonitor: { enabled: false } }));
  assert.deepEqual(parseSettings({ ...valid, doubaoMonitor: { enabled: false } }).doubaoMonitor, { enabled: false });
  assert.deepEqual(parseSettings({ ...valid, doubaoMonitor: undefined }).doubaoMonitor, { enabled: true });
  assert.throws(() => parseSettings({ ...valid, doubaoMonitor: { enabled: 'no' } }), /doubaoMonitor/);
  assert.doesNotThrow(() => assertSettingsPatch({ mcMonitor: { enabled: false, repeatMinutes: 5 } }));
  assert.deepEqual(parseSettings({ ...valid, mcMonitor: { enabled: false, repeatMinutes: 5 } }).mcMonitor, { enabled: false, repeatMinutes: 5, muted: [] });
  assert.deepEqual(parseSettings({ ...valid, mcMonitor: undefined }).mcMonitor, { enabled: true, repeatMinutes: 0, muted: [] });
  assert.deepEqual(parseSettings({ ...valid, mcMonitor: { enabled: true, repeatMinutes: 0, muted: ['m1', 'm1', 'm2'] } }).mcMonitor.muted, ['m1', 'm2']);
  assert.doesNotThrow(() => assertSettingsPatch({ mcMonitor: { enabled: true, repeatMinutes: 0, muted: ['m1'] } }));
  // mcMonitor 在设置里是整体替换：残缺对象必须被拒绝，避免把已开启/重复提醒重置成默认值。
  assert.throws(() => assertSettingsPatch({ mcMonitor: { muted: ['m1'] } }), /mcMonitor\.enabled/);
  assert.throws(() => assertSettingsPatch({ mcMonitor: { enabled: true, repeatMinutes: 0, muted: 'm1' } }), /mcMonitor\.muted/);
  assert.throws(() => parseSettings({ ...valid, mcMonitor: { enabled: 'no', repeatMinutes: 0 } }), /mcMonitor/);
  assert.throws(() => assertSettingsPatch({ mcMonitor: { enabled: true, repeatMinutes: -1 } }), /repeatMinutes/);
  assert.throws(() => assertSettingsPatch({ mcMonitor: { enabled: true, repeatMinutes: 1.5 } }), /repeatMinutes/);
});

test('legacy office auto-detect settings migrate into the independent game mode', () => {
  const legacy = {
    edgeSnap: true, alwaysOnTop: true, typingReaction: false, clickThrough: false, captureHide: false,
    petScale: 0.8,
    precisionPlacement: false, showPlacementGrid: true,
    pinyinFull: true, pinyinInitials: false, dockEnabled: true, dockAutoHideFullscreen: true,
    orbEnabled: true, orbFunctions: ['safe-boost', 'search', 'screenshot'], hotkeys: {},
    hotkeySearch: '', hotkeyCapture: '',
    theme: 'garden' as const,
    activeSkin: '',
    skins: [],
    faceExpressions: true,
    officeMode: {
      enabled: true, autoDetect: false, detectMode: 'anyFullscreen' as const,
      windowedTopmost: false, reminderInterrupt: false, hotkey: '',
    },
    audio: { deviceAliases: {} },
    doubaoMonitor: { enabled: true },
    mcMonitor: { enabled: true, repeatMinutes: 0 },
    companionLayout: defaultCompanionLayout(),
  };
  const parsed = parseSettings(legacy);
  assert.deepEqual(parsed.officeMode, { enabled: true, reminderInterrupt: false, hotkey: '' });
  assert.equal(parsed.gameMode.enabled, false);
  assert.equal(parsed.gameMode.detectMode, 'whitelist');
  assert.deepEqual(parsed.gameMode.features, {
    hotkeys: true, screenshot: true, ocr: true, colorPick: true,
    clipboard: true, reminderPopup: true, orb: true,
  });

  const game = {
    enabled: true,
    detectMode: 'whitelist' as const,
    features: {
      hotkeys: true, screenshot: true, ocr: true, colorPick: true,
      clipboard: true, reminderPopup: true, orb: true,
    },
  };
  const custom = parseSettings({ ...legacy, officeMode: parsed.officeMode, gameMode: { ...game, features: { ...game.features, ocr: false } } });
  assert.equal(custom.gameMode.features.ocr, false);
  assert.doesNotThrow(() => assertSettingsPatch({ gameMode: game }));
  assert.throws(
    () => parseSettings({ ...legacy, officeMode: parsed.officeMode, gameMode: { ...game, features: { ...game.features, orb: 'yes' } } }),
    /gameMode feature/,
  );
  // 截图关闭时 OCR 与取色强制关闭；旧配置的 anyFullscreen 自动迁移为 whitelist。
  const noShot = parseSettings({
    ...legacy,
    officeMode: parsed.officeMode,
    gameMode: { ...game, detectMode: 'anyFullscreen', features: { ...game.features, screenshot: false, ocr: true, colorPick: true } },
  });
  assert.equal(noShot.gameMode.detectMode, 'whitelist');
  assert.equal(noShot.gameMode.features.screenshot, false);
  assert.equal(noShot.gameMode.features.ocr, false);
  assert.equal(noShot.gameMode.features.colorPick, false);
});

test('persisted stats and reminders reject malformed values', () => {
  const stats = {
    affection: 12,
    mood: 80,
    todayInteractions: 3,
    totalCompanionMs: 1234,
    lastInteractionDate: '2026-07-28',
  };
  assert.deepEqual(parsePersistedStats(stats), stats);
  assert.throws(() => parsePersistedStats({ ...stats, todayInteractions: 1.5 }), /todayInteractions/);
  assert.throws(() => parseReminders([{ id: 'x', text: '', dueAt: new Date().toISOString(), createdAt: new Date().toISOString() }]), /text/);
});

test('long reminders are split at the platform timer limit', () => {
  const now = Date.parse('2026-01-01T00:00:00.000Z');
  assert.equal(nextReminderDelay(new Date(now + 1_000).toISOString(), now), 1_000);
  assert.equal(nextReminderDelay(new Date(now + MAX_TIMER_DELAY_MS + 60_000).toISOString(), now), MAX_TIMER_DELAY_MS);
  assert.equal(nextReminderDelay(new Date(now - 1).toISOString(), now), 0);
});

test('托盘左键：隐藏时恢复桌宠，已显示时打开菜单而不是直接隐藏', () => {
  assert.equal(trayClickAction(false), 'show');
  assert.equal(trayClickAction(true), 'menu');
});
