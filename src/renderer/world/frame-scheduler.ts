// 世界层渲染节拍器：把原来"每帧都画"的 rAF 循环换成"按内容节拍 + 脏标记"驱动。
//
// 设计依据：world 层真正变化的内容只有几类——流体按固定帧间隔换帧、宠物按 300/320ms
// 迈步、粒子只在事件时出现、悬停/菜单/遮罩是事件型。原版方块游戏本身就是 20 tps，
// 所以常态 50ms 一帧在视觉上等价，没必要按显示器 60Hz 把整屏重画三遍。
//
// 四档节拍：
//   smooth  16ms —— 拖拽、粒子、点燃的 TNT 这类需要顺滑反馈的时刻
//   active  50ms —— 流体/悬停面板等需要及时反馈的时刻
//   ambient 100ms —— 只有宠物待机呼吸等低频动画（姿态 24 相位/3.6s，约 150ms 换一帧）
//   idle    —— 画面上没有任何动态内容：不保留定时器/rAF，完全等脏标记唤醒
//
// 只有在 smooth 或即将到点时用 rAF；ambient 用 setTimeout，避免空闲时 60Hz 空转。

export type FrameCadence = 'smooth' | 'active' | 'ambient' | 'idle';

const DEFAULT_INTERVALS: Record<FrameCadence, number> = {
  smooth: 16,
  active: 50,
  ambient: 100,
  idle: 250,
};

export class FrameScheduler {
  private raf = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private lastDrawAt = 0;
  private dirty = true;
  private stopped = true;

  constructor(
    private readonly draw: (now: number, deltaMs: number) => void,
    private readonly cadence: () => FrameCadence,
    private readonly intervals: Record<FrameCadence, number> = DEFAULT_INTERVALS,
  ) {}

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.dirty = true;
    this.lastDrawAt = performance.now();
    this.wake();
  }

  stop(): void {
    this.stopped = true;
    this.cancelScheduled();
  }

  /** 任何"画面必须重画"的事件都调这里：新快照、悬停变化、遮罩变化、菜单开关、粒子生成。 */
  markDirty(): void {
    this.dirty = true;
    if (!this.stopped) this.wake();
  }

  get running(): boolean {
    return !this.stopped;
  }

  private cancelScheduled(): void {
    if (this.raf) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    }
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
  }

  private wake(): void {
    if (this.raf) return;
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    this.raf = requestAnimationFrame(this.onRaf);
  }

  private onRaf = (now: number): void => {
    this.raf = 0;
    if (this.stopped) return;
    this.step(now);
  };

  private onTimer = (): void => {
    this.timer = undefined;
    if (this.stopped) return;
    this.step(performance.now());
  };

  private step(now: number): void {
    const cadence = this.cadence();
    const interval = this.intervals[cadence];
    if (this.dirty || now - this.lastDrawAt >= interval) {
      const delta = Math.min(50, Math.max(0, now - this.lastDrawAt));
      this.lastDrawAt = now;
      this.dirty = false;
      this.draw(now, delta);
    }
    this.scheduleNext();
  }

  private scheduleNext(): void {
    if (this.stopped) return;
    const cadence = this.cadence();
    const interval = this.intervals[cadence];
    if (this.dirty) {
      this.wake();
      return;
    }
    // 没有任何动态内容：不再排定时器，后续完全由 markDirty 唤醒。
    if (cadence === 'idle') return;
    const elapsed = performance.now() - this.lastDrawAt;
    const remaining = Math.max(0, interval - elapsed);
    if (cadence === 'smooth' || remaining < 32) {
      this.raf = requestAnimationFrame(this.onRaf);
      return;
    }
    this.timer = setTimeout(this.onTimer, remaining);
  }
}