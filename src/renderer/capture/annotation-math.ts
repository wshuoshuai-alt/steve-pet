export interface Point { x: number; y: number }
export interface Rect { x: number; y: number; w: number; h: number }

export type Annotation =
  | { type: 'pen'; points: Point[]; color: string; width: number }
  | { type: 'highlight'; points: Point[]; color: string; width: number }
  | { type: 'arrow'; x1: number; y1: number; x2: number; y2: number; color: string; width: number }
  | { type: 'rect'; x1: number; y1: number; x2: number; y2: number; color: string; width: number }
  | { type: 'ellipse'; x1: number; y1: number; x2: number; y2: number; color: string; width: number }
  | { type: 'mosaic'; x1: number; y1: number; x2: number; y2: number }
  | { type: 'text'; x: number; y: number; text: string; color: string; size: number };

type MeasureText = (text: string, size: number) => number;

export function normalizeRect(a: Point, b: Point): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
}

function strokeWidth(ann: Extract<Annotation, { width: number }>): number {
  const levels = ann.type === 'highlight' ? [10, 17, 25] : [2, 4, 7];
  return levels[Math.max(0, Math.min(2, ann.width - 1))] ?? 4;
}

function textBounds(ann: Extract<Annotation, { type: 'text' }>, measure?: MeasureText): Rect {
  const lines = ann.text.split('\n');
  let width = 0;
  for (const line of lines) {
    width = Math.max(width, measure ? measure(line, ann.size) : line.length * ann.size * 0.62);
  }
  return { x: ann.x, y: ann.y, w: width, h: lines.length * ann.size * 1.25 };
}

export function annotationBounds(ann: Annotation, measure?: MeasureText): Rect {
  if (ann.type === 'pen' || ann.type === 'highlight') {
    if (!ann.points.length) return { x: 0, y: 0, w: 0, h: 0 };
    let minX = ann.points[0]?.x ?? 0;
    let minY = ann.points[0]?.y ?? 0;
    let maxX = minX;
    let maxY = minY;
    for (const point of ann.points) {
      if (point.x < minX) minX = point.x;
      if (point.y < minY) minY = point.y;
      if (point.x > maxX) maxX = point.x;
      if (point.y > maxY) maxY = point.y;
    }
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  }
  if (ann.type === 'text') return textBounds(ann, measure);
  return normalizeRect({ x: ann.x1, y: ann.y1 }, { x: ann.x2, y: ann.y2 });
}

function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSquared));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function distanceToPolyline(p: Point, points: readonly Point[]): number {
  if (!points.length) return Infinity;
  if (points.length === 1) return Math.hypot(p.x - (points[0]?.x ?? 0), p.y - (points[0]?.y ?? 0));
  let best = Infinity;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    if (!a || !b) continue;
    best = Math.min(best, distanceToSegment(p, a, b));
  }
  return best;
}

function ellipsePoints(rect: Rect): Point[] {
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  const rx = Math.max(0.5, rect.w / 2);
  const ry = Math.max(0.5, rect.h / 2);
  const points: Point[] = [];
  const steps = 64;
  for (let i = 0; i <= steps; i += 1) {
    const angle = (i / steps) * Math.PI * 2;
    points.push({ x: cx + Math.cos(angle) * rx, y: cy + Math.sin(angle) * ry });
  }
  return points;
}

function insideRect(rect: Rect, p: Point, grow: number): boolean {
  return p.x >= rect.x - grow && p.x <= rect.x + rect.w + grow
    && p.y >= rect.y - grow && p.y <= rect.y + rect.h + grow;
}

/**
 * 判断点是否命中某条标注：
 * - 画笔/高亮/箭头/矩形/椭圆按笔画本身命中，不把空心矩形内部全算命中，避免挡住框内继续作画；
 * - 马赛克和文字按整个块命中。
 */
export function hitAnnotation(ann: Annotation, point: Point, tolerance = 8, measure?: MeasureText): boolean {
  if (ann.type === 'pen' || ann.type === 'highlight') {
    const stroke = strokeWidth(ann);
    return distanceToPolyline(point, ann.points) <= Math.max(tolerance, stroke * 0.5 + 4);
  }
  if (ann.type === 'mosaic') {
    return insideRect(normalizeRect({ x: ann.x1, y: ann.y1 }, { x: ann.x2, y: ann.y2 }), point, tolerance);
  }
  if (ann.type === 'text') {
    return insideRect(textBounds(ann, measure), point, 4);
  }
  const stroke = strokeWidth(ann);
  if (ann.type === 'arrow') {
    return distanceToSegment(point, { x: ann.x1, y: ann.y1 }, { x: ann.x2, y: ann.y2 }) <= Math.max(tolerance, stroke + 6);
  }
  const rect = normalizeRect({ x: ann.x1, y: ann.y1 }, { x: ann.x2, y: ann.y2 });
  const tol = Math.max(tolerance, stroke + 6);
  if (ann.type === 'rect') {
    const corners = [
      { x: rect.x, y: rect.y },
      { x: rect.x + rect.w, y: rect.y },
      { x: rect.x + rect.w, y: rect.y + rect.h },
      { x: rect.x, y: rect.y + rect.h },
      { x: rect.x, y: rect.y },
    ];
    return distanceToPolyline(point, corners) <= tol;
  }
  return distanceToPolyline(point, ellipsePoints(rect)) <= tol;
}

/** 返回最上层命中标注的下标（数组末尾最靠上）；没命中返回 -1。 */
export function hitAnnotationIndex(
  annotations: readonly Annotation[],
  point: Point,
  tolerance = 8,
  measure?: MeasureText,
): number {
  for (let i = annotations.length - 1; i >= 0; i -= 1) {
    const ann = annotations[i];
    if (ann && hitAnnotation(ann, point, tolerance, measure)) return i;
  }
  return -1;
}

/** 平移整条标注（返回新对象，不修改原对象，方便撤销和拖动起点还原）。 */
export function translateAnnotation(ann: Annotation, dx: number, dy: number): Annotation {
  if (ann.type === 'pen' || ann.type === 'highlight') {
    return { ...ann, points: ann.points.map((point) => ({ x: point.x + dx, y: point.y + dy })) };
  }
  if (ann.type === 'text') {
    return { ...ann, x: ann.x + dx, y: ann.y + dy };
  }
  return { ...ann, x1: ann.x1 + dx, y1: ann.y1 + dy, x2: ann.x2 + dx, y2: ann.y2 + dy };
}