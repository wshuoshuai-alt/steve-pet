import { BrowserWindow, Menu, screen } from 'electron';
import { readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Rect } from '../shared/drag';
import { isBlockKind, blockMarkup, pickKind, type BlockKind } from './block-textures';

export type { BlockKind } from './block-textures';

export interface PersistedBlock {
  id: string;
  x: number;
  y: number;
  size: number;
  kind: BlockKind;
}

const MAX_BLOCKS = 80;
const DEFAULT_SIZE = 64;

function clampInt(value: unknown, min: number, max: number): number {
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric)) throw new TypeError('Invalid block coordinate');
  return Math.max(min, Math.min(max, Math.round(numeric)));
}

function parseBlocks(value: unknown): PersistedBlock[] {
  if (!Array.isArray(value)) throw new TypeError('Invalid blocks payload');
  const parsed: PersistedBlock[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    if (typeof record.id !== 'string' || record.id.length < 8) continue;
    parsed.push({
      id: record.id.slice(0, 64),
      x: clampInt(record.x, -10000, 10000),
      y: clampInt(record.y, -10000, 10000),
      size: clampInt(record.size, 40, 96),
      kind: isBlockKind(record.kind) ? record.kind : 'grass',
    });
  }
  return parsed.slice(-MAX_BLOCKS);
}

export class BlockWorld {
  private blocks: PersistedBlock[] = [];
  private windows = new Map<string, BrowserWindow>();

  constructor(private readonly file: string, private readonly onChanged?: () => void) {}

  async restore(): Promise<number> {
    try {
      const raw = await readFile(this.file, 'utf8');
      this.blocks = parseBlocks(JSON.parse(raw));
    } catch {
      this.blocks = [];
    }
    for (const block of this.blocks) this.createWindow(block);
    return this.blocks.length;
  }

  list(): PersistedBlock[] {
    return [...this.blocks];
  }

  count(): number {
    return this.blocks.length;
  }

  /** 在桌宠脚下随机偏移处搭一块方块；坐标是屏幕绝对坐标，之后拖动桌宠不会带走它。 */
  placeAtFeet(petBounds: Rect, size = DEFAULT_SIZE): PersistedBlock | undefined {
    const area = screen.getDisplayMatching(petBounds).workArea;
    const jitterRange = Math.min(56, Math.round(petBounds.width * 0.4));
    const blockSize = size;
    let x = 0;
    let y = 0;
    // 随机取点，但不要正好压住已有方块（压住就整块看不见了），最多重试 12 次。
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const jitter = Math.round((Math.random() * 2 - 1) * jitterRange);
      x = Math.max(area.x, Math.min(area.x + area.width - blockSize,
        Math.round(petBounds.x + petBounds.width / 2 - blockSize / 2 + jitter)));
      y = Math.max(area.y, Math.min(area.y + area.height - blockSize,
        Math.round(petBounds.y + petBounds.height - blockSize + 8)));
      const overlaps = this.blocks.some((block) => Math.abs(block.x - x) < blockSize - 6 && Math.abs(block.y - y) < blockSize - 6);
      if (!overlaps) break;
      if (attempt === 11) x += blockSize; // 兜底：实在挤满就往右挪一格
    }
    const block: PersistedBlock = { id: randomUUID(), x, y, size: blockSize, kind: pickKind() };
    this.blocks.push(block);
    this.createWindow(block);
    while (this.blocks.length > MAX_BLOCKS) {
      const oldest = this.blocks.shift();
      if (oldest) this.destroyWindow(oldest.id);
    }
    void this.persist();
    this.onChanged?.();
    return block;
  }

  /** 史蒂夫挖矿：优先挖离他最近的那块（在够得着的范围内），返回被挖掉的方块。 */
  mineNearest(petBounds: Rect): PersistedBlock | undefined {
    if (!this.blocks.length) return undefined;
    const petCenter = { x: petBounds.x + petBounds.width / 2, y: petBounds.y + petBounds.height };
    let best: PersistedBlock | undefined;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const block of this.blocks) {
      const center = { x: block.x + block.size / 2, y: block.y + block.size };
      const distance = Math.hypot(center.x - petCenter.x, center.y - petCenter.y);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = block;
      }
    }
    const reach = Math.max(180, petBounds.width * 1.4);
    if (!best || bestDistance > reach) return undefined;
    this.remove(best.id);
    return best;
  }

  remove(id: string): boolean {
    const index = this.blocks.findIndex((block) => block.id === id);
    if (index < 0) return false;
    this.blocks.splice(index, 1);
    this.destroyWindow(id);
    void this.persist();
    this.onChanged?.();
    return true;
  }

  destroyAll(): void {
    for (const block of this.blocks) this.destroyWindow(block.id);
  }

  private destroyWindow(id: string): void {
    const window = this.windows.get(id);
    this.windows.delete(id);
    if (window && !window.isDestroyed()) window.destroy();
  }

  private createWindow(block: PersistedBlock): void {
    if (this.windows.has(block.id)) return;
    const window = new BrowserWindow({
      x: block.x,
      y: block.y,
      width: block.size,
      height: block.size,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      hasShadow: false,
      // 右键菜单需要窗口能被激活才能真正弹出并正常关闭，所以这里允许聚焦；
      // 用 showInactive 创建，平时不会主动抢走用户正在打字的焦点。
      focusable: true,
      show: false,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        devTools: false,
      },
    });
    window.setAlwaysOnTop(true, 'floating');
    window.webContents.on('context-menu', () => {
      const menu = Menu.buildFromTemplate([
        { label: '⛏️ 挖掉这个方块', click: () => { this.remove(block.id); } },
      ]);
      menu.popup({ window });
    });
    window.once('ready-to-show', () => {
      if (!window.isDestroyed()) window.showInactive();
    });
    window.on('closed', () => { this.windows.delete(block.id); });
    const html = blockMarkup(block.kind, block.id);
    void window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    this.windows.set(block.id, window);
  }

  private async persist(): Promise<void> {
    const payload = JSON.stringify(this.blocks, null, 2);
    const temporary = `${this.file}.tmp`;
    try {
      await writeFile(temporary, payload, 'utf8');
      await rename(temporary, this.file);
    } catch {
      await writeFile(this.file, payload, 'utf8').catch(() => {});
    }
  }
}

export function blockFilePath(base: string): string {
  return path.join(base, 'blocks.json');
}
