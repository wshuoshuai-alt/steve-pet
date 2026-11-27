// 静态层离屏缓存：把"不会被宠物遮挡"的桌面物件（方块/床/掉落物）画到一张透明画布上，
// 帧内只 blit 一次，避免每帧把几十上百个 drawImage 重跑一遍。
//
// 合成顺序必须和原来的 y 排序一致，否则宠物会被画到本应遮住它的方块前面：
//   1) 流体（原逻辑本来就先于所有非流体对象绘制）
//   2) 静态层：y < 所有宠物 y 的物件（一定先于宠物绘制）
//   3) 动态层：宠物 + y ≥ 宠物 y 的方块 + 点燃的 TNT（仍按 y 排序）
// 只要静态层的 y 全部小于动态层，先画静态再画动态就等价于原来的全量排序。

export class StaticLayer {
  readonly canvas: HTMLCanvasElement;
  private context: CanvasRenderingContext2D | null = null;
  private key = '';
  private width = 0;
  private height = 0;
  private ratio = 0;

  constructor() {
    this.canvas = document.createElement('canvas');
  }

  resize(width: number, height: number, ratio: number): void {
    if (this.width === width && this.height === height && this.ratio === ratio) return;
    this.width = width;
    this.height = height;
    this.ratio = ratio;
    this.canvas.width = Math.max(1, Math.round(width * ratio));
    this.canvas.height = Math.max(1, Math.round(height * ratio));
    this.context = this.canvas.getContext('2d');
    this.key = '';
  }

  /**
   * key 没变就复用上一张；变了才清空重画。返回 null 表示尺寸还没准备好。
   * paint 收到的是已按 dpr 缩放的 2D 上下文，内部坐标直接用 CSS 像素。
   */
  render(key: string, paint: (context: CanvasRenderingContext2D) => void): HTMLCanvasElement | null {
    if (!this.context || this.width <= 0 || this.height <= 0) return null;
    if (this.key !== '' && this.key === key) return this.canvas;
    const context = this.context;
    context.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    context.clearRect(0, 0, this.width, this.height);
    paint(context);
    this.key = key;
    return this.canvas;
  }

  invalidate(): void {
    this.key = '';
  }
}
