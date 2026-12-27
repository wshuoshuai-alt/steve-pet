// 2D 侧面世界的非整格方块：楼梯、台阶、栅栏、门、耕地/作物、营火。
import { BLOCK_BY_ID, type WorldObject, type WorldSnapshot } from '../../shared/mc-catalog';
import { cropTexture } from '../../shared/farming';

export type Texture = HTMLImageElement | HTMLCanvasElement;
export type ImageLookup = (key: string) => Texture | undefined;

function rect(object: WorldObject, snapshot: WorldSnapshot, cellsHigh = 1): { x: number; y: number; w: number; h: number } {
  const cell = snapshot.cell;
  return {
    x: object.x - snapshot.originX,
    y: object.y - snapshot.originY - (cellsHigh - 1) * cell,
    w: cell,
    h: cell * cellsHigh,
  };
}

function drawCrop(
  ctx: CanvasRenderingContext2D,
  object: WorldObject,
  snapshot: WorldSnapshot,
  image: CanvasImageSource | undefined,
  hover: boolean,
): void {
  if (!image) return;
  const cell = snapshot.cell;
  const x = object.x - snapshot.originX;
  const y = object.y - snapshot.originY;
  const size = cell - 2;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  // 作物长在耕地“顶面”，不是贴在耕地正面。
  // 贴图底边压在耕地顶边的第一行像素上，整株向上伸进上一格，不能落进耕地前脸。
  const bottom = y + 1;
  ctx.globalAlpha = 1;
  ctx.drawImage(image, x + 1, bottom - size, size, size);
  if (hover) {
    ctx.strokeStyle = 'rgba(255,255,255,0.96)';
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 1, bottom - size + 1, cell - 2, size - 1);
  }
  ctx.restore();
}

function drawFarmland(
  ctx: CanvasRenderingContext2D,
  object: WorldObject,
  snapshot: WorldSnapshot,
  images: ImageLookup,
  hover: boolean,
): void {
  const cell = snapshot.cell;
  const local = rect(object, snapshot);
  const base = images(object.wet ? 'block/farmland_moist' : 'block/farmland') ?? images('block/dirt');
  if (base) {
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(base, local.x, local.y, cell, cell);
    ctx.restore();
  }
  if (object.crop) {
    const key = cropTexture(object.crop.kind, object.crop.stage);
    drawCrop(ctx, object, snapshot, images(key), hover);
  } else if (hover) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 2;
    ctx.strokeRect(local.x + 1, local.y + 1, cell - 2, cell - 2);
    ctx.restore();
  }
}

function drawSlab(
  ctx: CanvasRenderingContext2D,
  object: WorldObject,
  snapshot: WorldSnapshot,
  image: CanvasImageSource | undefined,
  hover: boolean,
): void {
  if (!image) return;
  const cell = snapshot.cell;
  const local = rect(object, snapshot);
  const height = cell / 2;
  const srcW = imageWidth(image);
  const srcH = imageHeight(image);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  // 原版 slab 模型 south 面 UV 是 [0,8,16,16]：只取贴图下半张的 16×8 区域，
  // 保持 1:1 像素比例，而不是把整张 16×16 贴图压扁到半格高。
  ctx.drawImage(image, 0, srcH / 2, srcW, srcH / 2, local.x, local.y + cell - height, cell, height);
  if (hover) {
    ctx.strokeStyle = 'rgba(255,255,255,0.96)';
    ctx.lineWidth = 2;
    ctx.strokeRect(local.x + 1, local.y + cell - height + 1, cell - 2, height - 2);
  }
  ctx.restore();
}

function drawStairs(
  ctx: CanvasRenderingContext2D,
  object: WorldObject,
  snapshot: WorldSnapshot,
  image: CanvasImageSource | undefined,
  hover: boolean,
): void {
  if (!image) return;
  const cell = snapshot.cell;
  const local = rect(object, snapshot);
  const half = cell / 2;
  const srcW = imageWidth(image);
  const srcH = imageHeight(image);
  const ascendLeft = object.facing !== -1;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  // 原版 stairs 模型从侧面看是 L 形两级结构：
  //   下层 16×8 通宽底板：south 面 UV [0,8,16,16]（贴图下半张）
  //   上层 8×8 半宽台阶：靠前一侧 south 面 UV [0/8,0,8/16,8]（贴图上半张对应象限）
  // 直接画三级缩进台阶是自造形状，和原版模型不一致。
  ctx.drawImage(image, 0, srcH / 2, srcW, srcH / 2, local.x, local.y + half, cell, half);
  const stepX = ascendLeft ? local.x : local.x + half;
  const srcX = ascendLeft ? 0 : srcW / 2;
  ctx.drawImage(image, srcX, 0, srcW / 2, srcH / 2, stepX, local.y, half, half);
  // 台阶顶面与立面交界只保留极轻的原版式受光/背光边，不遮住木纹。
  ctx.fillStyle = 'rgba(255, 244, 214, 0.10)';
  ctx.fillRect(stepX, local.y, half, Math.max(1, Math.round(cell * 0.03)));
  ctx.fillStyle = 'rgba(16, 10, 4, 0.20)';
  ctx.fillRect(stepX, local.y + half - Math.max(1, Math.round(cell * 0.035)), half, Math.max(1, Math.round(cell * 0.035)));
  if (hover) {
    ctx.strokeStyle = 'rgba(255,255,255,0.96)';
    ctx.lineWidth = 2;
    ctx.strokeRect(local.x + 1, local.y + 1, cell - 2, cell - 2);
  }
  ctx.restore();
}

function fenceConnectsTo(snapshot: WorldSnapshot, object: WorldObject, col: number, cell: number): boolean {
  const target = snapshot.objects.find((candidate) => candidate.kind === 'block'
    && candidate.block
    && candidate.x - snapshot.originX === col * cell
    && candidate.y - snapshot.originY === object.y - snapshot.originY);
  if (!target?.block) return false;
  const def = BLOCK_BY_ID[target.block];
  if (!def) return false;
  // 原版规则：栅栏会连接任意材质的栅栏，也会连接完整不透明方块；不连接台阶、楼梯、门。
  if (def.shape === 'fence') return true;
  return !def.shape && !def.transparent && !def.portal && !def.farmland;
}

function drawFence(
  ctx: CanvasRenderingContext2D,
  object: WorldObject,
  snapshot: WorldSnapshot,
  image: CanvasImageSource | undefined,
  hover: boolean,
): void {
  if (!image) return;
  const cell = snapshot.cell;
  const local = rect(object, snapshot);
  const srcW = imageWidth(image);
  const srcH = imageHeight(image);
  // 原版 fence_post：中心立柱尺寸 4×16×4，贴图取中间 4 列 [6..10]。
  const postW = Math.round(cell * (4 / 16));
  const postX = local.x + Math.round((cell - postW) / 2);
  const col = Math.round((object.x - snapshot.originX) / cell);
  const leftConnected = fenceConnectsTo(snapshot, object, col - 1, cell);
  const rightConnected = fenceConnectsTo(snapshot, object, col + 1, cell);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  // 原版 fence_side：两条 3 像素高横栏，位于 y=12..15（上栏）与 y=6..9（下栏），
  // 贴图分别取横向行 [1..4] 和 [7..10]，不把整张贴图压进栏杆。
  const railH = Math.max(2, Math.round(cell * (3 / 16)));
  const railRows: Array<[number, number]> = [
    [Math.round(local.y + cell * (1 / 16)), 1],
    [Math.round(local.y + cell * (7 / 16)), 7],
  ];
  for (const [y, srcY] of railRows) {
    if (leftConnected) {
      const width = postX + postW - local.x;
      ctx.drawImage(image, 0, srcY, srcW, 3, local.x, y, width, railH);
    }
    if (rightConnected) {
      const width = local.x + cell - postX;
      ctx.drawImage(image, 0, srcY, srcW, 3, postX, y, width, railH);
    }
  }
  // 立柱最后画，盖住横栏与立柱重叠的部分，形成原版的前后层次。
  ctx.drawImage(image, srcW * (6 / 16), 0, srcW * (4 / 16), srcH, postX, local.y, postW, cell);
  if (hover) {
    ctx.strokeStyle = 'rgba(255,255,255,0.96)';
    ctx.lineWidth = 2;
    ctx.strokeRect(local.x + 2, local.y + 1, cell - 4, cell - 2);
  }
  ctx.restore();
}

function drawAnvil(
  ctx: CanvasRenderingContext2D,
  object: WorldObject,
  snapshot: WorldSnapshot,
  images: ImageLookup,
  hover: boolean,
): void {
  const cell = snapshot.cell;
  const local = rect(object, snapshot);
  const body = images('block/anvil');
  const face = images('block/anvil_top') ?? body;
  const x = local.x;
  const y = local.y;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  // 原版铁砧不是整格方块：底座宽、腰部窄、顶部带砧角和砧面。
  // 直接铺 anvil.png 只会得到一块灰色，所以这里用原版纹理裁出分层轮廓。
  const silhouette: Array<[number, number]> = [
    [0.05, 0.96], [0.95, 0.96], [0.95, 0.70], [0.62, 0.65],
    [0.60, 0.40], [0.92, 0.40], [0.92, 0.28], [1.00, 0.29],
    [0.92, 0.21], [0.10, 0.21], [0.10, 0.33], [0.40, 0.40],
    [0.38, 0.65], [0.05, 0.70],
  ];
  const path = new Path2D();
  silhouette.forEach(([px, py], index) => {
    const dx = x + px * cell;
    const dy = y + py * cell;
    if (index === 0) path.moveTo(dx, dy); else path.lineTo(dx, dy);
  });
  path.closePath();
  ctx.save();
  ctx.clip(path);
  ctx.globalAlpha = 0.25;
  ctx.fillStyle = '#1c1e22';
  ctx.fillRect(x, y, cell, cell);
  ctx.globalAlpha = 1;
  if (body) ctx.drawImage(body, x, y, cell, cell);
  // 砧面、砧角用浅灰 top 纹理，底座和腰部压暗，三层体积才分得开。
  ctx.globalAlpha = 0.5;
  ctx.fillStyle = '#000';
  ctx.fillRect(x + cell * 0.05, y + cell * 0.62, cell * 0.9, cell * 0.34);
  ctx.globalAlpha = 1;
  if (face) {
    ctx.drawImage(face, 0, 0, imageWidth(face), imageHeight(face), x + cell * 0.1, y + cell * 0.21, cell * 0.82, cell * 0.19);
    ctx.drawImage(face, 0, 0, imageWidth(face), imageHeight(face), x + cell * 0.9, y + cell * 0.24, cell * 0.1, cell * 0.09);
  }
  ctx.globalAlpha = 0.38;
  ctx.fillStyle = '#050607';
  ctx.fillRect(x + cell * 0.4, y + cell * 0.4, cell * 0.2, cell * 0.25);
  ctx.restore();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(6, 7, 8, 0.55)';
  ctx.stroke(path);
  if (hover) {
    ctx.strokeStyle = 'rgba(255,255,255,0.96)';
    ctx.lineWidth = 2;
    ctx.strokeRect(local.x + 1, local.y + 1, cell - 2, cell - 2);
  }
  ctx.restore();
}

function drawCampfire(
  ctx: CanvasRenderingContext2D,
  object: WorldObject,
  snapshot: WorldSnapshot,
  images: ImageLookup,
  hover: boolean,
): void {
  const cell = snapshot.cell;
  const local = rect(object, snapshot);
  const icon = images('item/campfire');
  const fire = images('block/campfire_fire');
  const x = local.x;
  const y = local.y;
  const now = Date.now();
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  // 营火是贴地的木柴堆，不是整格方框：地面阴影 + 交叉木柴 + 居中火焰，比例都保持原图不拉伸。
  ctx.globalAlpha = 0.22;
  ctx.fillStyle = '#000';
  ctx.beginPath();
  ctx.ellipse(x + cell * 0.5, y + cell * 0.95, cell * 0.4, cell * 0.055, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
  if (icon) {
    // 原版营火物品图标下半截就是交叉木柴，避免把 16×64 的动画日志条直接压扁。
    ctx.drawImage(icon, 0, 10, 16, 6, x + cell * 0.08, y + cell * 0.58, cell * 0.84, cell * 0.36);
  } else {
    const logs = images('block/campfire_log_lit') ?? images('block/campfire_log');
    if (logs) ctx.drawImage(logs, 0, 0, imageWidth(logs), Math.min(16, imageHeight(logs)), x + cell * 0.1, y + cell * 0.62, cell * 0.8, cell * 0.3);
  }
  if (fire) {
    const frames = 8;
    const frameH = imageHeight(fire) / frames;
    const frame = Math.floor(now / 110) % frames;
    const size = cell * 0.66;
    ctx.drawImage(fire, 0, frame * frameH, imageWidth(fire), frameH, x + (cell - size) / 2, y + cell * 0.74 - size, size, size);
  }
  // 几点上飘火星，和物品图标里的暖色呼应。
  ctx.fillStyle = 'rgba(255, 170, 70, 0.9)';
  for (let index = 0; index < 3; index += 1) {
    const px = x + cell * (0.4 + index * 0.1) + Math.sin(now / 260 + index * 1.7) * cell * 0.02;
    const py = y + cell * (0.3 - index * 0.07) - ((now / 6 + index * 15) % 12);
    ctx.fillRect(Math.round(px), Math.round(py), Math.max(2, Math.round(cell * 0.035)), Math.max(2, Math.round(cell * 0.035)));
  }
  if (hover) {
    ctx.strokeStyle = 'rgba(255,255,255,0.96)';
    ctx.lineWidth = 2;
    ctx.strokeRect(local.x + 2, local.y + cell * 0.26, cell - 4, cell * 0.72);
  }
  ctx.restore();
}

function drawBrewingStand(
  ctx: CanvasRenderingContext2D,
  object: WorldObject,
  snapshot: WorldSnapshot,
  image: CanvasImageSource | undefined,
  hover: boolean,
): void {
  if (!image) return;
  const cell = snapshot.cell;
  const local = rect(object, snapshot);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.globalAlpha = 0.2;
  ctx.fillStyle = '#000';
  ctx.beginPath();
  ctx.ellipse(local.x + cell / 2, local.y + cell * 0.94, cell * 0.3, cell * 0.05, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
  // 酿造台是细杆+三个瓶子，原始 16×16 贴图带大量透明，不能铺满整格。
  ctx.drawImage(image, 0, 0, imageWidth(image), imageHeight(image), local.x + cell * 0.14, local.y + cell * 0.18, cell * 0.72, cell * 0.74);
  if (hover) {
    ctx.strokeStyle = 'rgba(255,255,255,0.96)';
    ctx.lineWidth = 2;
    ctx.strokeRect(local.x + cell * 0.1, local.y + cell * 0.12, cell * 0.8, cell * 0.82);
  }
  ctx.restore();
}

function drawLoom(
  ctx: CanvasRenderingContext2D,
  object: WorldObject,
  snapshot: WorldSnapshot,
  images: ImageLookup,
  hover: boolean,
): void {
  const cell = snapshot.cell;
  const local = rect(object, snapshot);
  const frame = images('block/loom_side');
  const cloth = images('block/loom_front');
  const x = local.x;
  const y = local.y;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  // 织布机不是整块木板：四条腿撑起台面，上方是门形机架，中间挂正在织的布。
  ctx.globalAlpha = 0.2;
  ctx.fillStyle = '#000';
  ctx.beginPath();
  ctx.ellipse(x + cell * 0.5, y + cell * 0.93, cell * 0.4, cell * 0.05, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
  const legW = Math.max(2, Math.round(cell * 0.07));
  for (const legX of [0.12, 0.36, 0.57, 0.81]) {
    ctx.fillStyle = '#5a3a1e';
    ctx.fillRect(x + cell * legX, y + cell * 0.63, legW, cell * 0.3);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(x + cell * legX, y + cell * 0.9, legW, cell * 0.03);
  }
  // 台面横梁
  ctx.fillStyle = '#7a4f27';
  ctx.fillRect(x + cell * 0.04, y + cell * 0.6, cell * 0.92, cell * 0.09);
  ctx.fillStyle = 'rgba(255, 224, 170, 0.35)';
  ctx.fillRect(x + cell * 0.04, y + cell * 0.6, cell * 0.92, Math.max(1, Math.round(cell * 0.025)));
  // 左右机架与顶部横梁
  for (const postX of [0.07, 0.85]) {
    ctx.fillStyle = '#6b4523';
    ctx.fillRect(x + cell * postX, y + cell * 0.12, Math.max(2, Math.round(cell * 0.08)), cell * 0.5);
  }
  ctx.fillStyle = '#8a5b2d';
  ctx.fillRect(x + cell * 0.06, y + cell * 0.1, cell * 0.88, Math.max(3, Math.round(cell * 0.08)));
  // 织布面板：优先用原版 loom_front，带透明经纬纹理。
  if (cloth) {
    ctx.drawImage(cloth, 0, 0, imageWidth(cloth), imageHeight(cloth), x + cell * 0.17, y + cell * 0.22, cell * 0.66, cell * 0.38);
  } else if (frame) {
    ctx.drawImage(frame, 0, 0, imageWidth(frame), imageHeight(frame), x + cell * 0.2, y + cell * 0.22, cell * 0.6, cell * 0.36);
  } else {
    ctx.fillStyle = '#d8c49a';
    ctx.fillRect(x + cell * 0.2, y + cell * 0.24, cell * 0.6, cell * 0.32);
  }
  // 经纬线
  ctx.strokeStyle = 'rgba(60, 42, 22, 0.55)';
  ctx.lineWidth = 1;
  for (let index = 1; index < 5; index += 1) {
    const py = y + cell * (0.24 + index * 0.06);
    ctx.beginPath();
    ctx.moveTo(x + cell * 0.2, py);
    ctx.lineTo(x + cell * 0.8, py);
    ctx.stroke();
  }
  if (hover) {
    ctx.strokeStyle = 'rgba(255,255,255,0.96)';
    ctx.lineWidth = 2;
    ctx.strokeRect(local.x + 2, local.y + cell * 0.08, cell - 4, cell * 0.88);
  }
  ctx.restore();
}
function imageWidth(image: CanvasImageSource): number {
  return 'width' in image ? Number(image.width) : 16;
}
function imageHeight(image: CanvasImageSource): number {
  return 'height' in image ? Number(image.height) : 16;
}

function drawDoor(
  ctx: CanvasRenderingContext2D,
  object: WorldObject,
  snapshot: WorldSnapshot,
  images: ImageLookup,
  hover: boolean,
): void {
  const cell = snapshot.cell;
  const local = rect(object, snapshot, 2);
  const def = object.block ? BLOCK_BY_ID[object.block] : undefined;
  const top = images(def?.doorTop ?? 'block/oak_door_top');
  const bottom = images(def?.doorBottom ?? 'block/oak_door_bottom');
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  if (!object.open) {
    if (bottom) ctx.drawImage(bottom, 0, 0, 16, 16, local.x, local.y + cell, cell, cell);
    if (top) ctx.drawImage(top, 0, 0, 16, 16, local.x, local.y, cell, cell);
  } else {
    // 视角不动、门绕门轴转开 90° 后，正面只能看到门板厚度形成的侧边；
    // 不再把整张门皮正面画出来，否则看起来还是“门没转开”。
    const hingeLeft = object.facing !== -1;
    const edgeWidth = Math.max(5, Math.round(cell * 0.12));
    const edgeX = hingeLeft ? local.x + 2 : local.x + cell - edgeWidth - 2;
    // 门轴一侧的暗色门框，和侧边本身区分开。
    ctx.fillStyle = '#2f1c10';
    ctx.fillRect(hingeLeft ? local.x : local.x + cell - 3, local.y + 2, 3, cell * 2 - 4);
    // 门板侧面：深胡桃木底色，靠近外沿有一道浅色受光边。
    ctx.fillStyle = '#51321d';
    ctx.fillRect(edgeX, local.y + 2, edgeWidth, cell * 2 - 4);
    ctx.fillStyle = '#7b5432';
    ctx.fillRect(edgeX + (hingeLeft ? edgeWidth - 2 : 1), local.y + 4, 2, cell * 2 - 8);
    ctx.fillStyle = 'rgba(255, 224, 178, 0.30)';
    ctx.fillRect(edgeX + (hingeLeft ? 1 : edgeWidth - 1), local.y + 5, 1, cell * 2 - 10);
    // 只在门槛处留一点门板转开的落影，不画门洞填充。
    ctx.fillStyle = 'rgba(20, 12, 6, 0.22)';
    ctx.beginPath();
    ctx.ellipse(hingeLeft ? local.x + edgeWidth + 4 : local.x + cell - edgeWidth - 4, local.y + cell * 2 - 4, cell * 0.16, 3, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  if (hover) {
    ctx.globalAlpha = 1;
    ctx.strokeStyle = 'rgba(255,255,255,0.96)';
    ctx.lineWidth = 2;
    ctx.strokeRect(local.x + 1, local.y + 1, cell - 2, cell * 2 - 2);
  }
  ctx.restore();
}

// 下界传送门：原版 16×512 的 32 帧卷动贴图，按时间裁一帧，带透明度和上浮微粒。
function drawPortal(
  ctx: CanvasRenderingContext2D,
  object: WorldObject,
  snapshot: WorldSnapshot,
  images: ImageLookup,
  hover: boolean,
): void {
  const cell = snapshot.cell;
  const local = rect(object, snapshot);
  const strip = images('block/nether_portal') ?? images('block/nether_portal_frame');
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  if (strip) {
    const frameHeight = 16;
    const frames = Math.max(1, Math.floor(imageHeight(strip) / frameHeight));
    const frame = Math.floor(Date.now() / 90) % frames;
    ctx.globalAlpha = 0.88;
    ctx.drawImage(strip, 0, frame * frameHeight, 16, frameHeight, local.x + 1, local.y + 1, cell - 2, cell - 2);
    // 原版传送门方块没有固定轮廓：用几粒紫色微光沿门面上浮，静态截图也能看出是流动传送门。
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = '#d9a6ff';
    const now = Date.now();
    const spark = Math.max(2, Math.round(cell * 0.06));
    for (let index = 0; index < 4; index += 1) {
      const px = local.x + cell * (0.2 + index * 0.19) + Math.sin(now / 340 + index * 2.1) * cell * 0.04;
      const py = local.y + cell - (((now / 5.5 + index * 19) % cell));
      ctx.fillRect(Math.round(px), Math.round(py), spark, spark);
    }
  } else {
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = '#7a2bd6';
    ctx.fillRect(local.x + 1, local.y + 1, cell - 2, cell - 2);
  }
  if (hover) {
    ctx.globalAlpha = 1;
    ctx.strokeStyle = 'rgba(255,255,255,0.96)';
    ctx.lineWidth = 2;
    ctx.strokeRect(local.x + 1, local.y + 1, cell - 2, cell - 2);
  }
  ctx.restore();
}

export function drawSpecialBlock(
  ctx: CanvasRenderingContext2D,
  object: WorldObject,
  snapshot: WorldSnapshot,
  images: ImageLookup,
  hover: boolean,
): boolean {
  if (object.kind !== 'block' || !object.block) return false;
  const def = BLOCK_BY_ID[object.block];
  if (!def) return false;
  const sideKey = def.side;
  const sideImage = images(sideKey);
  if (def.portal) {
    drawPortal(ctx, object, snapshot, images, hover);
    return true;
  }
  if (def.farmland) {
    drawFarmland(ctx, object, snapshot, images, hover);
    return true;
  }
  if (object.block === 'anvil') {
    drawAnvil(ctx, object, snapshot, images, hover);
    return true;
  }
  if (object.block === 'campfire') {
    drawCampfire(ctx, object, snapshot, images, hover);
    return true;
  }
  if (object.block === 'brewing_stand') {
    drawBrewingStand(ctx, object, snapshot, sideImage, hover);
    return true;
  }
  if (object.block === 'loom') {
    drawLoom(ctx, object, snapshot, images, hover);
    return true;
  }
  if (def.shape === 'stairs') {
    drawStairs(ctx, object, snapshot, sideImage, hover);
    return true;
  }
  if (def.shape === 'slab') {
    drawSlab(ctx, object, snapshot, sideImage, hover);
    return true;
  }
  if (def.shape === 'fence') {
    drawFence(ctx, object, snapshot, sideImage, hover);
    return true;
  }
  if (def.shape === 'door') {
    drawDoor(ctx, object, snapshot, images, hover);
    return true;
  }
  return false;
}
