import './index.css';
import '../theme/bloom.css';
import './bloom.css';
import type { CapturePayload, CaptureSaveFormat } from '../../shared/efficiency';

const api = window.petAPI?.efficiency;
const shot = document.getElementById('shot') as HTMLImageElement;
const overlay = document.getElementById('overlay') as HTMLCanvasElement;
const hint = document.getElementById('hint') as HTMLElement;
const toolbar = document.getElementById('toolbar') as HTMLElement;
const actionbar = document.getElementById('actionbar') as HTMLElement;
const sizeLabel = document.getElementById('size-label') as HTMLElement;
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
const ctx = overlay.getContext('2d');
const zoomCtx = zoom.getContext('2d');

interface Rect { x: number; y: number; w: number; h: number }
interface Point { x: number; y: number }
type Tool = 'pen' | 'arrow' | 'rect' | 'ellipse' | 'text' | 'highlight' | 'mosaic' | 'pick';
type Annotation =
  | { type: 'pen'; points: Point[]; color: string; width: number }
  | { type: 'highlight'; points: Point[]; color: string; width: number }
  | { type: 'arrow'; x1: number; y1: number; x2: number; y2: number; color: string; width: number }
  | { type: 'rect'; x1: number; y1: number; x2: number; y2: number; color: string; width: number }
  | { type: 'ellipse'; x1: number; y1: number; x2: number; y2: number; color: string; width: number }
  | { type: 'mosaic'; x1: number; y1: number; x2: number; y2: number }
  | { type: 'text'; x: number; y: number; text: string; color: string; size: number };

const PALETTE = ['#ffffff', '#181818', '#e05a4f', '#e6a23c', '#e8d45b', '#7fbd5a', '#5aa6e0', '#b07fe0'];
const TOOL_TIPS: Record<Tool, string> = {
  pen: '按住拖动写字 · Ctrl+Z 撤销',
  arrow: '按住拖出箭头',
  rect: '按住拖出矩形',
  ellipse: '按住拖出椭圆',
  text: '点一下输入文字，回车确认',
  highlight: '半透明粗线高亮重点',
  mosaic: '拖一块区域打码',
  pick: '点一下从截图中取色',
};

let payload: CapturePayload | undefined;
let mode: 'screenshot' | 'color' = 'screenshot';
let selection: Rect | undefined;
let dragging = false;
let dragStart = { x: 0, y: 0 };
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
let savedPath: string | undefined;
let statusTimer: ReturnType<typeof setTimeout> | undefined;
let pendingTextPoint: Point | undefined;

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('无法解码截图图层'));
    image.src = url;
  });
}

/**
 * 把主进程单独抓的世界层/史蒂夫层按屏幕坐标叠回底图。
 * 这一步是应用内截图一定能拍到史蒂夫和小屋的保证，不能依赖系统截图是否放行。
 */
async function applyOverlays(): Promise<void> {
  const layers = payload?.overlays ?? [];
  if (!payload || !layers.length) return;
  const canvas = document.createElement('canvas');
  canvas.width = payload.width;
  canvas.height = payload.height;
  const context = canvas.getContext('2d');
  if (!context) return;
  context.drawImage(shot, 0, 0, canvas.width, canvas.height);
  const scaleX = canvas.width / Math.max(1, payload.displayBounds.width);
  const scaleY = canvas.height / Math.max(1, payload.displayBounds.height);
  for (const layer of layers) {
    try {
      const image = await loadImage(layer.dataUrl);
      const dx = (layer.bounds.x - payload.displayBounds.x) * scaleX;
      const dy = (layer.bounds.y - payload.displayBounds.y) * scaleY;
      const dw = layer.bounds.width * scaleX;
      const dh = layer.bounds.height * scaleY;
      context.drawImage(image, dx, dy, dw, dh);
    } catch {
      // 单层失败时保留底图兜底，不让整张截图打不开。
    }
  }
  const dataUrl = canvas.toDataURL('image/png');
  await new Promise<void>((resolve, reject) => {
    shot.onload = () => resolve();
    shot.onerror = () => reject(new Error('无法合成截图'));
    shot.src = dataUrl;
  });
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

function normalizeRect(a: Point, b: Point): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
}

function resize(): void {
  const dpr = window.devicePixelRatio || 1;
  overlay.width = Math.max(1, Math.round(window.innerWidth * dpr));
  overlay.height = Math.max(1, Math.round(window.innerHeight * dpr));
  overlay.style.width = `${window.innerWidth}px`;
  overlay.style.height = `${window.innerHeight}px`;
  ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
  draw();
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

function drawSelectionBorder(rect: Rect, edit: boolean): void {
  if (!ctx) return;
  ctx.strokeStyle = edit ? '#f0d9a8' : '#d9efb2';
  ctx.lineWidth = 2;
  ctx.strokeRect(rect.x + 1, rect.y + 1, Math.max(0, rect.w - 2), Math.max(0, rect.h - 2));
  ctx.strokeStyle = 'rgba(12, 17, 10, .8)';
  ctx.lineWidth = 1;
  ctx.strokeRect(rect.x + 3, rect.y + 3, Math.max(0, rect.w - 6), Math.max(0, rect.h - 6));
  if (!edit) {
    ctx.fillStyle = '#d9efb2';
    const corners: Array<[number, number]> = [
      [rect.x, rect.y], [rect.x + rect.w - 6, rect.y],
      [rect.x, rect.y + rect.h - 6], [rect.x + rect.w - 6, rect.y + rect.h - 6],
    ];
    for (const [x, y] of corners) ctx.fillRect(x, y, 6, 6);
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
    drawDimOutside({ x: 0, y: 0, w: 0, h: 0 });
    return;
  }
  drawDimOutside(selection);
  if (editing && baseCanvas) {
    for (const ann of annotations) {
      drawAnnotation(ctx, ann, 1, 1, selection.x, selection.y, baseCanvas, baseCanvas.width / selection.w, baseCanvas.height / selection.h);
    }
    if (draft) {
      drawAnnotation(ctx, draft, 1, 1, selection.x, selection.y, baseCanvas, baseCanvas.width / selection.w, baseCanvas.height / selection.h);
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
  const scaleX = sampleCanvas.width / window.innerWidth;
  const scaleY = sampleCanvas.height / window.innerHeight;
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
  const scaleX = sampleCanvas.width / window.innerWidth;
  const scaleY = sampleCanvas.height / window.innerHeight;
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
  const scaleX = shot.naturalWidth / window.innerWidth;
  const scaleY = shot.naturalHeight / window.innerHeight;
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
  sizeLabel.hidden = false;
}

function updateSizeLabel(): void {
  if (!selection) { sizeLabel.hidden = true; return; }
  sizeLabel.textContent = `${Math.round(selection.w)} × ${Math.round(selection.h)}`;
  sizeLabel.style.left = `${Math.max(6, selection.x + 4)}px`;
  sizeLabel.style.top = `${Math.max(6, selection.y - 22)}px`;
  sizeLabel.hidden = false;
}

function enterEdit(rect: Rect): void {
  try {
    baseCanvas = buildBaseCanvas(rect);
  } catch (error) {
    setStatus(error instanceof Error ? error.message : String(error), true);
    return;
  }
  selection = rect;
  editing = true;
  annotations = [];
  undoStack = [];
  redoStack = [];
  savedPath = undefined;
  revealButton.hidden = true;
  showToolbars();
  updateSizeLabel();
  setTool('pen');
  setWidth(1);
  updateHistoryButtons();
  draw();
}

function reselect(): void {
  editing = false;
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
  hint.hidden = false;
  sizeLabel.hidden = true;
  textEditor.hidden = true;
  status.hidden = true;
  updateHistoryButtons();
  draw();
}

function isUiTarget(target: EventTarget | null): boolean {
  return Boolean((target as HTMLElement | null)?.closest?.('.toolbar, .actionbar, .text-editor, .status, .magnifier, .hint'));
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
  if (busy || !api || !baseCanvas) return;
  try {
    busy = true;
    const result = await api.captureFinish({ mode: 'ocr', dataUrl: baseCanvas.toDataURL('image/png') });
    setStatus(result.message, !result.ok);
  } catch (error) {
    setStatus(`OCR 失败：${error instanceof Error ? error.message : String(error)}`, true);
  } finally {
    busy = false;
  }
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
    if (!editing) {
      if (!imageReady) return;
      selection = undefined;
      dragging = true;
      dragStart = { x: event.clientX, y: event.clientY };
      sizeLabel.hidden = true;
      draw();
      return;
    }
    if (!pointInSelection(event.clientX, event.clientY)) return;
    beginDraft(event.clientX, event.clientY);
  });
  window.addEventListener('pointermove', (event) => {
    pointer = { x: event.clientX, y: event.clientY };
    if (mode === 'color') {
      updateMagnifier(pointer.x, pointer.y);
      drawColor();
      return;
    }
    if (!editing && dragging) {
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
    if (editing && draft) updateDraft(event.clientX, event.clientY, event.shiftKey);
  });
  window.addEventListener('pointerup', (event) => {
    if (mode !== 'screenshot') return;
    if (!editing && dragging) {
      dragging = false;
      const rect = normalizeRect(dragStart, { x: event.clientX, y: event.clientY });
      if (rect.w < 8 || rect.h < 8) {
        selection = undefined;
        sizeLabel.hidden = true;
        draw();
        return;
      }
      enterEdit(rect);
      return;
    }
    if (editing && draft) endDraft();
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
      if (!textEditor.hidden) { textEditor.hidden = true; pendingTextPoint = undefined; return; }
      cancel();
      return;
    }
    if (mode === 'color' && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      void finishColor();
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
  document.getElementById('save-btn')?.addEventListener('click', () => void saveImage(false));
  document.getElementById('save-as-btn')?.addEventListener('click', () => void saveImage(true));
  document.getElementById('cancel-btn')?.addEventListener('click', cancel);
  revealButton.addEventListener('click', () => {
    if (!savedPath || !api) return;
    void api.captureReveal(savedPath).then((result) => setStatus(result.message, !result.ok)).catch(() => undefined);
  });
  textInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); commitText(); }
    if (event.key === 'Escape') { event.preventDefault(); textEditor.hidden = true; pendingTextPoint = undefined; }
  });
  document.getElementById('text-ok')?.addEventListener('click', commitText);
}

async function initialize(): Promise<void> {
  if (!api) { setStatus('效率接口不可用', true); return; }
  payload = await api.capturePayload().catch(() => undefined);
  if (!payload) {
    setStatus('截图数据丢失，请重新截图', true, false);
    setTimeout(cancel, 900);
    return;
  }
  mode = payload.mode;
  hint.textContent = mode === 'color' ? '移动鼠标取色，点击复制色值 · Esc 取消' : '拖动框选区域 · Esc 取消';
  if (mode === 'color') magnifier.hidden = false;
  const sourceDataUrl = payload.dataUrl;
  await new Promise<void>((resolve, reject) => {
    shot.onload = () => resolve();
    shot.onerror = () => reject(new Error('无法解码截图'));
    shot.src = sourceDataUrl;
  });
  await applyOverlays();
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
  window.focus();
}

buildSwatches();
bindToolbar();
installPointer();
installKeys();
window.addEventListener('resize', resize);
void initialize().catch((error) => setStatus(error instanceof Error ? error.message : String(error), true));
