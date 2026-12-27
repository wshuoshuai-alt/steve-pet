import * as THREE from 'three';

/**
 * 原版 Steve 只有一张 8×8 的像素正脸（皮肤贴图 x=8..15, y=8..15），没有独立眼睛/嘴巴骨骼。
 * 这里沿用睡觉闭眼的做法：复制当前皮肤，只改正脸对应像素，生成眨眼和几种一眼能懂的情绪脸。
 * 注意只改正脸区域，头侧面、头发和自定义皮肤其余部分保持原样。
 */
export type FaceExpression = 'neutral' | 'blink' | 'happy' | 'sad' | 'angry' | 'sleepy';

export const FACE_BLINK_MS = 170;

const FACE_X = 8;
const FACE_Y = 8;
const FACE_PX = 8;
const SKIN_SIZE = 64;

interface Rgb {
  r: number;
  g: number;
  b: number;
}

function clampByte(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function rgbString(color: Rgb): string {
  return `rgb(${clampByte(color.r)}, ${clampByte(color.g)}, ${clampByte(color.b)})`;
}

function scaleRgb(color: Rgb, factor: number): Rgb {
  return { r: color.r * factor, g: color.g * factor, b: color.b * factor };
}

function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  return {
    r: a.r + (b.r - a.r) * t,
    g: a.g + (b.g - a.g) * t,
    b: a.b + (b.b - a.b) * t,
  };
}

interface FacePalette {
  skin: Rgb;
  dark: Rgb;
  eyeWhite: Rgb;
  blush: Rgb;
  tear: Rgb;
}

function readFacePalette(ctx: CanvasRenderingContext2D): FacePalette | null {
  let face: ImageData;
  try {
    face = ctx.getImageData(FACE_X, FACE_Y, FACE_PX, FACE_PX);
  } catch {
    return null;
  }
  const sample = (col: number, row: number): Rgb => {
    const index = (row * FACE_PX + col) * 4;
    return { r: face.data[index] ?? 0, g: face.data[index + 1] ?? 0, b: face.data[index + 2] ?? 0 };
  };
  // 第 3 行（额头/眉骨）在原版 Steve 上几乎全是肤色，取它当基准肤色，比取鼻子阴影更稳。
  let skinSum = { r: 0, g: 0, b: 0, n: 0 };
  for (let col = 1; col <= 6; col += 1) {
    const px = sample(col, 3);
    // 跳过过暗的头发/描边像素，避免自定义深色脸把眼皮也刷成黑色。
    if (px.r + px.g + px.b < 150) continue;
    skinSum = { r: skinSum.r + px.r, g: skinSum.g + px.g, b: skinSum.b + px.b, n: skinSum.n + 1 };
  }
  const skin = skinSum.n > 0
    ? { r: skinSum.r / skinSum.n, g: skinSum.g / skinSum.n, b: skinSum.b / skinSum.n }
    : { r: 170, g: 114, b: 89 };
  const whiteL = sample(1, 4);
  const whiteR = sample(6, 4);
  const eyeBrightness = (whiteL.r + whiteL.g + whiteL.b + whiteR.r + whiteR.g + whiteR.b) / 6;
  return {
    skin,
    dark: scaleRgb(skin, 0.34),
    eyeWhite: eyeBrightness > 150 ? mixRgb(whiteL, whiteR, 0.5) : { r: 242, g: 242, b: 238 },
    blush: mixRgb(skin, { r: 226, g: 118, b: 124 }, 0.62),
    tear: { r: 142, g: 206, b: 246 },
  };
}

function applyExpression(ctx: CanvasRenderingContext2D, expression: FaceExpression, palette: FacePalette): void {
  const pixel = (col: number, row: number, color: Rgb): void => {
    ctx.fillStyle = rgbString(color);
    ctx.fillRect(FACE_X + col, FACE_Y + row, 1, 1);
  };
  const clear = (col: number, row: number, width: number, height: number, color: Rgb = palette.skin): void => {
    ctx.fillStyle = rgbString(color);
    ctx.fillRect(FACE_X + col, FACE_Y + row, width, height);
  };
  // 原版眼睛：左眼 col 1..2 / 右眼 col 5..6，位于 face 第 4 行；闭眼线画到第 5 行。
  const closeEyes = (): void => {
    clear(1, 4, 2, 1);
    clear(5, 4, 2, 1);
    clear(1, 5, 2, 1, palette.dark);
    clear(5, 5, 2, 1, palette.dark);
  };
  // 清空原版嘴部/胡须中央 4×2 区域，方便重新画嘴型；两侧保留原皮肤轮廓。
  const clearMouth = (): void => clear(2, 6, 4, 2);

  switch (expression) {
    case 'neutral':
      return;
    case 'blink':
      closeEyes();
      return;
    case 'happy': {
      // 睁眼 + 两颊腮红 + 嘴角上扬的微笑。保留原版眼睛比强行画闭眼更像史蒂夫。
      pixel(0, 5, palette.blush);
      pixel(7, 5, palette.blush);
      clearMouth();
      pixel(2, 6, palette.dark);
      pixel(5, 6, palette.dark);
      pixel(3, 7, palette.dark);
      pixel(4, 7, palette.dark);
      return;
    }
    case 'sad': {
      // 八字眉（内侧抬高）+ 下撇嘴角 + 左脸一滴泪。
      pixel(2, 2, palette.dark);
      pixel(1, 3, palette.dark);
      pixel(5, 2, palette.dark);
      pixel(6, 3, palette.dark);
      pixel(0, 6, palette.tear);
      clearMouth();
      pixel(3, 6, palette.dark);
      pixel(4, 6, palette.dark);
      pixel(2, 7, palette.dark);
      pixel(5, 7, palette.dark);
      return;
    }
    case 'angry': {
      // 倒八字眉（内侧压低）+ 咬紧的嘴角下撇。
      pixel(1, 2, palette.dark);
      pixel(2, 3, palette.dark);
      pixel(6, 2, palette.dark);
      pixel(5, 3, palette.dark);
      clearMouth();
      clear(2, 6, 4, 1, palette.dark);
      pixel(2, 7, palette.dark);
      pixel(5, 7, palette.dark);
      return;
    }
    case 'sleepy': {
      // 闭眼 + 张开的圆嘴（打哈欠 / 打盹）。嘴洞用偏深的棕红，和眼皮区分开。
      closeEyes();
      clearMouth();
      const mouth = mixRgb(palette.dark, { r: 96, g: 44, b: 38 }, 0.45);
      clear(3, 6, 2, 2, mouth);
      return;
    }
  }
}

export class FaceExpressionSet {
  private base: THREE.Texture;
  private readonly cache = new Map<FaceExpression, THREE.Texture>();

  constructor(base: THREE.Texture) {
    this.base = base;
  }

  reset(base: THREE.Texture): void {
    for (const texture of this.cache.values()) texture.dispose();
    this.cache.clear();
    this.base = base;
  }

  textureFor(expression: FaceExpression): THREE.Texture {
    if (expression === 'neutral') return this.base;
    const cached = this.cache.get(expression);
    if (cached) return cached;
    const image = this.base.image as (CanvasImageSource & { width?: number; height?: number }) | undefined;
    if (!image || !image.width || !image.height) return this.base;
    const canvas = document.createElement('canvas');
    canvas.width = SKIN_SIZE;
    canvas.height = SKIN_SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx) return this.base;
    ctx.imageSmoothingEnabled = false;
    try {
      ctx.drawImage(image, 0, 0, SKIN_SIZE, SKIN_SIZE);
      const palette = readFacePalette(ctx);
      if (!palette) return this.base;
      applyExpression(ctx, expression, palette);
    } catch {
      // 换肤图还没解码完或画布被污染时先回退原皮肤，下一帧再重试。
      return this.base;
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.NearestFilter;
    texture.generateMipmaps = false;
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;
    this.cache.set(expression, texture);
    return texture;
  }
}

const FACE_EXPRESSION_BY_STATE: Readonly<Record<string, FaceExpression>> = {
  blink: 'blink',
  sleep: 'blink',
  happy: 'happy',
  wave: 'happy',
  cheer: 'happy',
  clap: 'happy',
  dance: 'happy',
  jet: 'happy',
  smug: 'happy',
  click_hop: 'happy',
  click_nod: 'happy',
  weep: 'sad',
  facepalm: 'sad',
  angry: 'angry',
  heavy_punch: 'angry',
  yawn: 'sleepy',
  doze: 'sleepy',
  idle_yawn: 'sleepy',
};

/** 当前动作对应的持续脸部表情；neutral 表示使用原皮肤脸（眨眼临时叠加在 neutral 上）。 */
export function faceExpressionForState(stateId: string): FaceExpression {
  return FACE_EXPRESSION_BY_STATE[stateId] ?? 'neutral';
}