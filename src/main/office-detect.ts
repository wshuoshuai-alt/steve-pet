import type { ForeignWindow } from './windows-bridge';

export type OfficeDetectMode = 'whitelist' | 'anyFullscreen';

// 这些进程的可见窗口都认为在玩游戏（不要求全屏或最大化）；只读进程名，不注入、不读内存。
export const OFFICE_GAME_PROCESSES = new Set([
  'javaw.exe', 'java.exe', 'minecraft.windows.exe', 'minecraftlauncher.exe',
  'valorant.exe', 'valorant-win64-shipping.exe', 'league of legends.exe', 'leagueclientux.exe',
  'genshinimpact.exe', 'yuanshen.exe', 'starrail.exe', 'zenlesszonezero.exe',
  'cs2.exe', 'dota2.exe', 'overwatch.exe', 'wow.exe', 'diablo iv.exe',
  'eldenring.exe', 'sekiro.exe', 'dark souls iii.exe', 'bg3.exe', 'baldur\'s gate 3.exe',
  'pathofexile.exe', 'terraria.exe', 'factorio.exe', 'stardew valley.exe', 'hollow_knight.exe',
  'gta5.exe', 'rdr2.exe', 'forzahorizon5.exe', 'fh5.exe', 'apex_legends.exe', 'r5apex.exe',
  'pubg.exe', 'tslgame.exe', 'naraka.exe', 'narakabladepoint.exe', 'hades.exe', 'hades2.exe',
  'civilizationvi.exe', 'civ6.exe', 'total war warhammer 3.exe', 'rome2.exe',
  'destiny2.exe', 'warframe.exe', 'ffxiv_dx11.exe', 'ffxiv.exe', 'wuthering waves.exe',
]);

// 这些全屏多半是在看视频/开会/写代码，不能当成游戏把人吓一跳。
export const OFFICE_EXCEPTION_PROCESSES = new Set([
  'chrome.exe', 'msedge.exe', 'firefox.exe', 'brave.exe', 'opera.exe', 'opera_gx.exe', 'vivaldi.exe',
  'vlc.exe', 'potplayermini.exe', 'potplayermini64.exe', 'mpc-hc.exe', 'mpc-be.exe', 'mpv.exe',
  'zoom.exe', 'teams.exe', 'ms-teams.exe', 'wemeetapp.exe', 'dingtalk.exe', 'feishu.exe', 'lark.exe',
  'code.exe', 'devenv.exe', 'idea64.exe', 'pycharm64.exe', 'webstorm.exe', 'rider64.exe',
  'winword.exe', 'excel.exe', 'powerpnt.exe', 'wps.exe', 'et.exe', 'wpp.exe',
  'acrobat.exe', 'acrord32.exe', 'photoshop.exe', 'illustrator.exe', 'premiere pro.exe', 'afterfx.exe',
  'steam.exe', 'epicgameslauncher.exe', 'battle.net.exe', 'steamwebhelper.exe',
]);

export interface OfficeTrigger {
  on: boolean;
  reason: string;
}

/**
 * 游戏自动办公判定。
 * 只认游戏进程时，只要已知游戏的窗口可见就算（窗口化、最大化、全屏均触发）。
 */
export function detectOfficeTrigger(top: ForeignWindow | null | undefined, mode: OfficeDetectMode): OfficeTrigger {
  if (!top) return { on: false, reason: '' };
  const process = top.process;
  if (mode === 'anyFullscreen') {
    const hit = top.fullscreen && Boolean(process) && !OFFICE_EXCEPTION_PROCESSES.has(process);
    return { on: hit, reason: hit ? `全屏 · ${process}` : '' };
  }
  const hit = OFFICE_GAME_PROCESSES.has(process);
  const form = top.fullscreen ? '全屏' : top.maximized ? '最大化' : '窗口化';
  return { on: hit, reason: hit ? `${form} · ${process}` : '' };
}

/**
 * 选出用于办公模式判定的窗口：优先前台窗口；「只认游戏」时如果前台被桌宠/悬浮球等
 * 短暂抢走，但可见窗口列表里仍有已知游戏窗口，也按游戏处理。
 */
export function pickOfficeTriggerWindow(
  foreground: ForeignWindow | null | undefined,
  windows: readonly ForeignWindow[],
  mode: OfficeDetectMode,
): ForeignWindow | null {
  if (foreground && detectOfficeTrigger(foreground, mode).on) return foreground;
  if (mode !== 'whitelist') return null;
  return windows.find((win) => detectOfficeTrigger(win, mode).on) ?? null;
}

/** 办公模式下遇到全屏窗口或最大化的已知游戏时临时不置顶，避免挡住游戏。 */
export function foregroundBlocksTopmost(top: ForeignWindow | null | undefined): boolean {
  if (!top) return false;
  if (top.fullscreen) return true;
  return top.maximized && OFFICE_GAME_PROCESSES.has(top.process);
}

/**
 * 选出会让史蒂夫临时不置顶的窗口：前台全屏窗口，或窗口列表里仍存在全屏/最大化的
 * 已知游戏（前台被桌宠/启动器抢走时兜底）。窗口化的游戏不压制置顶显示。
 */
export function pickTopmostBlockWindow(
  foreground: ForeignWindow | null | undefined,
  windows: readonly ForeignWindow[],
): ForeignWindow | null {
  if (foreground && foregroundBlocksTopmost(foreground)) return foreground;
  return windows.find((win) => (win.fullscreen || win.maximized) && OFFICE_GAME_PROCESSES.has(win.process)) ?? null;
}