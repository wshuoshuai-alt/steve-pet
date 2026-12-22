import './index.css';
import '../theme/bloom.css';
import './bloom.css';
import type { CapturePayload, CaptureWindowRect, CaptureSaveFormat } from '../../shared/efficiency';
import {
  annotationBounds,
  hitAnnotationIndex,
  normalizeRect,
  translateAnnotation,
  type Annotation,
  type Point,
  type Rect,
} from './annotation-math';

const api = window.petAPI?.efficiency;
const shot = document.getElementById('shot') as HTMLImageElement;
const overlay = document.getElementById('overlay') as HTMLCanvasElement;
const hint = document.getElementById('hint') as HTMLElement;
const toolbar = document.getElementById('toolbar') as HTMLElement;
const actionbar = document.getElementById('actionbar') as HTMLElement;
const sizeLabel = document.getElementById('size-label') as HTMLElement;
const winTag = document.getElementById('win-tag') as HTMLElement;
const winPickButton = document.getElementById('win-pick') as HTMLButtonElement;
const status = document.getElementById('status') as HTMLElement;
const magnifier = document.getElementById('magnifier') as HTMLElement;
const zoom = document.getElementById('zoom') as HTMLCanvasElement;
const magColor = document.getElementById('mag-color') as HTMLElement;
const magHex = document.getElementById('mag-hex') as HTMLElement;
const textEditor = document.getElementById('text-editor') as HTMLElement;
const textInput = document.getElementById('text-input') as HTMLInputElement;
const toolTip = document.getElementById('tool-tip') as HTMLElement;
const currentColor = document.getElementById('current-color') as HTMLElement;
const swatches = document.getElementById('swatches') as HTMLElement;
const formatSelect = document.getElementById('format-select') as HTMLSelectElement;
const revealButton = document.getElementById('reveal-btn') as HTMLButtonElement;
const ocrPanel = document.getElementById('ocr-panel') as HTMLElement;
const ocrCount = document.getElementById('ocr-count') as HTMLElement;
const ocrText = document.getElementById('ocr-text') as HTMLTextAreaElement;
const ocrCopyButton = document.getElementById('ocr-copy') as HTMLButtonElement;
const ocrButton = document.getElementById('ocr-btn') as HTMLButtonElement | null;
const pickToolButton = toolbar.querySelector<HTMLButtonElement>('[data-tool="pick"]');
const ctx = overlay.getContext('2d');
const zoomCtx = zoom.getContext('2d');

type Tool = 'pen' | 'arrow' | 'rect' | 'ellipse' | 'text' | 'highlight' | 'mosaic' | 'eraser' | 'pick';

const PALETTE = ['#ffffff', '#181818', '#e05a4f', '#e6a23c', '#e8d45b', '#7fbd5a', '#5aa6e0', '#b07fe0'];
const TOOL_TIPS: Record<Tool, string> = {
  pen: '按住拖动写字 · 拖已有标注可移动',
  arrow: '按住拖出箭头 · 拖已有标注可移动',
  rect: '按住拖出矩形 · 拖已有标注可移动',
  ellipse: '按住拖出椭圆 · 拖已有标注可移动',
  text: '点一下输入文字，回车确认',
  highlight: '半透明粗线高亮 · 拖已有标注可移动',
  mosaic: '拖一块区域打码 · 拖已有马赛克可移动',
  eraser: '按住拖动擦除整条标注 · Ctrl+Z 可撤销',
  pick: '点一下从截图中取色',
};

let payload: CapturePayload | undefined;
let mode: 'screenshot' | 'color' = 'screenshot';
let selection: Rect | undefined;
let dragging = false;
let dragStart = { x: 0, y: 0 };
/** 只有点「调整框选」才回到这一段：拖动整块、拖边角改大小。 */
let adjusting = false;
type AdjustHandle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw' | 'move';
let adjustDrag: { handle: AdjustHandle; origin: Rect; startX: number; startY: number } | undefined;
let adjustMoved = false;
let imageReady = false;
let sampleCanvas: HTMLCanvasElement | undefined;
let baseCanvas: HTMLCanvasElement | undefined;
let pointer = { x: 0, y: 0 };
let busy = false;
let editing = false;
let tool: Tool = 'pen';
let color = PALETTE[0] as string;
let width = 1;
let annotations: Annotation[] = [];
let undoStack: Annotation[][] = [];
let redoStack: Annotation[][] = [];
let draft: Annotation | undefined;
let draftSnapshot: Annotation[] | undefined;
/** 编辑中直接拖已有标注：记录起点、原始标注和拖动前快照，松手才写入撤销栈。 */
let moving: { index: number; origin: Annotation; startX: number; startY: number; snapshot: Annotation[]; moved: boolean } | undefined;
/** 橡皮按住拖动：一次拖动里擦掉多条也只算一步撤销。 */
let erasing: { snapshot: Annotation[]; pushed: boolean } | undefined;
let measureContext: CanvasRenderingContext2D | undefined;
let savedPath: string | undefined;
let statusTimer: ReturnType<typeof setTimeout> | undefined;
let pendingTextPoint: Point | undefined;
/** 单独抓到的史蒂夫/世界层，按屏幕坐标叠在底图上。 */
let layers: Array<{ image: HTMLImageElement; bounds: { x: number; y: number; width: number; height: number } }> = [];
/** 当前屏幕上的可见窗口，按 z 序从上到下。 */
let windowRects: CaptureWindowRect[] = [];
let hoverWindow: CaptureWindowRect | undefined;
let pressWindow: CaptureWindowRect | undefined;
let pressPoint: Point | undefined;
let windowPickEnabled = true;
let windowCycle = 0;
/** blob URL 必须显式回收，否则常驻窗口每截一次就漏一份全屏像素。 */
let objectUrls: string[] = [];
/** 载荷序号：连点截图时旧的那次解码要能自觉退出，不能把新图覆盖掉。 */
let captureSeq = 0;

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('无法解码截图图层'));
    image.src = url;
  });
}

function bitmapBytes(bitmap: Uint8Array): Uint8Array {
  return bitmap instanceof Uint8Array ? bitmap : new Uint8Array(bitmap as unknown as ArrayBuffer);
}

/** 底图：优先用 BMP 原始字节，省掉主进程的 PNG 压缩；老路径仍支持 dataUrl。 */
function baseImageUrl(source: CapturePayload): string {
  if (source.bitmap) {
    const bytes = bitmapBytes(source.bitmap);
    const url = URL.createObjectURL(new Blob([bytes as unknown as BlobPart], { type: 'image/bmp' }));
    objectUrls.push(url);
    return url;
  }
  if (source.dataUrl) return source.dataUrl;
  throw new Error('截图数据为空');
}

/**
 * Electron 的 getBitmap() 给的是 BGRA + 预乘 alpha。
 * 这里还原成直通 alpha 的 RGBA，否则半透明边缘会发黑。
 */
function overlayToCanvas(layer: NonNullable<CapturePayload['overlays']>[number]): HTMLCanvasElement | undefined {
  if (!layer.bitmap) return undefined;
  const src = bitmapBytes(layer.bitmap);
  const width = Math.max(1, layer.width);
  const height = Math.max(1, layer.height);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) return undefined;
  const image = context.createImageData(width, height);
  const out = image.data;
  const total = Math.min(src.length, out.length);
  for (let i = 0; i + 3 < total; i += 4) {
    const b = src[i] as number;
    const g = src[i + 1] as number;
    const r = src[i + 2] as number;
    const a = src[i + 3] as number;
    if (a === 0) {
      out[i] = 0; out[i + 1] = 0; out[i + 2] = 0; out[i + 3] = 0;
      continue;
    }
    if (a === 255) {
      out[i] = r; out[i + 1] = g; out[i + 2] = b; out[i + 3] = 255;
      continue;
    }
    const scale = 255 / a;
    out[i] = Math.min(255, Math.round(r * scale));
    out[i + 1] = Math.min(255, Math.round(g * scale));
    out[i + 2] = Math.min(255, Math.round(b * scale));
    out[i + 3] = a;
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

/**
 * 把主进程单独抓的世界层/史蒂夫层按屏幕坐标叠回底图。
 * 不再 canvas.toDataURL() 合成：那等于为一层小图再压一次全屏 PNG。
 */
async function applyOverlays(): Promise<void> {
  const source = payload?.overlays ?? [];
  if (!payload || !source.length) return;
  const seq = captureSeq;
  const area = payload.displayBounds;
  for (const layer of source) {
    try {
      const canvas = overlayToCanvas(layer);
      if (!canvas) continue;
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) continue;
      if (seq !== captureSeq) return;
      const url = URL.createObjectURL(blob);
      objectUrls.push(url);
      const image = await loadImage(url);
      if (seq !== captureSeq) { image.remove(); return; }
      image.className = 'capture-layer';
      image.style.left = `${layer.bounds.x - area.x}px`;
      image.style.top = `${layer.bounds.y - area.y}px`;
      image.style.width = `${layer.bounds.width}px`;
      image.style.height = `${layer.bounds.height}px`;
      document.body.append(image);
      layers.push({ image, bounds: layer.bounds });
    } catch {
      // 单层失败时保留底图兜底，不让整张截图打不开。
    }
  }
}

function setStatus(message: string, error = false, keep = true): void {
  if (statusTimer) { clearTimeout(statusTimer); statusTimer = undefined; }
  status.textContent = message;
  status.hidden = false;
  status.style.background = error ? 'rgba(57, 27, 22, .97)' : 'rgba(28, 38, 24, .97)';
  status.style.boxShadow = error
    ? 'inset 0 0 0 1px #8a5040, 0 6px 20px rgba(0,0,0,.5)'
    : 'inset 0 0 0 1px #587446, 0 6px 20px rgba(0,0,0,.5)';
  if (!keep) statusTimer = setTimeout(() => { status.hidden = true; }, 1800);
}

function cancel(): void {
  void api?.captureCancel();
}

function cloneAnnotations(list: Annotation[]): Annotation[] {
  try { return structuredClone(list); } catch { return JSON.parse(JSON.stringify(list)) as Annotation[]; }
}

function measureTextWidth(text: string, size: number): number {
  if (!measureContext) measureContext = document.createElement('canvas').getContext('2d') ?? undefined;
  if (!measureContext) return text.length * size * 0.62;
  measureContext.font = `600 ${size}px "Microsoft YaHei UI", "Microsoft YaHei", sans-serif`;
  return measureContext.measureText(text).width;
}

function annotationHitIndex(point: Point): number {
  return hitAnnotationIndex(annotations, point, 10, measureTextWidth);
}

function eraseAt(point: Point): void {
  const index = annotationHitIndex(point);
  if (index < 0) return;
  if (erasing && !erasing.pushed) {
    pushHistory(erasing.snapshot);
    erasing.pushed = true;
  }
  annotations.splice(index, 1);
  draw();
}

function resize(): void {
  const dpr = window.devicePixelRatio || 1;
  overlay.width = Math.max(1, Math.round(window.innerWidth * dpr));
  overlay.height = Math.max(1, Math.round(window.innerHeight * dpr));
  overlay.style.width = `${window.innerWidth}px`;
  overlay.style.height = `${window.innerHeight}px`;
  ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
  fitShot();
  draw();
}

/**
 * 底图按设备像素 1:1 铺：抓屏拿到的是物理像素（如 2561×1601），窗口 CSS 尺寸是 DIP
 * （1708×1068）。以前用 width:100% 让浏览器把 2561 各向拉伸到 2562，整屏文字会被
 * 插值一次、看着发虚。这里把图片 CSS 尺寸定成 物理尺寸 / dpr，保证 1 图片像素 = 1 屏幕像素。
 */
function fitShot(): void {
  if (!shot.naturalWidth) return;
  const dpr = window.devicePixelRatio || 1;
  shot.style.width = `${shot.naturalWidth / dpr}px`;
  shot.style.height = `${shot.naturalHeight / dpr}px`;
}

/** CSS 坐标 → 底图像素的换算比例：底图按 1 图片像素 = 1 屏幕像素贴，所以就是 dpr。 */
function shotScale(): { x: number; y: number } {
  const dpr = window.devicePixelRatio || 1;
  if (!shot.naturalWidth) return { x: 1, y: 1 };
  return { x: dpr, y: dpr };
}

function drawDimOutside(rect: Rect): void {
  if (!ctx) return;
  ctx.fillStyle = 'rgba(10, 7, 4, .55)';
  if (!rect.w || !rect.h) {
    ctx.fillRect(0, 0, window.innerWidth, window.innerHeight);
    return;
  }
  ctx.fillRect(0, 0, window.innerWidth, rect.y);
  ctx.fillRect(0, rect.y + rect.h, window.innerWidth, window.innerHeight - rect.y - rect.h);
  ctx.fillRect(0, rect.y, rect.x, rect.h);
  ctx.fillRect(rect.x + rect.w, rect.y, window.innerWidth - rect.x - rect.w, rect.h);
}

function localWindowRect(win: CaptureWindowRect): Rect {
  const area = payload?.displayBounds;
  return {
    x: win.x - (area?.x ?? 0),
    y: win.y - (area?.y ?? 0),
    w: win.w,
    h: win.h,
  };
}

/** 光标下的所有窗口，按 z 序从上到下；Tab 用来逐层下探。 */
function windowsAt(x: number, y: number): CaptureWindowRect[] {
  const area = payload?.displayBounds;
  if (!area || editing || adjusting || !windowPickEnabled) return [];
  const px = x + area.x;
  const py = y + area.y;
  return windowRects.filter((win) => px >= win.x && px <= win.x + win.w && py >= win.y && py <= win.y + win.h);
}

function pickWindowAt(x: number, y: number): CaptureWindowRect | undefined {
  const list = windowsAt(x, y);
  if (!list.length) return undefined;
  return list[windowCycle % list.length];
}

function updateWinTag(): void {
  if (!hoverWindow) { winTag.hidden = true; return; }
  const rect = localWindowRect(hoverWindow);
  const name = hoverWindow.process ? hoverWindow.process.replace(/\.exe$/i, '') : '窗口';
  winTag.textContent = `${name} · ${Math.round(hoverWindow.w)} × ${Math.round(hoverWindow.h)}`;
  winTag.style.left = `${Math.max(6, rect.x + 6)}px`;
  winTag.style.top = `${Math.max(6, rect.y + 6)}px`;
  winTag.hidden = false;
}

/** 悬停高亮每次移动都要重绘全屏，用 rAF 合并成一帧一次。 */
let drawScheduled = false;
function scheduleDraw(): void {
  if (drawScheduled) return;
  drawScheduled = true;
  requestAnimationFrame(() => {
    drawScheduled = false;
    draw();
  });
}

function updateHover(x: number, y: number): void {
  const next = pickWindowAt(x, y);
  if (next === hoverWindow) { updateWinTag(); return; }
  const before = hoverWindow;
  hoverWindow = next;
  // 从一个窗口挪到另一个窗口时才重置层级；同一位置不动时 Tab 的循环不能被打断。
  if (!before || !next || before.x !== next.x || before.y !== next.y) windowCycle = 0;
  scheduleDraw();
  updateWinTag();
}

function clearHover(): void {
  if (!hoverWindow && winTag.hidden) return;
  hoverWindow = undefined;
  pressWindow = undefined;
  windowCycle = 0;
  winTag.hidden = true;
  draw();
}

function drawSelectionBorder(rect: Rect, edit: boolean): void {
  if (!ctx) return;
  ctx.strokeStyle = edit ? '#f0d9a8' : '#d9efb2';
  ctx.lineWidth = 2;
  ctx.strokeRect(rect.x + 1, rect.y + 1, Math.max(0, rect.w - 2), Math.max(0, rect.h - 2));
  ctx.strokeStyle = 'rgba(12, 17, 10, .8)';
  ctx.lineWidth = 1;
  ctx.strokeRect(rect.x + 3, rect.y + 3, Math.max(0, rect.w - 6), Math.max(0, rect.h - 6));
  if (!edit) {
    // 可调阶段画八个把手（四角 + 四边中点），提示这里能拖。
    const midX = rect.x + rect.w / 2;
    const midY = rect.y + rect.h / 2;
    const handles: Array<[number, number]> = [
      [rect.x, rect.y], [midX, rect.y], [rect.x + rect.w, rect.y],
      [rect.x, midY], [rect.x + rect.w, midY],
      [rect.x, rect.y + rect.h], [midX, rect.y + rect.h], [rect.x + rect.w, rect.y + rect.h],
    ];
    ctx.fillStyle = '#d9efb2';
    for (const [x, y] of handles) ctx.fillRect(Math.round(x - 3), Math.round(y - 3), 6, 6);
    ctx.strokeStyle = 'rgba(217, 239, 178, .22)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 3; i += 1) {
      ctx.beginPath();
      ctx.moveTo(rect.x + rect.w * i / 3, rect.y);
      ctx.lineTo(rect.x + rect.w * i / 3, rect.y + rect.h);
      ctx.moveTo(rect.x, rect.y + rect.h * i / 3);
      ctx.lineTo(rect.x + rect.w, rect.y + rect.h * i / 3);
      ctx.stroke();
    }
  } else {
    ctx.fillStyle = '#f0d9a8';
    for (const [x, y] of [
      [rect.x, rect.y], [rect.x + rect.w - 4, rect.y],
      [rect.x, rect.y + rect.h - 4], [rect.x + rect.w - 4, rect.y + rect.h - 4],
    ] as Array<[number, number]>) ctx.fillRect(x, y, 4, 4);
  }
}

function lineWidthFor(widthLevel: number, highlight = false, scale = 1): number {
  const base = highlight ? [10, 17, 25][widthLevel - 1] : [2, 4, 7][widthLevel - 1];
  return (base ?? 4) * scale;
}

function drawMosaic(context: CanvasRenderingContext2D, rect: Rect, source: HTMLCanvasElement, sx: number, sy: number, ox: number, oy: number, sourceScaleX: number, sourceScaleY: number): void {
  const dx = ox + rect.x * sx;
  const dy = oy + rect.y * sy;
  const dw = Math.max(1, rect.w * sx);
  const dh = Math.max(1, rect.h * sy);
  const srcX = Math.max(0, Math.round(rect.x * sourceScaleX));
  const srcY = Math.max(0, Math.round(rect.y * sourceScaleY));
  const srcW = Math.max(1, Math.min(source.width - srcX, Math.round(rect.w * sourceScaleX)));
  const srcH = Math.max(1, Math.min(source.height - srcY, Math.round(rect.h * sourceScaleY)));
  const small = 10;
  const temp = document.createElement('canvas');
  temp.width = Math.max(1, Math.ceil(dw / small));
  temp.height = Math.max(1, Math.ceil(dh / small));
  const tempCtx = temp.getContext('2d');
  if (!tempCtx) return;
  tempCtx.drawImage(source, srcX, srcY, srcW, srcH, 0, 0, temp.width, temp.height);
  context.save();
  context.imageSmoothingEnabled = false;
  context.drawImage(temp, dx, dy, dw, dh);
  context.restore();
}

function drawAnnotation(context: CanvasRenderingContext2D, ann: Annotation, sx: number, sy: number, ox: number, oy: number, source?: HTMLCanvasElement, sourceScaleX = 1, sourceScaleY = 1): void {
  const X = (value: number): number => ox + value * sx;
  const Y = (value: number): number => oy + value * sy;
  if (ann.type === 'mosaic') {
    if (source) drawMosaic(context, normalizeRect({ x: ann.x1, y: ann.y1 }, { x: ann.x2, y: ann.y2 }), source, sx, sy, ox, oy, sourceScaleX, sourceScaleY);
    return;
  }
  if (ann.type === 'text') {
    context.save();
    context.fillStyle = ann.color;
    context.font = `600 ${ann.size * sy}px "Microsoft YaHei UI", "Microsoft YaHei", sans-serif`;
    context.textBaseline = 'top';
    const lines = ann.text.split('\n');
    lines.forEach((line, index) => context.fillText(line, X(ann.x), Y(ann.y) + index * ann.size * sy * 1.25));
    context.restore();
    return;
  }
  if (ann.type === 'pen' || ann.type === 'highlight') {
    context.save();
    context.strokeStyle = ann.color;
    context.globalAlpha = ann.type === 'highlight' ? 0.38 : 1;
    context.lineWidth = lineWidthFor(ann.width, ann.type === 'highlight', Math.max(sx, sy));
    context.lineJoin = 'round';
    context.lineCap = 'round';
    context.beginPath();
    ann.points.forEach((point, index) => {
      if (index === 0) context.moveTo(X(point.x), Y(point.y));
      else context.lineTo(X(point.x), Y(point.y));
    });
    context.stroke();
    context.restore();
    return;
  }
  const x1 = X(ann.x1); const y1 = Y(ann.y1); const x2 = X(ann.x2); const y2 = Y(ann.y2);
  context.save();
  context.strokeStyle = ann.color;
  context.lineWidth = lineWidthFor(ann.width, false, Math.max(sx, sy));
  context.lineJoin = 'round';
  if (ann.type === 'arrow') {
    context.beginPath();
    context.moveTo(x1, y1);
    context.lineTo(x2, y2);
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const head = Math.max(9, lineWidthFor(ann.width, false, Math.max(sx, sy)) * 3);
    context.lineTo(x2 - head * Math.cos(angle - 0.45), y2 - head * Math.sin(angle - 0.45));
    context.moveTo(x2, y2);
    context.lineTo(x2 - head * Math.cos(angle + 0.45), y2 - head * Math.sin(angle + 0.45));
    context.stroke();
  } else if (ann.type === 'rect') {
    const rect = normalizeRect({ x: x1, y: y1 }, { x: x2, y: y2 });
    context.strokeRect(rect.x, rect.y, Math.max(0, rect.w), Math.max(0, rect.h));
  } else if (ann.type === 'ellipse') {
    const rect = normalizeRect({ x: x1, y: y1 }, { x: x2, y: y2 });
    context.beginPath();
    context.ellipse(rect.x + rect.w / 2, rect.y + rect.h / 2, Math.max(0.5, rect.w / 2), Math.max(0.5, rect.h / 2), 0, 0, Math.PI * 2);
    context.stroke();
  }
  context.restore();
}

function drawScreenshot(): void {
  if (!ctx || !imageReady) return;
  ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
  if (!selection) {
    if (hoverWindow) {
      const rect = localWindowRect(hoverWindow);
      drawDimOutside(rect);
      drawSelectionBorder(rect, false);
      return;
    }
    drawDimOutside({ x: 0, y: 0, w: 0, h: 0 });
    return;
  }
  drawDimOutside(selection);
  if (adjustDrag) {
    // 拖边角调整范围时直接用整屏底图预览，抬手的瞬间再按新范围重裁。
    drawSelectionBorder(selection, true);
    return;
  }
  if (editing && baseCanvas) {
    for (const ann of annotations) {
      drawAnnotation(ctx, ann, 1, 1, selection.x, selection.y, baseCanvas, baseCanvas.width / selection.w, baseCanvas.height / selection.h);
    }
    if (draft) {
      drawAnnotation(ctx, draft, 1, 1, selection.x, selection.y, baseCanvas, baseCanvas.width / selection.w, baseCanvas.height / selection.h);
    }
    if (moving) {
      const ann = annotations[moving.index];
      if (ann) {
        const bounds = annotationBounds(ann, measureTextWidth);
        ctx.save();
        ctx.strokeStyle = '#f0d9a8';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([5, 3]);
        ctx.strokeRect(
          selection.x + bounds.x - 5,
          selection.y + bounds.y - 5,
          Math.max(10, bounds.w + 10),
          Math.max(10, bounds.h + 10),
        );
        ctx.restore();
      }
    }
  }
  drawSelectionBorder(selection, editing);
}

function drawColor(): void {
  if (!ctx) return;
  ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
  ctx.fillStyle = 'rgba(220, 240, 211, .55)';
  ctx.fillRect(pointer.x, 0, 1, window.innerHeight);
  ctx.fillRect(0, pointer.y, window.innerWidth, 1);
  ctx.strokeStyle = 'rgba(238, 251, 226, .75)';
  ctx.lineWidth = 1;
  ctx.strokeRect(pointer.x - 10, pointer.y - 10, 20, 20);
}

function draw(): void {
  if (!imageReady) return;
  if (mode === 'color') drawColor();
  else drawScreenshot();
}

function sampleBaseColor(localX: number, localY: number): { hex: string; r: number; g: number; b: number } | undefined {
  if (!baseCanvas || !selection) return undefined;
  const sx = Math.max(0, Math.min(baseCanvas.width - 1, Math.round(localX * baseCanvas.width / selection.w)));
  const sy = Math.max(0, Math.min(baseCanvas.height - 1, Math.round(localY * baseCanvas.height / selection.h)));
  const data = baseCanvas.getContext('2d')?.getImageData(sx, sy, 1, 1).data;
  if (!data) return undefined;
  const r = Number(data[0] ?? 0); const g = Number(data[1] ?? 0); const b = Number(data[2] ?? 0);
  return { hex: `#${[r, g, b].map((value) => value.toString(16).padStart(2, '0')).join('')}`, r, g, b };
}

function sampleColor(x: number, y: number): { hex: string; r: number; g: number; b: number } | undefined {
  if (!sampleCanvas) return undefined;
  const scale = shotScale();
  const scaleX = scale.x;
  const scaleY = scale.y;
  const px = Math.max(0, Math.min(sampleCanvas.width - 1, Math.round(x * scaleX)));
  const py = Math.max(0, Math.min(sampleCanvas.height - 1, Math.round(y * scaleY)));
  const data = sampleCanvas.getContext('2d')?.getImageData(px, py, 1, 1).data;
  if (!data) return undefined;
  const r = Number(data[0] ?? 0); const g = Number(data[1] ?? 0); const b = Number(data[2] ?? 0);
  const hex = `#${[r, g, b].map((value) => value.toString(16).padStart(2, '0')).join('')}`;
  return { hex, r, g, b };
}

function updateMagnifier(x: number, y: number): void {
  if (!sampleCanvas || !zoomCtx) return;
  const scale = shotScale();
  const scaleX = scale.x;
  const scaleY = scale.y;
  const sx = Math.max(0, Math.min(sampleCanvas.width - 12, Math.round(x * scaleX) - 6));
  const sy = Math.max(0, Math.min(sampleCanvas.height - 12, Math.round(y * scaleY) - 6));
  zoomCtx.imageSmoothingEnabled = false;
  zoomCtx.clearRect(0, 0, 96, 96);
  zoomCtx.drawImage(sampleCanvas, sx, sy, 12, 12, 0, 0, 96, 96);
  const color = sampleColor(x, y);
  if (color) {
    magHex.textContent = color.hex.toUpperCase();
    magColor.style.background = color.hex;
  }
  let left = x + 18;
  let top = y + 18;
  if (left + 104 > window.innerWidth) left = x - 112;
  if (top + 132 > window.innerHeight) top = y - 140;
  magnifier.style.left = `${Math.max(6, left)}px`;
  magnifier.style.top = `${Math.max(6, top)}px`;
}

async function finishColor(): Promise<void> {
  if (busy || !api) return;
  const picked = sampleColor(pointer.x, pointer.y);
  if (!picked) return;
  busy = true;
  try {
    const result = await api.captureFinish({ mode: 'color', hex: picked.hex });
    setStatus(result.message, !result.ok);
    if (result.ok) setTimeout(cancel, 500);
    else busy = false;
  } catch (error) {
    setStatus(error instanceof Error ? error.message : String(error), true);
    busy = false;
  }
}

function buildBaseCanvas(rect: Rect): HTMLCanvasElement {
  if (!imageReady) throw new Error('截图尚未加载');
  const scale = shotScale();
  const scaleX = scale.x;
  const scaleY = scale.y;
  const sx = Math.max(0, Math.round(rect.x * scaleX));
  const sy = Math.max(0, Math.round(rect.y * scaleY));
  const sw = Math.max(1, Math.min(shot.naturalWidth - sx, Math.round(rect.w * scaleX)));
  const sh = Math.max(1, Math.min(shot.naturalHeight - sy, Math.round(rect.h * scaleY)));
  const canvas = document.createElement('canvas');
  canvas.width = sw;
  canvas.height = sh;
  const crop = canvas.getContext('2d');
  if (!crop) throw new Error('无法创建裁剪画布');
  crop.drawImage(shot, sx, sy, sw, sh, 0, 0, sw, sh);
  // 史蒂夫/世界层按同样的换算贴回裁剪图，保证导出和预览一致。
  if (payload) {
    const area = payload.displayBounds;
    for (const layer of layers) {
      const lx = (layer.bounds.x - area.x) * scaleX - sx;
      const ly = (layer.bounds.y - area.y) * scaleY - sy;
      const lw = layer.bounds.width * scaleX;
      const lh = layer.bounds.height * scaleY;
      try { crop.drawImage(layer.image, lx, ly, lw, lh); } catch { /* ignore */ }
    }
  }
  return canvas;
}

function composeCanvas(): HTMLCanvasElement {
  if (!baseCanvas || !selection) throw new Error('截图尚未加载');
  const canvas = document.createElement('canvas');
  canvas.width = baseCanvas.width;
  canvas.height = baseCanvas.height;
  const compose = canvas.getContext('2d');
  if (!compose) throw new Error('无法创建导出画布');
  compose.drawImage(baseCanvas, 0, 0);
  const scaleX = baseCanvas.width / selection.w;
  const scaleY = baseCanvas.height / selection.h;
  for (const ann of annotations) {
    drawAnnotation(compose, ann, scaleX, scaleY, 0, 0, baseCanvas, scaleX, scaleY);
  }
  return canvas;
}

function updateHistoryButtons(): void {
  const undo = document.getElementById('undo-btn') as HTMLButtonElement | null;
  const redo = document.getElementById('redo-btn') as HTMLButtonElement | null;
  if (undo) undo.disabled = !undoStack.length;
  if (redo) redo.disabled = !redoStack.length;
}

function pushHistory(snapshot = cloneAnnotations(annotations)): void {
  undoStack.push(snapshot);
  if (undoStack.length > 50) undoStack.shift();
  redoStack = [];
  updateHistoryButtons();
}

function undo(): void {
  if (!undoStack.length) return;
  redoStack.push(cloneAnnotations(annotations));
  annotations = undoStack.pop() as Annotation[];
  updateHistoryButtons();
  draw();
}

function redo(): void {
  if (!redoStack.length) return;
  undoStack.push(cloneAnnotations(annotations));
  annotations = redoStack.pop() as Annotation[];
  updateHistoryButtons();
  draw();
}

function setTool(next: Tool): void {
  tool = next;
  for (const button of toolbar.querySelectorAll<HTMLButtonElement>('[data-tool]')) {
    button.classList.toggle('active', button.dataset.tool === next);
  }
  toolTip.textContent = TOOL_TIPS[next];
  document.body.dataset.tool = next;
  if (editing) document.body.style.cursor = next === 'eraser' ? 'cell' : 'crosshair';
}

function setColor(next: string): void {
  color = next;
  currentColor.style.background = next;
  for (const button of swatches.querySelectorAll<HTMLButtonElement>('[data-color]')) {
    button.classList.toggle('active', button.dataset.color?.toLowerCase() === next.toLowerCase());
  }
}

function setWidth(next: number): void {
  width = Math.max(1, Math.min(3, next));
  for (const button of toolbar.querySelectorAll<HTMLButtonElement>('[data-width]')) {
    button.classList.toggle('active', Number(button.dataset.width) === width);
  }
}

function buildSwatches(): void {
  swatches.textContent = '';
  for (const swatch of PALETTE) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'swatch';
    button.dataset.color = swatch;
    button.style.background = swatch;
    button.title = swatch;
    button.addEventListener('click', () => setColor(swatch));
    swatches.append(button);
  }
  setColor(color);
}

function showToolbars(): void {
  toolbar.hidden = false;
  actionbar.hidden = false;
  hint.hidden = true;
  winPickButton.hidden = true;
  sizeLabel.hidden = false;
}

function captureFeatures(): { ocr: boolean; colorPick: boolean } {
  return payload?.features ?? { ocr: true, colorPick: true };
}

/** 按当前模式的功能开关控制截图窗里的 OCR / 取色入口。 */
function applyCaptureFeatures(): void {
  const features = captureFeatures();
  if (ocrButton) ocrButton.hidden = !features.ocr;
  if (pickToolButton) pickToolButton.hidden = !features.colorPick;
  if (!features.colorPick && tool === 'pick') setTool('pen');
  if (!features.ocr) hideOcrPanel();
}

function updateSizeLabel(): void {
  if (!selection) { sizeLabel.hidden = true; return; }
  sizeLabel.textContent = `${Math.round(selection.w)} × ${Math.round(selection.h)}`;
  sizeLabel.style.left = `${Math.max(6, selection.x + 4)}px`;
  sizeLabel.style.top = `${Math.max(6, selection.y - 22)}px`;
  sizeLabel.hidden = false;
}

/** 进入标注（框选可调阶段也能进来）：keepAnnotations 用于“调整框选”回来时保留已画的标注。 */
function enterEdit(rect: Rect, keepAnnotations = false): void {
  try {
    baseCanvas = buildBaseCanvas(rect);
  } catch (error) {
    setStatus(error instanceof Error ? error.message : String(error), true);
    return;
  }
  selection = rect;
  editing = true;
  adjusting = false;
  adjustDrag = undefined;
  moving = undefined;
  erasing = undefined;
  draft = undefined;
  draftSnapshot = undefined;
  document.body.style.cursor = 'crosshair';
  if (!keepAnnotations) {
    annotations = [];
    undoStack = [];
    redoStack = [];
  } else if (annotations.length) {
    pushHistory(cloneAnnotations(annotations));
  }
  savedPath = undefined;
  revealButton.hidden = true;
  showToolbars();
  updateSizeLabel();
  if (!keepAnnotations) { setTool('pen'); setWidth(1); }
  updateHistoryButtons();
  draw();
}

/** 框选后不再停中间态，直接进编辑；「调整框选」按钮把范围调回可拖状态。 */
function beginAdjust(rect: Rect): void {
  selection = {
    x: Math.round(rect.x), y: Math.round(rect.y),
    w: Math.max(8, Math.round(rect.w)), h: Math.max(8, Math.round(rect.h)),
  };
  editing = false;
  adjusting = true;
  adjustDrag = undefined;
  adjustMoved = false;
  moving = undefined;
  erasing = undefined;
  baseCanvas = undefined;
  draft = undefined;
  draftSnapshot = undefined;
  savedPath = undefined;
  revealButton.hidden = true;
  toolbar.hidden = true;
  actionbar.hidden = true;
  winPickButton.hidden = true;
  sizeLabel.hidden = false;
  textEditor.hidden = true;
  status.hidden = true;
  hint.textContent = '拖动边框调整范围 · 拖动中间移动 · 单击框内开始标注 · Esc 重新框选';
  hint.hidden = false;
  document.body.style.cursor = 'crosshair';
  updateSizeLabel();
  draw();
}

const DEFAULT_HINT = '移动高亮窗口 · 单击选窗 · 拖动框选 · Esc 取消';
const HANDLE_HIT = 14;
const MIN_SELECTION = 8;
const HANDLE_CURSORS: Record<AdjustHandle, string> = {
  n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize',
  ne: 'nesw-resize', sw: 'nesw-resize', nw: 'nwse-resize', se: 'nwse-resize', move: 'move',
};

/** 命中的调整把手：先判角、再判边，最后才是“框内移动”。 */
function handleAt(x: number, y: number): AdjustHandle | undefined {
  if (!selection) return undefined;
  const r = selection;
  if (x < r.x - HANDLE_HIT || x > r.x + r.w + HANDLE_HIT || y < r.y - HANDLE_HIT || y > r.y + r.h + HANDLE_HIT) return undefined;
  const nearL = Math.abs(x - r.x) <= HANDLE_HIT;
  const nearR = Math.abs(x - (r.x + r.w)) <= HANDLE_HIT;
  const nearT = Math.abs(y - r.y) <= HANDLE_HIT;
  const nearB = Math.abs(y - (r.y + r.h)) <= HANDLE_HIT;
  if (nearL && nearT) return 'nw';
  if (nearR && nearT) return 'ne';
  if (nearL && nearB) return 'sw';
  if (nearR && nearB) return 'se';
  if (nearT) return 'n';
  if (nearB) return 's';
  if (nearL) return 'w';
  if (nearR) return 'e';
  if (x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h) return 'move';
  return undefined;
}

function adjustRect(handle: AdjustHandle, origin: Rect, dx: number, dy: number): Rect {
  if (handle === 'move') {
    return {
      x: Math.min(Math.max(0, origin.x + dx), Math.max(0, window.innerWidth - origin.w)),
      y: Math.min(Math.max(0, origin.y + dy), Math.max(0, window.innerHeight - origin.h)),
      w: origin.w,
      h: origin.h,
    };
  }
  let left = origin.x;
  let top = origin.y;
  let right = origin.x + origin.w;
  let bottom = origin.y + origin.h;
  if (handle.includes('w')) left = Math.min(Math.max(0, origin.x + dx), right - MIN_SELECTION);
  if (handle.includes('e')) right = Math.max(Math.min(window.innerWidth, origin.x + origin.w + dx), left + MIN_SELECTION);
  if (handle.includes('n')) top = Math.min(Math.max(0, origin.y + dy), bottom - MIN_SELECTION);
  if (handle.includes('s')) bottom = Math.max(Math.min(window.innerHeight, origin.y + origin.h + dy), top + MIN_SELECTION);
  return {
    x: Math.round(left), y: Math.round(top),
    w: Math.max(MIN_SELECTION, Math.round(right - left)),
    h: Math.max(MIN_SELECTION, Math.round(bottom - top)),
  };
}

/** 框选范围变了，已画的标注按比例跟着缩放，别和内容错位。 */
function scaleAnnotationsFor(origin: Rect, next: Rect): void {
  if (!annotations.length || origin.w <= 0 || origin.h <= 0) return;
  if (origin.w === next.w && origin.h === next.h) return;
  const sx = next.w / origin.w;
  const sy = next.h / origin.h;
  const lineScale = Math.min(sx, sy);
  for (const ann of annotations) {
    if (ann.type === 'pen' || ann.type === 'highlight') {
      ann.points = ann.points.map((point) => ({ x: point.x * sx, y: point.y * sy }));
      ann.width = Math.max(1, ann.width * lineScale);
    } else if (ann.type === 'text') {
      ann.x *= sx; ann.y *= sy;
      ann.size = Math.max(6, ann.size * lineScale);
    } else if (ann.type === 'mosaic') {
      ann.x1 *= sx; ann.y1 *= sy; ann.x2 *= sx; ann.y2 *= sy;
    } else {
      ann.x1 *= sx; ann.y1 *= sy; ann.x2 *= sx; ann.y2 *= sy;
      ann.width = Math.max(1, ann.width * lineScale);
    }
  }
}

function reselect(): void {
  editing = false;
  adjusting = false;
  adjustDrag = undefined;
  adjustMoved = false;
  moving = undefined;
  erasing = undefined;
  document.body.style.cursor = 'crosshair';
  selection = undefined;
  baseCanvas = undefined;
  annotations = [];
  undoStack = [];
  redoStack = [];
  draft = undefined;
  draftSnapshot = undefined;
  savedPath = undefined;
  revealButton.hidden = true;
  toolbar.hidden = true;
  actionbar.hidden = true;
  winPickButton.hidden = false;
  sizeLabel.hidden = true;
  textEditor.hidden = true;
  status.hidden = true;
  hint.textContent = DEFAULT_HINT;
  hint.hidden = false;
  updateHistoryButtons();
  draw();
}

function isUiTarget(target: EventTarget | null): boolean {
  return Boolean((target as HTMLElement | null)?.closest?.('.toolbar, .actionbar, .text-editor, .status, .magnifier, .hint, .hint-toggle, .ocr-panel'));
}

function pointInSelection(x: number, y: number): boolean {
  return Boolean(selection && x >= selection.x && x <= selection.x + selection.w && y >= selection.y && y <= selection.y + selection.h);
}

function localPoint(x: number, y: number): Point {
  return { x: x - (selection?.x ?? 0), y: y - (selection?.y ?? 0) };
}

function openTextEditor(x: number, y: number, point: Point): void {
  pendingTextPoint = point;
  textEditor.hidden = false;
  const left = Math.min(window.innerWidth - 250, Math.max(8, x + 4));
  const top = Math.min(window.innerHeight - 50, Math.max(8, y + 4));
  textEditor.style.left = `${left}px`;
  textEditor.style.top = `${top}px`;
  textInput.value = '';
  setTimeout(() => textInput.focus(), 0);
}

function commitText(): void {
  if (!pendingTextPoint || !textInput.value.trim()) {
    textEditor.hidden = true;
    pendingTextPoint = undefined;
    return;
  }
  pushHistory();
  const size = [16, 22, 28][width - 1] ?? 20;
  annotations.push({ type: 'text', x: pendingTextPoint.x, y: pendingTextPoint.y, text: textInput.value.trim(), color, size });
  textEditor.hidden = true;
  pendingTextPoint = undefined;
  draw();
}

function beginDraft(x: number, y: number): void {
  if (!tool || !selection) return;
  const point = localPoint(x, y);
  if (tool === 'pick') {
    const picked = sampleBaseColor(point.x, point.y);
    if (picked) {
      setColor(picked.hex);
      setTool('pen');
      setStatus(`已取色 ${picked.hex.toUpperCase()}`);
    }
    return;
  }
  if (tool === 'eraser') return;
  if (tool === 'text') {
    openTextEditor(x, y, point);
    return;
  }
  draftSnapshot = cloneAnnotations(annotations);
  if (tool === 'pen' || tool === 'highlight') {
    draft = { type: tool, points: [point], color, width };
  } else if (tool === 'mosaic') {
    draft = { type: 'mosaic', x1: point.x, y1: point.y, x2: point.x, y2: point.y };
  } else {
    draft = { type: tool, x1: point.x, y1: point.y, x2: point.x, y2: point.y, color, width };
  }
  draw();
}

function updateDraft(x: number, y: number, shift: boolean): void {
  if (!draft) return;
  const point = localPoint(x, y);
  if (draft.type === 'pen' || draft.type === 'highlight') {
    const last = draft.points[draft.points.length - 1];
    if (!last || Math.hypot(point.x - last.x, point.y - last.y) > 1) draft.points.push(point);
  } else if (draft.type === 'arrow' || draft.type === 'rect' || draft.type === 'ellipse') {
    if (shift) {
      const dx = point.x - draft.x1;
      const dy = point.y - draft.y1;
      const side = Math.max(Math.abs(dx), Math.abs(dy));
      draft.x2 = draft.x1 + Math.sign(dx || 1) * side;
      draft.y2 = draft.y1 + Math.sign(dy || 1) * side;
    } else {
      draft.x2 = point.x;
      draft.y2 = point.y;
    }
  } else if (draft.type === 'mosaic') {
    draft.x2 = point.x;
    draft.y2 = point.y;
  }
  draw();
}

function endDraft(): void {
  if (!draft) return;
  let keep = true;
  if (draft.type === 'pen' || draft.type === 'highlight') {
    keep = draft.points.length > 1;
  } else if (draft.type === 'arrow' || draft.type === 'rect' || draft.type === 'ellipse' || draft.type === 'mosaic') {
    keep = Math.hypot(draft.x2 - draft.x1, draft.y2 - draft.y1) > 3;
  }
  if (keep) {
    annotations.push(draft);
    pushHistory(draftSnapshot);
  }
  draft = undefined;
  draftSnapshot = undefined;
  draw();
}

async function copyComposite(): Promise<void> {
  if (busy || !api) return;
  try {
    busy = true;
    const canvas = composeCanvas();
    const dataUrl = canvas.toDataURL('image/png');
    const result = await api.captureFinish({ mode: 'copy', dataUrl });
    setStatus(result.message, !result.ok);
  } catch (error) {
    setStatus(error instanceof Error ? error.message : String(error), true);
  } finally {
    busy = false;
  }
}

async function ocrSelection(): Promise<void> {
  if (!captureFeatures().ocr) { setStatus('当前模式下已关闭 OCR', true); return; }
  if (busy || !api || !baseCanvas) return;
  try {
    busy = true;
    // 有框选就只识别框内的字，没框选就识全屏。
    const target = ocrSourceCanvas();
    // 只做识别，不碰剪贴板：结果先落到面板里给人校对。
    const result = await api.ocr(target.toDataURL('image/png'));
    if (!result.ok && !result.text) {
      setStatus(result.message || '识别失败', true);
      return;
    }
    showOcrPanel(result.text, result.message);
  } catch (error) {
    setStatus(`OCR 失败：${error instanceof Error ? error.message : String(error)}`, true);
  } finally {
    busy = false;
  }
}

function ocrSourceCanvas(): HTMLCanvasElement {
  // baseCanvas 本身就是“框选范围”按设备像素 1:1 裁出来的图，
  // 直接拿去识别即可；不能再按 base.width/innerWidth 二次换算，否则会截到错误区域。
  return baseCanvas as HTMLCanvasElement;
}

function updateOcrCount(): void {
  const length = ocrText.value.trim().length;
  ocrCount.textContent = length > 0 ? `${length} 字` : '空';
  ocrCopyButton.disabled = length === 0;
}

function showOcrPanel(text: string, message?: string): void {
  ocrText.value = text;
  ocrPanel.hidden = false;
  updateOcrCount();
  ocrText.focus();
  ocrText.setSelectionRange(0, 0);
  ocrText.scrollTop = 0;
  if (text) setStatus(`已识别 ${text.length} 个字符，可校对后复制`);
  else setStatus(message || '没有识别到文字，可以在面板里手动补充', true);
}

function hideOcrPanel(): void {
  if (ocrPanel.hidden) return;
  ocrPanel.hidden = true;
  ocrText.value = '';
  ocrCount.textContent = '';
  ocrCopyButton.disabled = false;
}

/** 降级复制：navigator.clipboard 在没拿到用户激活时可能被拒，用 execCommand 兜底。 */
function legacyCopy(text: string): boolean {
  const helper = document.createElement('textarea');
  helper.value = text;
  helper.setAttribute('readonly', 'readonly');
  helper.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
  document.body.appendChild(helper);
  helper.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  helper.remove();
  return ok;
}

async function copyOcrText(closeAfter: boolean): Promise<void> {
  const text = ocrText.value;
  if (!text.trim()) { setStatus('没有可复制的文字', true); return; }
  let ok = false;
  try {
    await navigator.clipboard.writeText(text);
    ok = true;
  } catch {
    ok = legacyCopy(text);
  }
  if (!ok) { setStatus('复制失败，请手动选中文本复制', true); return; }
  setStatus(`已复制 ${text.trim().length} 个字符`);
  if (closeAfter) hideOcrPanel();
}

async function saveImage(saveAs: boolean): Promise<void> {
  if (busy || !api) return;
  try {
    busy = true;
    const format: CaptureSaveFormat = formatSelect.value === 'jpg' ? 'jpg' : 'png';
    const canvas = composeCanvas();
    const dataUrl = canvas.toDataURL(format === 'jpg' ? 'image/jpeg' : 'image/png', 0.92);
    const result = await api.captureSave({
      dataUrl,
      format,
      path: savedPath,
      saveAs,
    });
    if (!result.ok) { setStatus(result.message, true); return; }
    savedPath = result.path;
    revealButton.hidden = !savedPath;
    setStatus(`${result.message} · Ctrl+S 可直接覆盖`);
  } catch (error) {
    setStatus(error instanceof Error ? error.message : String(error), true);
  } finally {
    busy = false;
  }
}

function installPointer(): void {
  window.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    if (isUiTarget(event.target)) return;
    if (mode === 'color') {
      pointer = { x: event.clientX, y: event.clientY };
      updateMagnifier(pointer.x, pointer.y);
      void finishColor();
      return;
    }
    // 编辑中也能直接拖边角/边框改范围；从框外按下就重新框选，不用先点「重选」。
    if (editing && selection) {
      const handle = handleAt(event.clientX, event.clientY);
      if (handle && handle !== 'move') {
        adjustDrag = { handle, origin: { ...selection }, startX: event.clientX, startY: event.clientY };
        adjustMoved = false;
        document.body.style.cursor = HANDLE_CURSORS[handle];
        return;
      }
      // Alt + 框内拖动：整块搬移选区，不画标注。
      if (event.altKey && pointInSelection(event.clientX, event.clientY)) {
        adjustDrag = { handle: 'move', origin: { ...selection }, startX: event.clientX, startY: event.clientY };
        adjustMoved = false;
        document.body.style.cursor = 'move';
        return;
      }
      if (!pointInSelection(event.clientX, event.clientY)) {
        reselect();
        pressWindow = hoverWindow;
        pressPoint = { x: event.clientX, y: event.clientY };
        dragging = true;
        dragStart = { x: event.clientX, y: event.clientY };
        sizeLabel.hidden = true;
        draw();
        return;
      }
    }
    // 框选可调阶段：优先接边角/框内拖动，落到框外才开始新的框选。
    if (!editing && adjusting && selection) {
      const handle = handleAt(event.clientX, event.clientY);
      if (handle) {
        adjustDrag = { handle, origin: { ...selection }, startX: event.clientX, startY: event.clientY };
        adjustMoved = false;
        document.body.style.cursor = HANDLE_CURSORS[handle];
        return;
      }
    }
    if (!editing) {
      if (!imageReady) return;
      pressWindow = hoverWindow;
      pressPoint = { x: event.clientX, y: event.clientY };
      selection = undefined;
      adjusting = false;
      dragging = true;
      dragStart = { x: event.clientX, y: event.clientY };
      sizeLabel.hidden = true;
      draw();
      return;
    }
    if (!pointInSelection(event.clientX, event.clientY)) return;
    const point = localPoint(event.clientX, event.clientY);
    if (tool === 'eraser') {
      erasing = { snapshot: cloneAnnotations(annotations), pushed: false };
      document.body.style.cursor = 'cell';
      eraseAt(point);
      return;
    }
    if (tool !== 'pick') {
      const hit = annotationHitIndex(point);
      const hitAnn = hit >= 0 ? annotations[hit] : undefined;
      if (hit >= 0 && hitAnn) {
        moving = {
          index: hit,
          origin: cloneAnnotations([hitAnn])[0] as Annotation,
          startX: event.clientX,
          startY: event.clientY,
          snapshot: cloneAnnotations(annotations),
          moved: false,
        };
        document.body.style.cursor = 'move';
        draw();
        return;
      }
    }
    beginDraft(event.clientX, event.clientY);
  });
  window.addEventListener('pointermove', (event) => {
    pointer = { x: event.clientX, y: event.clientY };
    if (mode === 'color') {
      updateMagnifier(pointer.x, pointer.y);
      drawColor();
      return;
    }
    if (adjustDrag) {
      const dx = event.clientX - adjustDrag.startX;
      const dy = event.clientY - adjustDrag.startY;
      if (Math.abs(dx) > 1 || Math.abs(dy) > 1) adjustMoved = true;
      selection = adjustRect(adjustDrag.handle, adjustDrag.origin, dx, dy);
      updateSizeLabel();
      draw();
      return;
    }
    if (!editing && dragging) {
      const moved = pressPoint ? Math.hypot(event.clientX - pressPoint.x, event.clientY - pressPoint.y) : 99;
      if (moved < 4) return;
      hoverWindow = undefined;
      winTag.hidden = true;
      selection = normalizeRect(dragStart, { x: event.clientX, y: event.clientY });
      draw();
      if (selection) {
        sizeLabel.textContent = `${Math.round(selection.w)} × ${Math.round(selection.h)}`;
        sizeLabel.style.left = `${Math.max(6, selection.x + 4)}px`;
        sizeLabel.style.top = `${Math.max(6, selection.y - 22)}px`;
        sizeLabel.hidden = false;
      }
      return;
    }
    if (moving) {
      const dx = event.clientX - moving.startX;
      const dy = event.clientY - moving.startY;
      if (Math.abs(dx) > 1 || Math.abs(dy) > 1) moving.moved = true;
      if (moving.moved) {
        annotations[moving.index] = translateAnnotation(moving.origin, dx, dy);
        draw();
      }
      return;
    }
    if (erasing) {
      eraseAt(localPoint(event.clientX, event.clientY));
      return;
    }
    if (!editing) {
      if (adjusting) {
        const handle = handleAt(event.clientX, event.clientY);
        document.body.style.cursor = handle ? HANDLE_CURSORS[handle] : 'crosshair';
        return;
      }
      updateHover(event.clientX, event.clientY);
      return;
    }
    if (editing && draft) { updateDraft(event.clientX, event.clientY, event.shiftKey); return; }
    if (editing && selection) {
      if (event.altKey && pointInSelection(event.clientX, event.clientY)) {
        document.body.style.cursor = 'move';
        return;
      }
      const handle = handleAt(event.clientX, event.clientY);
      if (handle && handle !== 'move') {
        document.body.style.cursor = HANDLE_CURSORS[handle];
        return;
      }
      if (tool === 'eraser') {
        document.body.style.cursor = 'cell';
        return;
      }
      const hoverHit = tool !== 'pick' && annotationHitIndex(localPoint(event.clientX, event.clientY)) >= 0;
      document.body.style.cursor = hoverHit ? 'move' : 'crosshair';
    }
  });
  window.addEventListener('pointerup', (event) => {
    if (mode !== 'screenshot') return;
    if (adjustDrag) {
      const { handle, origin } = adjustDrag;
      adjustDrag = undefined;
      document.body.style.cursor = 'crosshair';
      if (!adjustMoved && handle === 'move') {
        // 原地单击框内 = 确认范围，开始标注。
        enterEdit({ ...(selection ?? origin) }, true);
        return;
      }
      if (selection) scaleAnnotationsFor(origin, selection);
      updateSizeLabel();
      if (editing && selection) {
        // 编辑中改完范围：按新范围重裁底图，工具栏留着，继续标注。
        enterEdit({ ...selection }, true);
        return;
      }
      draw();
      return;
    }
    if (!editing && dragging) {
      dragging = false;
      const moved = pressPoint ? Math.hypot(event.clientX - pressPoint.x, event.clientY - pressPoint.y) : 99;
      const target = pressWindow;
      pressWindow = undefined;
      pressPoint = undefined;
      if (moved < 4 && target) {
        // 单击选窗：直接进编辑；要改范围点工具栏「调整框选」。
        selection = undefined;
        hoverWindow = undefined;
        winTag.hidden = true;
        enterEdit(localWindowRect(target));
        return;
      }
      const rect = normalizeRect(dragStart, { x: event.clientX, y: event.clientY });
      if (rect.w < 8 || rect.h < 8) {
        selection = undefined;
        sizeLabel.hidden = true;
        adjusting = false;
        hint.textContent = DEFAULT_HINT;
        draw();
        return;
      }
      enterEdit(rect);
      return;
    }
    if (moving) {
      const done = moving;
      moving = undefined;
      if (done.moved) pushHistory(done.snapshot);
      document.body.style.cursor = tool === 'eraser' ? 'cell' : 'crosshair';
      draw();
      return;
    }
    if (erasing) {
      erasing = undefined;
      document.body.style.cursor = tool === 'eraser' ? 'cell' : 'crosshair';
      draw();
      return;
    }
    if (editing && draft) endDraft();
  });
  window.addEventListener('pointercancel', () => {
    moving = undefined;
    erasing = undefined;
    adjustDrag = undefined;
    dragging = false;
    draft = undefined;
    draftSnapshot = undefined;
    document.body.style.cursor = 'crosshair';
    draw();
  });
  window.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    cancel();
  });
}

function installKeys(): void {
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      if (!ocrPanel.hidden) { hideOcrPanel(); return; }
      if (!textEditor.hidden) { textEditor.hidden = true; pendingTextPoint = undefined; return; }
      // 框选可调阶段先退回“重新框选”，再按一次才退出截图。
      if (adjusting) { reselect(); return; }
      cancel();
      return;
    }
    // 焦点在识字面板里时，Ctrl+C / Ctrl+A 等留给文本框自己的默认行为。
    if ((event.target as HTMLElement | null)?.closest?.('.ocr-panel')) return;
    if (!textEditor.hidden || (event.target as HTMLElement | null)?.closest?.('.text-editor')) return;
    if (mode === 'color' && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      void finishColor();
      return;
    }
    if (mode === 'screenshot' && !editing && event.key === 'Tab') {
      // 同一位置压着多层窗口时，Tab 逐层下探，Shift+Tab 回到上层。
      const list = windowsAt(pointer.x, pointer.y);
      if (list.length > 1) {
        event.preventDefault();
        windowCycle = (windowCycle + (event.shiftKey ? list.length - 1 : 1)) % list.length;
        hoverWindow = list[windowCycle];
        draw();
        updateWinTag();
      }
      return;
    }
    if (mode === 'screenshot' && adjusting && selection && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      enterEdit({ ...selection }, true);
      return;
    }
    if (mode === 'screenshot' && editing && event.key === 'Enter') {
      event.preventDefault();
      void copyComposite();
      return;
    }
    if (mode !== 'screenshot' || !editing) return;
    const key = event.key.toLowerCase();
    if ((event.ctrlKey || event.metaKey) && key === 'z') {
      event.preventDefault();
      if (event.shiftKey) redo();
      else undo();
    } else if ((event.ctrlKey || event.metaKey) && key === 'y') {
      event.preventDefault();
      redo();
    } else if ((event.ctrlKey || event.metaKey) && key === 's') {
      event.preventDefault();
      void saveImage(event.shiftKey);
    } else if ((event.ctrlKey || event.metaKey) && key === 'c') {
      event.preventDefault();
      void copyComposite();
    }
  });
}

function bindToolbar(): void {
  for (const button of toolbar.querySelectorAll<HTMLButtonElement>('[data-tool]')) {
    button.addEventListener('click', () => setTool(button.dataset.tool as Tool));
  }
  for (const button of toolbar.querySelectorAll<HTMLButtonElement>('[data-width]')) {
    button.addEventListener('click', () => setWidth(Number(button.dataset.width)));
  }
  document.getElementById('undo-btn')?.addEventListener('click', undo);
  document.getElementById('redo-btn')?.addEventListener('click', redo);
  document.getElementById('reselect')?.addEventListener('click', reselect);
  document.getElementById('copy-btn')?.addEventListener('click', () => void copyComposite());
  document.getElementById('ocr-btn')?.addEventListener('click', () => void ocrSelection());
  document.getElementById('ocr-close')?.addEventListener('click', hideOcrPanel);
  document.getElementById('ocr-select')?.addEventListener('click', () => {
    ocrText.focus();
    ocrText.select();
  });
  ocrCopyButton.addEventListener('click', () => void copyOcrText(false));
  document.getElementById('ocr-copy-close')?.addEventListener('click', () => void copyOcrText(true));
  ocrText.addEventListener('input', updateOcrCount);
  document.getElementById('save-btn')?.addEventListener('click', () => void saveImage(false));
  document.getElementById('save-as-btn')?.addEventListener('click', () => void saveImage(true));
  document.getElementById('cancel-btn')?.addEventListener('click', cancel);
  revealButton.addEventListener('click', () => {
    if (!savedPath || !api) return;
    void api.captureReveal(savedPath).then((result) => setStatus(result.message, !result.ok)).catch(() => undefined);
  });
  textInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); commitText(); }
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); textEditor.hidden = true; pendingTextPoint = undefined; }
  });
  document.getElementById('text-ok')?.addEventListener('click', commitText);
  winPickButton.addEventListener('click', () => {
    windowPickEnabled = !windowPickEnabled;
    winPickButton.classList.toggle('active', windowPickEnabled);
    if (!windowPickEnabled) clearHover();
    else updateHover(pointer.x, pointer.y);
  });
}

function releaseObjects(): void {
  for (const url of objectUrls) {
    try { URL.revokeObjectURL(url); } catch { /* ignore */ }
  }
  objectUrls = [];
}

/** 关闭截图后清干净：窗口常驻，上一次的图层和大画布不能留着。 */
function resetCapture(): void {
  captureSeq += 1;
  releaseObjects();
  for (const layer of layers) layer.image.remove();
  layers = [];
  windowRects = [];
  hoverWindow = undefined;
  pressWindow = undefined;
  pressPoint = undefined;
  windowCycle = 0;
  payload = undefined;
  editing = false;
  dragging = false;
  adjusting = false;
  adjustDrag = undefined;
  adjustMoved = false;
  document.body.style.cursor = 'crosshair';
  selection = undefined;
  baseCanvas = undefined;
  sampleCanvas = undefined;
  annotations = [];
  undoStack = [];
  redoStack = [];
  draft = undefined;
  draftSnapshot = undefined;
  moving = undefined;
  erasing = undefined;
  savedPath = undefined;
  pendingTextPoint = undefined;
  imageReady = false;
  busy = false;
  textEditor.hidden = true;
  hideOcrPanel();
  toolbar.hidden = true;
  actionbar.hidden = true;
  sizeLabel.hidden = true;
  winTag.hidden = true;
  status.hidden = true;
  magnifier.hidden = true;
  hint.hidden = true;
  winPickButton.hidden = true;
  shot.onload = null;
  shot.onerror = null;
  shot.removeAttribute('src');
  ctx?.clearRect(0, 0, window.innerWidth, window.innerHeight);
  updateHistoryButtons();
}

async function applyPayload(next: CapturePayload): Promise<void> {
  resetCapture();
  const seq = captureSeq;
  payload = next;
  mode = next.mode;
  applyCaptureFeatures();
  hint.textContent = mode === 'color'
    ? '移动鼠标取色，点击复制色值 · Esc 取消'
    : '移动高亮窗口 · 单击选窗 · 拖动框选 · Esc 取消';
  hint.hidden = false;
  winPickButton.hidden = mode !== 'screenshot';
  magnifier.hidden = mode !== 'color';
  windowRects = mode === 'screenshot' ? next.windows ?? [] : [];
  const url = baseImageUrl(next);
  await new Promise<void>((resolve, reject) => {
    shot.onload = () => resolve();
    shot.onerror = () => reject(new Error('无法解码截图'));
    shot.src = url;
  });
  if (seq !== captureSeq) return;
  // 底图一解码就允许交互：世界层/史蒂夫层是叠加装饰，晚几十毫秒到也不该挡着框选。
  imageReady = true;
  resize();
  if (mode === 'color') {
    sampleCanvas = document.createElement('canvas');
    sampleCanvas.width = shot.naturalWidth;
    sampleCanvas.height = shot.naturalHeight;
    sampleCanvas.getContext('2d')?.drawImage(shot, 0, 0);
    pointer = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    updateMagnifier(pointer.x, pointer.y);
    drawColor();
  }
  await applyOverlays();
  if (seq !== captureSeq) return;
  window.focus();
}

function bindCaptureStream(): void {
  if (!api) { setStatus('效率接口不可用', true); return; }
  // 常驻窗口：主进程把载荷直接推进来，页面不再反向拉取，省掉一次 IPC 往返。
  api.onCapturePayload((next) => {
    void applyPayload(next).catch((error) => {
      setStatus(error instanceof Error ? error.message : String(error), true);
    });
  });
  api.onCaptureReset(() => { resetCapture(); });
}

buildSwatches();
bindToolbar();
installPointer();
installKeys();
bindCaptureStream();
// 预热的页面先摆成“空”状态，第一次显示前不会漏出上一次的提示或画布。
resetCapture();
window.addEventListener('resize', resize);
window.addEventListener('blur', () => { if (!editing) clearHover(); });
