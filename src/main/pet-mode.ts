/**
 * 桌宠三态模式机：默认 / 办公（手动）/ 游戏（自动）。
 * 纯状态转换，方便单测；副作用由 main.ts 按返回的 actions 执行。
 */
export type PetMode = 'default' | 'office' | 'game';
export type PreGameMode = 'default' | 'office';

export interface ModeTracker {
  mode: PetMode;
  /** 进入游戏模式前是什么模式：游戏自然结束时决定回办公还是回默认。 */
  preGameMode: PreGameMode;
  /** 当前游戏会话对应的窗口句柄。 */
  activeGameHwnd: string;
  /** 用户手动退出游戏模式后，记下本次游戏窗口；同一窗口存续期间不再自动进入。 */
  dismissedGameHwnd: string | null;
  /** 最近一次命中说明，用于状态展示。 */
  gameReason: string;
}

export type ModeTickAction =
  | { type: 'enter-game'; reason: string; fromMode: 'default' | 'office' }
  | { type: 'switch-to-office'; reason: string }
  | { type: 'exit-to-default'; reason: string; fromMode: 'game' | 'office' }
  | { type: 'update-game-reason'; reason: string };

export interface ModeTickInput {
  gameEnabled: boolean;
  officeEnabled: boolean;
  gameOn: boolean;
  gameReason: string;
  gameHwnd: string;
}

export function initialModeTracker(): ModeTracker {
  return {
    mode: 'default',
    preGameMode: 'default',
    activeGameHwnd: '',
    dismissedGameHwnd: null,
    gameReason: '',
  };
}

export function manualExitGameTracker(state: ModeTracker, fallbackHwnd = ''): ModeTracker {
  if (state.mode !== 'game') return state;
  return {
    ...state,
    mode: 'default',
    preGameMode: 'default',
    activeGameHwnd: '',
    dismissedGameHwnd: state.activeGameHwnd || fallbackHwnd || '__unknown-game__',
    gameReason: '',
  };
}

export function stepModeTracker(state: ModeTracker, input: ModeTickInput): { tracker: ModeTracker; actions: ModeTickAction[] } {
  let next: ModeTracker = { ...state };
  const actions: ModeTickAction[] = [];

  // 游戏已经关闭、游戏模式被关掉，或换成了另一扇游戏窗口：手动退出的抑制失效。
  if (next.dismissedGameHwnd !== null
    && (!input.gameEnabled || !input.gameOn || input.gameHwnd !== next.dismissedGameHwnd)) {
    next.dismissedGameHwnd = null;
  }

  if (next.mode === 'game') {
    if (!input.gameEnabled || !input.gameOn) {
      const backToOffice = input.gameEnabled && input.officeEnabled && next.preGameMode === 'office';
      if (backToOffice) {
        actions.push({ type: 'switch-to-office', reason: '游戏结束' });
        next = { ...next, mode: 'office', preGameMode: 'default', activeGameHwnd: '', dismissedGameHwnd: null, gameReason: '' };
      } else {
        actions.push({
          type: 'exit-to-default',
          reason: input.gameEnabled ? '游戏结束' : '游戏模式已关闭',
          fromMode: 'game',
        });
        next = { ...next, mode: 'default', preGameMode: 'default', activeGameHwnd: '', dismissedGameHwnd: null, gameReason: '' };
      }
      return { tracker: next, actions };
    }
    if (input.gameHwnd && input.gameHwnd !== next.activeGameHwnd) next.activeGameHwnd = input.gameHwnd;
    if (input.gameReason && input.gameReason !== next.gameReason) {
      next.gameReason = input.gameReason;
      actions.push({ type: 'update-game-reason', reason: input.gameReason });
    }
    return { tracker: next, actions };
  }

  if (input.gameEnabled && input.gameOn) {
    if (next.dismissedGameHwnd !== null && input.gameHwnd === next.dismissedGameHwnd) {
      return { tracker: next, actions };
    }
    const fromMode = next.mode === 'office' ? 'office' : 'default';
    next = {
      ...next,
      mode: 'game',
      preGameMode: fromMode,
      activeGameHwnd: input.gameHwnd,
      dismissedGameHwnd: null,
      gameReason: input.gameReason,
    };
    actions.push({ type: 'enter-game', reason: input.gameReason, fromMode });
    return { tracker: next, actions };
  }

  // 非游戏状态：关掉办公模式开关时，立即退回默认模式。
  if (next.mode === 'office' && !input.officeEnabled) {
    actions.push({ type: 'exit-to-default', reason: '办公模式已关闭', fromMode: 'office' });
    next = { ...next, mode: 'default', preGameMode: 'default', activeGameHwnd: '', dismissedGameHwnd: null, gameReason: '' };
  }
  return { tracker: next, actions };
}