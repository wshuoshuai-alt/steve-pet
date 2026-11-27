import type { WorldObject, WorldSnapshot } from '../../shared/mc-catalog';

type Ctx = CanvasRenderingContext2D;
type ImageMap = Map<string, HTMLImageElement>;

function drawFlippedStrip(
  ctx: Ctx,
  atlas: HTMLImageElement,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
): void {
  ctx.save();
  ctx.translate(dx, dy + dh);
  ctx.scale(1, -1);
  ctx.drawImage(atlas, sx, sy, sw, sh, 0, 0, dw, dh);
  ctx.restore();
}

/**
 * 原版 BedRenderer 的实体模型：每半张床是 16×16×6 的床垫，
 * 旋转 90° 后总高 9/16 格（床腿 3/16 + 床垫 6/16），床长 2 格。
 * 从侧面看，床头半张的立面是白枕/白色床垫 + 顶部木沿，床尾半张是红被 + 顶部木沿；
 * 这两块立面分别来自原版 red.png 的 (6,0,16,6) 与 (28,22,16,6)。
 */
export function drawBed(
  ctx: Ctx,
  object: WorldObject,
  snapshot: WorldSnapshot | null,
  images: ImageMap,
  hover: boolean,
): void {
  const atlas = images.get('entity/bed/red.png');
  if (!atlas) return;
  const cell = snapshot?.cell ?? 64;
  const bedLeft = object.x;
  const bedRight = object.x + cell * 2;
  const bedWidth = bedRight - bedLeft;
  const groundY = object.y + cell;

  const legSize = Math.max(6, Math.round((cell * 3) / 16));
  const legHeight = Math.max(6, Math.round((cell * 3) / 16));
  const mattressHeight = Math.max(14, Math.round((cell * 6) / 16));
  const mattressBottom = groundY - legHeight;
  const mattressTop = mattressBottom - mattressHeight;
  const legTop = mattressBottom - 1;
  const splitX = bedLeft + bedWidth / 2;
  const halfWidth = bedWidth / 2;

  ctx.save();
  ctx.globalAlpha = 0.3;
  ctx.fillStyle = '#000';
  ctx.beginPath();
  ctx.ellipse(bedLeft + bedWidth / 2, groundY + 2, bedWidth / 2.3, Math.max(3, cell * 0.05), 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.imageSmoothingEnabled = false;

  // 原版四角床腿：每条 3×3×3，后排先画并压暗，前排最后画。
  const backOffsetX = Math.round(cell * 0.085);
  for (const x of [bedLeft + legSize + backOffsetX, bedRight - legSize * 2 - backOffsetX]) {
    // 侧视图里后排腿只靠内、压暗表现深度，底端仍落在桌面，避免看起来悬空。
    ctx.drawImage(atlas, 53, 6, 3, 3, x, legTop, legSize, legHeight + 1);
    ctx.fillStyle = 'rgba(28, 14, 4, 0.42)';
    ctx.fillRect(x, legTop, legSize, legHeight + 1);
  }
  ctx.globalAlpha = 1;
  for (const x of [bedLeft + Math.round(cell * 0.04), bedRight - legSize - Math.round(cell * 0.04)]) {
    ctx.drawImage(atlas, 53, 6, 3, 3, x, legTop, legSize, legHeight + 1);
    ctx.fillStyle = 'rgba(44, 24, 8, 0.26)';
    ctx.fillRect(x, legTop, 1, legHeight + 1);
    ctx.fillRect(x + legSize - 1, legTop, 1, legHeight + 1);
  }

  // 床头立面：red.png 的 (6,0,16,6)，顶部是白枕/白床垫，底部是木沿。
  drawFlippedStrip(ctx, atlas, 6, 0, 16, 6, bedLeft, mattressTop, halfWidth, mattressHeight);
  // 床尾立面：red.png 的 (22,22,16,6)，顶部是红被，底部是木沿。
  drawFlippedStrip(ctx, atlas, 22, 22, 16, 6, splitX, mattressTop, halfWidth, mattressHeight);

  // 两半之间的接缝只画一条暗线，避免看起来像一整块红布。
  ctx.fillStyle = 'rgba(36, 10, 6, 0.55)';
  ctx.fillRect(Math.round(splitX) - 1, mattressTop, 1, mattressHeight);

  // 原版方块没有黑色描边，只留一圈很淡的暗边把床从桌面上分出来。
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.22)';
  ctx.lineWidth = 1;
  ctx.strokeRect(bedLeft + 0.5, mattressTop + 0.5, bedWidth - 1, mattressHeight - 1);

  if (hover) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.96)';
    ctx.lineWidth = 2;
    ctx.strokeRect(bedLeft + 1, mattressTop + 1, bedWidth - 2, mattressHeight + legHeight - 2);
  }
  ctx.restore();
}
