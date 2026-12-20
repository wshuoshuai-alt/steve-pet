import assert from 'node:assert/strict';
import test from 'node:test';
import { detectOfficeTrigger, foregroundBlocksTopmost, pickOfficeTriggerWindow, pickTopmostBlockWindow } from '../../src/main/office-detect';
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