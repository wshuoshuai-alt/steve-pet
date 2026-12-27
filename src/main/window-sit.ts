import type { Rect } from '../shared/drag';
import type { ForeignWindow } from './windows-bridge';

/** 屁股线压在窗口上沿后，允许的残余误差。 */
export const SIT_TOLERANCE = 26;
/** 窗口左边/右边至少留出的余量，避免半个身子悬空。 */
const EDGE_INSET = 10;
/** 窗口下方至少要有这么高，否则他没法"站在"这条沿上。 */
const MIN_WINDOW_HEIGHT = 40;
/** 窗口至少得比身子宽出这个比例，否则坐上去半个身子悬空。 */
const MIN_WIDTH_RATIO = 0.9;
/**
 * 可视屁股（大腿根）在桌宠窗口里的位置，占窗口高度的比例。
 * 按模型投影算：220 的窗口里屁股线约 136px，站着时可视脚底约 189px。
 * 坐上去时让这条线压在别人窗口的上沿，小腿耷拉到窗口里面。
 */
export const SIT_HIP_RATIO = 0.62;
/** 可视脚底的位置比例，拖动时用它和屁股线一起组成"落点带"。 */
export const SIT_FEET_RATIO = 0.86;
/** 允许桌宠窗口探出工作区上边的高度比例：那一段是头顶的空白，不会切到脸。 */
const SIT_HEAD_RATIO = 0.26;

export interface WindowSitGate {
  /** 办公模式只剩一个头，没有腿可以坐到窗口上。 */
  officeMode: boolean;
  bridgeReady: boolean;
  alwaysOnTop: boolean;
  dragging: boolean;
  dropping: boolean;
}

/** 松手时是否允许尝试吸附窗口；几何判定由 pickSitTarget 继续负责。 */
export function canAttemptWindowSit(gate: WindowSitGate): boolean {
  return !gate.officeMode && gate.bridgeReady && gate.alwaysOnTop && !gate.dragging && !gate.dropping;
}

export interface SitCandidate {
  hwnd: string;
  edgeY: number;
  left: number;
  right: number;
}

export interface SitSession {
  hwnd: string;
  edgeY: number;
  /** 坐下时肚脐横向相对窗口左边缘的偏移，窗口横移时按它跟着走。 */
  offsetX: number;
}

/** 可视屁股下沿在桌宠窗口里的像素位置。 */
export function sitHipOffset(size: number): number {
  return Math.round(size * SIT_HIP_RATIO);
}

/** 可视脚底在桌宠窗口里的像素位置。 */
export function sitFeetOffset(size: number): number {
  return Math.round(size * SIT_FEET_RATIO);
}

/**
 * 坐窗口时桌宠窗口的顶边：让屁股压在窗口上沿；
 * 窗口上沿太靠屏幕顶部时只允许往上探出头顶那块空白，剩下的靠压边上沿。
 */
export function sitTopY(edgeY: number, size: number, workArea: Rect): number {
  const top = Math.round(edgeY - sitHipOffset(size));
  return Math.max(top, Math.round(workArea.y - size * SIT_HEAD_RATIO));
}

/**
 * 找出松手时"压在身下"的窗口上沿。
 * 判定带不看桌宠窗口的边，而是看可视的屁股线和脚底线：
 * 窗口上沿落在 [屁股, 脚底] 这一段（左右各放宽 SIT_TOLERANCE）就算要坐，
 * 这样把脚踩在上沿、或者把上沿压在大腿上都认。
 * 最大化/全屏窗口一律排除：它们的上沿在屏幕最顶部，坐上去等于整个人被切在屏幕外。
 */
export function pickSitTarget(
  petBounds: Rect,
  size: number,
  workArea: Rect,
  windows: readonly ForeignWindow[],
): SitCandidate | undefined {
  const feetX = petBounds.x + petBounds.width / 2;
  const hipLine = petBounds.y + sitHipOffset(size);
  const bandTop = hipLine - SIT_TOLERANCE;
  const bandBottom = petBounds.y + sitFeetOffset(size) + SIT_TOLERANCE;
  const maxEdgeY = workArea.y + workArea.height - MIN_WINDOW_HEIGHT;
  let best: { candidate: SitCandidate; distance: number; z: number } | undefined;
  for (const win of windows) {
    if (win.fullscreen || win.maximized) continue;
    if (win.h < MIN_WINDOW_HEIGHT) continue;
    if (win.w < size * MIN_WIDTH_RATIO) continue;
    if (win.y < bandTop || win.y > bandBottom) continue;
    if (win.y > maxEdgeY) continue;
    if (feetX < win.x + EDGE_INSET || feetX > win.x + win.w - EDGE_INSET) continue;
    // 上沿贴屏幕顶时会被夹住；夹完屁股还压不到上沿附近就不算坐上去。
    const topY = sitTopY(win.y, size, workArea);
    if (Math.abs(topY + sitHipOffset(size) - win.y) > SIT_TOLERANCE) continue;
    const distance = Math.abs(win.y - hipLine);
    if (best && (distance > best.distance || (distance === best.distance && win.z >= best.z))) continue;
    best = {
      distance,
      z: win.z,
      candidate: { hwnd: win.hwnd, edgeY: win.y, left: win.x, right: win.x + win.w },
    };
  }
  return best?.candidate;
}

/** 坐着的窗口被整体挪动/缩放时，史蒂夫要跟着它走。 */
export function followBounds(
  session: SitSession,
  win: ForeignWindow,
  size: number,
  workArea: Rect,
): { x: number; y: number } {
  const minX = win.x + EDGE_INSET;
  const maxX = win.x + win.w - size - EDGE_INSET;
  const desired = win.x + session.offsetX;
  const localX = maxX >= minX ? Math.round(Math.min(Math.max(desired, minX), maxX)) : Math.round(win.x + (win.w - size) / 2);
  // 目标窗口被拖到屏幕外时，史蒂夫也不能跟着整只滑出工作区。
  const workMaxX = Math.max(workArea.x, workArea.x + workArea.width - size);
  const x = Math.min(Math.max(localX, workArea.x), workMaxX);
  return { x, y: sitTopY(win.y, size, workArea) };
}

/**
 * 已坐着的窗口什么时候必须让他跳下来：
 * 关掉/最小化（列表里没了）、变最大化或全屏、或者被挪到屏幕顶/屏幕外。
 */
export function shouldDropSit(win: ForeignWindow | undefined, workArea: Rect): boolean {
  if (!win) return true;
  if (win.fullscreen || win.maximized) return true;
  if (win.y < workArea.y) return true;
  if (win.y > workArea.y + workArea.height - MIN_WINDOW_HEIGHT) return true;
  return false;
}

/** 落地位置：脚踩工作区下沿，保证从头顶到脚底整只都在屏幕里。 */
export function fallTargetY(workArea: Rect, size: number): number {
  return Math.round(workArea.y + workArea.height - size);
}

/**
 * 松手没坐上去时，把落在落点带里的窗口逐条记下来（谁被哪一条门槛挡掉的），
 * 排查"明明压在上沿却坐不上去"用。没有窗口落在带里就只留一条汇总。
 */
export function describeSitMiss(
  petBounds: Rect,
  size: number,
  workArea: Rect,
  windows: readonly ForeignWindow[],
): Record<string, unknown> {
  const feetX = petBounds.x + petBounds.width / 2;
  const hipLine = petBounds.y + sitHipOffset(size);
  const bandTop = hipLine - SIT_TOLERANCE;
  const bandBottom = petBounds.y + sitFeetOffset(size) + SIT_TOLERANCE;
  const near = windows
    .filter((win) => win.y >= bandTop && win.y <= bandBottom)
    .slice(0, 6)
    .map((win) => {
      const reason = win.fullscreen || win.maximized ? 'maximized'
        : win.h < MIN_WINDOW_HEIGHT ? 'too-short'
          : win.w < size * MIN_WIDTH_RATIO ? 'too-narrow'
            : feetX < win.x + EDGE_INSET || feetX > win.x + win.w - EDGE_INSET ? 'outside-x'
              : Math.abs(sitTopY(win.y, size, workArea) + sitHipOffset(size) - win.y) > SIT_TOLERANCE ? 'clamped-too-far'
                : 'ok';
      return { hwnd: win.hwnd, y: win.y, w: win.w, x: win.x, reason };
    });
  return { hipLine, bandTop, bandBottom, petY: petBounds.y, petX: petBounds.x, candidates: near };
}
