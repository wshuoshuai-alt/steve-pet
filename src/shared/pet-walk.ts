// 宠物步态补间：主进程只按格推进，像素位置由这里按"这一步走了多少"算出来。
// 支持横/纵两轴：斜着走（col 与 row 同时变）按 √2 倍时长，速度看起来一致。
// 独立成纯函数，渲染层与单测共用同一套口径，避免"测试通过、实机还跳格"。
import { PET_DIAG_FACTOR, PET_STEP_MS } from './pet-stats';

export type WalkSpecies = keyof typeof PET_STEP_MS;

/** 一步的进度 0→1（带 easeInOutQuad）：起步和落地都轻，中段快，像真的迈了一步。 */
export function walkProgress(
  startedAt: number | undefined,
  species: WalkSpecies,
  now: number,
  diagonal = false,
): number {
  if (startedAt === undefined) return 1;
  const base = PET_STEP_MS[species] || 300;
  const stepMs = diagonal ? base * PET_DIAG_FACTOR : base;
  const raw = Math.max(0, Math.min(1, (now - startedAt) / stepMs));
  return raw < 0.5 ? 2 * raw * raw : 1 - (-2 * raw + 2) ** 2 / 2;
}

/** 相对"当前格"还要往回拖多少像素：越接近进度 1，越回到格子中心（0）。横向、纵向共用。 */
export function walkLagPx(from: number, to: number, cell: number, progress: number): number {
  return (to - from) * cell * (1 - progress);
}
