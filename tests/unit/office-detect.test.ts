import assert from 'node:assert/strict';
import test from 'node:test';
import { detectOfficeTrigger, foregroundBlocksTopmost, pickOfficeTriggerWindow, pickTopmostBlockWindow } from '../../src/main/office-detect';
import { initialModeTracker, manualExitGameTracker, stepModeTracker } from '../../src/main/pet-mode';
import type { ForeignWindow } from '../../src/main/windows-bridge';

function win(partial: Partial<ForeignWindow> = {}): ForeignWindow {
  return {
    hwnd: '1', x: 0, y: 0, w: 1920, h: 1080, fullscreen: false, maximized: false, z: 0, process: '', ...partial,
  };
}

test('办公模式检测：PCL2 启动 Minecraft 后的最大化 java.exe 窗口算游戏', () => {
  const trigger = detectOfficeTrigger(win({ process: 'java.exe', maximized: true }), 'whitelist');
  assert.equal(trigger.on, true);
  assert.match(trigger.reason, /最大化 · java\.exe/);
});

test('办公模式检测：游戏全屏时仍正常触发', () => {
  const trigger = detectOfficeTrigger(win({ process: 'javaw.exe', fullscreen: true }), 'whitelist');
  assert.equal(trigger.on, true);
  assert.match(trigger.reason, /全屏 · javaw\.exe/);
});

test('办公模式检测：游戏窗口化运行时也触发', () => {
  const trigger = detectOfficeTrigger(win({ process: 'java.exe' }), 'whitelist');
  assert.equal(trigger.on, true);
  assert.match(trigger.reason, /窗口化 · java\.exe/);
});

test('办公模式检测：内置名单补全三角洲等常见游戏', () => {
  const trigger = detectOfficeTrigger(win({ process: 'DeltaForceClient-Win64-Shipping.exe' }), 'whitelist');
  assert.equal(trigger.on, true);
  assert.match(trigger.reason, /窗口化 · DeltaForceClient-Win64-Shipping\.exe/);
});

test('办公模式检测：Windows 游戏记录动态补充的游戏进程也能触发，且排除启动器/后台助手', () => {
  const extra = new Set(['newgame-win64-shipping.exe', 'tgp_daemon.exe']);
  assert.equal(detectOfficeTrigger(win({ process: 'newgame-win64-shipping.exe' }), 'whitelist').on, false);
  const trigger = detectOfficeTrigger(win({ process: 'newgame-win64-shipping.exe' }), 'whitelist', extra);
  assert.equal(trigger.on, true);
  assert.match(trigger.reason, /窗口化 · newgame-win64-shipping\.exe/);
  assert.equal(detectOfficeTrigger(win({ process: 'tgp_daemon.exe' }), 'whitelist', extra).on, false);
  const picked = pickOfficeTriggerWindow(win({ process: 'notepad.exe' }), [win({ hwnd: 'D', process: 'newgame-win64-shipping.exe' })], 'whitelist', extra);
  assert.equal(picked?.hwnd, 'D');
  assert.equal(foregroundBlocksTopmost(win({ process: 'newgame-win64-shipping.exe', maximized: true }), extra), true);
  assert.equal(pickTopmostBlockWindow(null, [win({ hwnd: 'D', process: 'newgame-win64-shipping.exe', maximized: true })], extra)?.hwnd, 'D');
});

test('办公模式检测：普通窗口与非游戏进程不触发', () => {
  assert.equal(detectOfficeTrigger(win({ process: 'notepad.exe' }), 'whitelist').on, false);
  assert.equal(detectOfficeTrigger(win({ process: 'chrome.exe', fullscreen: true }), 'whitelist').on, false);
  assert.equal(detectOfficeTrigger(win({ process: 'notepad.exe', maximized: true }), 'whitelist').on, false);
  assert.equal(detectOfficeTrigger(null, 'whitelist').on, false);
});

test('办公模式检测：任何全屏模式排除浏览器，且不把普通最大化窗口当全屏', () => {
  assert.equal(detectOfficeTrigger(win({ process: 'chrome.exe', fullscreen: true }), 'anyFullscreen').on, false);
  assert.equal(detectOfficeTrigger(win({ process: 'notepad.exe', maximized: true }), 'anyFullscreen').on, false);
  assert.equal(detectOfficeTrigger(win({ process: 'notepad.exe', fullscreen: true }), 'anyFullscreen').on, true);
});

test('办公模式检测：前台被桌宠抢走时仍能从窗口列表找到游戏窗口', () => {
  const game = win({ hwnd: 'G', process: 'java.exe', maximized: true });
  const windowed = win({ hwnd: 'W', process: 'java.exe' });
  const picked = pickOfficeTriggerWindow(null, [win({ hwnd: 'B', process: 'chrome.exe' }), game], 'whitelist');
  assert.equal(picked?.hwnd, 'G');
  assert.equal(detectOfficeTrigger(picked, 'whitelist').on, true);
  assert.equal(pickOfficeTriggerWindow(win({ hwnd: 'B', process: 'chrome.exe' }), [game], 'whitelist')?.hwnd, 'G');
  assert.equal(pickOfficeTriggerWindow(null, [windowed], 'whitelist')?.hwnd, 'W');
  assert.equal(pickOfficeTriggerWindow(win({ hwnd: 'B', process: 'notepad.exe' }), [game], 'anyFullscreen'), null);
});

test('办公模式层级：全屏窗口和最大化的已知游戏会临时不置顶', () => {
  assert.equal(foregroundBlocksTopmost(win({ process: 'notepad.exe', fullscreen: true })), true);
  assert.equal(foregroundBlocksTopmost(win({ process: 'java.exe', maximized: true })), true);
  assert.equal(foregroundBlocksTopmost(win({ process: 'notepad.exe', maximized: true })), false);
  assert.equal(foregroundBlocksTopmost(win({ process: 'java.exe' })), false);
  assert.equal(foregroundBlocksTopmost(null), false);
  const windowed = win({ hwnd: 'W', process: 'java.exe' });
  const maximized = win({ hwnd: 'M', process: 'java.exe', maximized: true });
  assert.equal(pickTopmostBlockWindow(windowed, [windowed]), null);
  assert.equal(pickTopmostBlockWindow(maximized, [maximized])?.hwnd, 'M');
  assert.equal(pickTopmostBlockWindow(null, [maximized])?.hwnd, 'M');
  assert.equal(pickTopmostBlockWindow(win({ hwnd: 'C', process: 'chrome.exe' }), [win({ hwnd: 'F', process: 'chrome.exe', fullscreen: true })]), null);
});

test('游戏模式状态机：默认启动游戏，关闭后回默认；关闭游戏模式开关立即退出', () => {
  const base = { gameEnabled: true, officeEnabled: true, gameReason: '窗口化 · java.exe', gameHwnd: 'G' };
  const started = stepModeTracker(initialModeTracker(), { ...base, gameOn: true });
  assert.equal(started.tracker.mode, 'game');
  assert.deepEqual(started.actions, [{ type: 'enter-game', reason: '窗口化 · java.exe', fromMode: 'default' }]);

  const ended = stepModeTracker(started.tracker, { ...base, gameOn: false, gameReason: '' });
  assert.equal(ended.tracker.mode, 'default');
  assert.deepEqual(ended.actions, [{ type: 'exit-to-default', reason: '游戏结束', fromMode: 'game' }]);

  const disabled = stepModeTracker(started.tracker, { ...base, gameEnabled: false, gameOn: true });
  assert.equal(disabled.tracker.mode, 'default');
  assert.deepEqual(disabled.actions, [{ type: 'exit-to-default', reason: '游戏模式已关闭', fromMode: 'game' }]);
});

test('游戏模式状态机：办公模式中打开游戏，游戏结束回办公；手动退出后本局不再自动进入', () => {
  const base = { gameEnabled: true, officeEnabled: true, gameReason: '窗口化 · java.exe', gameHwnd: 'G' };
  const office = { ...initialModeTracker(), mode: 'office' as const };
  const started = stepModeTracker(office, { ...base, gameOn: true });
  assert.equal(started.tracker.mode, 'game');
  assert.equal(started.tracker.preGameMode, 'office');
  assert.deepEqual(started.actions, [{ type: 'enter-game', reason: '窗口化 · java.exe', fromMode: 'office' }]);

  const ended = stepModeTracker(started.tracker, { ...base, gameOn: false, gameReason: '' });
  assert.equal(ended.tracker.mode, 'office');
  assert.deepEqual(ended.actions, [{ type: 'switch-to-office', reason: '游戏结束' }]);

  const manual = manualExitGameTracker(started.tracker, 'G');
  assert.equal(manual.mode, 'default');
  assert.equal(manual.preGameMode, 'default');
  assert.equal(manual.dismissedGameHwnd, 'G');
  // 同一扇游戏窗口还在运行：不自动重进。
  const suppressed = stepModeTracker(manual, { ...base, gameOn: true });
  assert.equal(suppressed.tracker.mode, 'default');
  assert.deepEqual(suppressed.actions, []);
  // 游戏关闭后再启动一局：重新自动进入。
  const closed = stepModeTracker(suppressed.tracker, { ...base, gameOn: false, gameReason: '' });
  assert.equal(closed.tracker.dismissedGameHwnd, null);
  const again = stepModeTracker(closed.tracker, { ...base, gameOn: true });
  assert.equal(again.tracker.mode, 'game');
  assert.deepEqual(again.actions, [{ type: 'enter-game', reason: '窗口化 · java.exe', fromMode: 'default' }]);
});

test('游戏模式状态机：办公中手动退出游戏模式，关闭游戏后仍回默认而不是恢复办公', () => {
  const base = { gameEnabled: true, officeEnabled: true, gameReason: '窗口化 · java.exe', gameHwnd: 'G' };
  const started = stepModeTracker({ ...initialModeTracker(), mode: 'office' }, { ...base, gameOn: true });
  const manual = manualExitGameTracker(started.tracker, 'G');
  assert.equal(manual.mode, 'default');
  const ended = stepModeTracker(manual, { ...base, gameOn: false, gameReason: '' });
  assert.equal(ended.tracker.mode, 'default');
  assert.deepEqual(ended.actions, []);
});