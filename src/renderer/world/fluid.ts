import type { WorldObject, WorldSnapshot } from '../../shared/mc-catalog';

type Ctx = CanvasRenderingContext2D;
type Fluid = NonNullable<WorldObject['fluid']>;
type FluidCell = {
  left: number;
  right: number;
  level: number;
  height: number;
  bottom: number;
  source: boolean;
};

const WATER_TINT = '#3f76e4';
const WATER_STILL = 'block/water_still';
const WATER_FLOW = 'block/water_flow';
const LAVA_STILL = 'block/lava_still';
const LAVA_FLOW = 'block/lava_flow';
const frameCache = new Map<string, HTMLCanvasElement>();

function frameOf(
  key: string,
  image: HTMLImageElement,
  frameWidth: number,
  frameHeight: number,
  frameMs: number,
  now: number,
  tint?: string,
): HTMLCanvasElement | undefined {
  const count = Math.max(1, Math.floor(image.height / frameHeight));
  const index = Math.floor(now / frameMs) % count;
  const cacheKey = `${key}:${index}:${tint ?? 'none'}`;
  const cached = frameCache.get(cacheKey);
  if (cached) return cached;
  const canvas = document.createElement('canvas');
  canvas.width = frameWidth;
  canvas.height = frameHeight;
  const frameCtx = canvas.getContext('2d');
  if (!frameCtx) return undefined;
  frameCtx.imageSmoothingEnabled = false;
  frameCtx.drawImage(image, 0, index * frameHeight, frameWidth, frameHeight, 0, 0, frameWidth, frameHeight);
  if (tint) {
    frameCtx.globalCompositeOperation = 'multiply';
    frameCtx.fillStyle = tint;
    frameCtx.fillRect(0, 0, frameWidth, frameHeight);
    frameCtx.globalCompositeOperation = 'source-over';
  }
  frameCache.set(cacheKey, canvas);
  return canvas;
}

function tiled(
  ctx: Ctx,
  texture: HTMLCanvasElement,
  left: number,
  right: number,
  top: number,
  bottom: number,
  tileWidth: number,
  tileHeight: number,
  offsetX: number,
  offsetY: number,
): void {
  ctx.imageSmoothingEnabled = false;
  const ox = ((offsetX % tileWidth) + tileWidth) % tileWidth;
  const oy = ((offsetY % tileHeight) + tileHeight) % tileHeight;
  for (let y = top - tileHeight - oy; y < bottom + tileHeight; y += tileHeight) {
    for (let x = left - tileWidth - ox; x < right + tileWidth; x += tileWidth) {
      ctx.drawImage(texture, x, y, tileWidth, tileHeight);
    }
  }
}

function levelHeight(fluid: Fluid, level: number, cell: number): number {
  const clamped = fluid === 'water' ? Math.max(0, Math.min(7, level)) : Math.max(0, Math.min(3, level));
  // 原版 FluidState 的 amount：水源 8，流动水每格 -1；岩浆每格 -2。
  const amount = fluid === 'water' ? 8 - clamped : 8 - clamped * 2;
  return Math.max(2, (amount / 9) * cell);
}

function outlineColor(fluid: Fluid): string {
  return fluid === 'water' ? 'rgba(19, 71, 139, 0.42)' : 'rgba(255, 147, 54, 0.6)';
}

/**
 * 按原版 LiquidBlockRenderer 的规则画流体：
 * 水源高 8/9 格，流动水每远一格降 1/9；岩浆每远一格降 2/9。
 * 顶面用 still 纹理，侧面用 flow 纹理；表面高度取相邻两格的平均值，形成连续的坡度。
 */
export function drawFluidGroup(
  ctx: Ctx,
  group: WorldObject[],
  snapshot: WorldSnapshot | null,
  images: Map<string, HTMLImageElement>,
  now: number,
  hover: boolean,
): void {
  const first = group[0];
  if (!first) return;
  const fluid: Fluid = first.fluid === 'lava' ? 'lava' : 'water';
  const isWater = fluid === 'water';
  const stillImage = images.get(isWater ? WATER_STILL : LAVA_STILL);
  const flowImage = images.get(isWater ? WATER_FLOW : LAVA_FLOW);
  if (!stillImage || !flowImage) return;

  const cell = snapshot?.cell ?? 64;
  const originX = snapshot?.originX ?? 0;
  const originY = snapshot?.originY ?? 0;
  const cells: FluidCell[] = group
    .map((object) => {
      const level = Math.max(0, object.distance ?? object.level ?? 0);
      const bottom = object.y - originY + cell;
      return {
        left: object.x - originX,
        right: object.x - originX + cell,
        level,
        height: levelHeight(fluid, level, cell),
        bottom,
        source: Boolean(object.source),
      };
    })
    .sort((a, b) => a.left - b.left);
  if (cells.length === 0) return;

  const firstCell = cells[0]!;
  const lastCell = cells[cells.length - 1]!;
  const left = firstCell.left;
  const right = lastCell.right;
  const bottom = Math.max(...cells.map((item) => item.bottom));
  const minHeight = Math.min(...cells.map((item) => item.height));
  const topBand = Math.max(3, Math.min(cell * 0.14, minHeight * 0.7));

  const heightWeight = (value: number): number => value >= 0.8 ? 10 : 1;
  const blendHeight = (a: number, b: number): number => (
    (a * heightWeight(a) + b * heightWeight(b)) / (heightWeight(a) + heightWeight(b))
  );
  const heightAt = (x: number): number => {
    let index = 0;
    while (index + 1 < cells.length && x > cells[index]!.right) index += 1;
    const current = cells[index]!;
    const previous = cells[index - 1];
    const next = cells[index + 1];
    const leftHeight = previous && Math.abs(previous.right - current.left) <= 1
      ? blendHeight(previous.height, current.height)
      : current.height;
    const rightHeight = next && Math.abs(next.left - current.right) <= 1
      ? blendHeight(current.height, next.height)
      : current.height;
    const t = Math.max(0, Math.min(1, (x - current.left) / Math.max(1, current.right - current.left)));
    return leftHeight + (rightHeight - leftHeight) * t;
  };
  const surfaceAt = (x: number): number => bottom - heightAt(x);

  const points: Array<{ x: number; surface: number }> = [];
  const step = Math.max(4, cell / 8);
  for (let x = left; x < right; x += step) points.push({ x, surface: surfaceAt(x) });
  points.push({ x: right, surface: surfaceAt(right) });
  const firstPoint = points[0]!;
  const lastPoint = points[points.length - 1]!;

  // 顶面：一小段可见的 still 水面，代表从略高视角看到的水面厚度。
  const topPath = new Path2D();
  topPath.moveTo(left, firstPoint.surface);
  for (const point of points) topPath.lineTo(point.x, point.surface);
  topPath.lineTo(right, lastPoint.surface + topBand);
  for (let index = points.length - 1; index >= 0; index -= 1) {
    const point = points[index]!;
    topPath.lineTo(point.x, point.surface + topBand);
  }
  topPath.closePath();

  // 侧面：从水面前沿一直到桌面，height 由原版 level 决定。
  const bodyPath = new Path2D();
  bodyPath.moveTo(left, firstPoint.surface + topBand);
  for (const point of points) bodyPath.lineTo(point.x, point.surface + topBand);
  bodyPath.lineTo(right, bottom);
  bodyPath.lineTo(left, bottom);
  bodyPath.closePath();

  // 外轮廓用于描边，避免顶面和侧面之间多出一条内部线。
  const silhouette = new Path2D();
  silhouette.moveTo(left, firstPoint.surface);
  for (const point of points) silhouette.lineTo(point.x, point.surface);
  silhouette.lineTo(right, bottom);
  silhouette.lineTo(left, bottom);
  silhouette.lineTo(left, firstPoint.surface + topBand);
  silhouette.closePath();

  const stillFrame = frameOf(
    isWater ? WATER_STILL : LAVA_STILL,
    stillImage,
    Math.min(16, stillImage.width),
    Math.min(16, stillImage.width),
    isWater ? 100 : 100,
    now,
    isWater ? WATER_TINT : undefined,
  );
  const flowFrame = frameOf(
    isWater ? WATER_FLOW : LAVA_FLOW,
    flowImage,
    Math.min(32, flowImage.width),
    Math.min(32, flowImage.width),
    isWater ? 50 : 150,
    now,
    isWater ? WATER_TINT : undefined,
  );

  ctx.save();
  if (!isWater) {
    ctx.shadowColor = 'rgba(255, 124, 38, 0.42)';
    ctx.shadowBlur = cell * 0.22;
  }

  // 侧面底色：原版水是半透明的深蓝，岩浆是不透明橙红。
  const bodyGradient = ctx.createLinearGradient(0, bottom - Math.max(...cells.map((item) => item.height)), 0, bottom);
  if (isWater) {
    bodyGradient.addColorStop(0, 'rgba(64, 130, 216, 0.8)');
    bodyGradient.addColorStop(0.45, 'rgba(36, 94, 174, 0.88)');
    bodyGradient.addColorStop(1, 'rgba(13, 48, 103, 0.95)');
  } else {
    bodyGradient.addColorStop(0, 'rgba(255, 146, 52, 1)');
    bodyGradient.addColorStop(0.5, 'rgba(214, 82, 19, 1)');
    bodyGradient.addColorStop(1, 'rgba(126, 34, 6, 1)');
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = bodyGradient;
  ctx.fill(bodyPath);

  if (flowFrame) {
    ctx.save();
    ctx.clip(bodyPath);
    const flowOffset = isWater ? (now * 0.04) % (cell * 2) : (now * 0.016) % (cell * 2);
    // 侧面流动纹理：连续平铺，不在每格之间切口；原版 flow 纹理本身就是无缝的。
    ctx.globalAlpha = isWater ? 0.9 : 0.96;
    tiled(ctx, flowFrame, left, right, bottom - Math.max(...cells.map((item) => item.height)) - cell, bottom, cell, cell, 0, flowOffset);
    ctx.restore();
  }

  // 顶面：still 水纹。每格仍按原版 16px 纹理重复一次，但统一裁进整条水面。
  if (stillFrame) {
    ctx.save();
    ctx.globalAlpha = isWater ? 0.94 : 0.96;
    ctx.clip(topPath);
    // 原版水面没有高光渐变，底色只是水色，纹理本身负责明暗。
    ctx.fillStyle = isWater ? 'rgba(45, 112, 194, 0.9)' : 'rgba(196, 66, 16, 0.92)';
    ctx.fillRect(left, bottom - Math.max(...cells.map((item) => item.height)) - topBand, right - left, Math.max(...cells.map((item) => item.height)) + topBand * 2);
    for (const item of cells) {
      ctx.drawImage(stillFrame, item.left, surfaceAt(item.left), cell, topBand);
    }
    ctx.restore();
  }

  // 只保留一圈暗蓝/暗橙轮廓，避免桌面白底上边界糊掉；不画原版没有的亮边。
  ctx.globalAlpha = 1;
  ctx.strokeStyle = outlineColor(fluid);
  ctx.lineWidth = 1;
  ctx.stroke(silhouette);

  if (hover) {
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255,255,255,0.96)';
    ctx.stroke(silhouette);
  }
  ctx.restore();
}
