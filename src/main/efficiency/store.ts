import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import {
  assertEfficiencyItemInput,
  normalizeEfficiencyItemInput,
  type ClipboardEntry,
  type EfficiencyCategory,
  type EfficiencyItem,
  type EfficiencyItemInput,
  type EfficiencyState,
  type MinecraftDirectory,
} from '../../shared/efficiency';
import { atomicWriteJson } from '../persistence';

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function validIso(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

function parseItems(value: unknown): EfficiencyItem[] {
  if (!Array.isArray(value)) return [];
  const items: EfficiencyItem[] = [];
  for (const entry of value.slice(0, 400)) {
    if (!isRecord(entry)) continue;
    try {
      // 旧的“本地网页”分类已并入“文件”，读档时迁移，路径保持不变。
      const migrated = entry.category === 'html' ? { ...entry, category: 'file' } : entry;
      assertEfficiencyItemInput(migrated);
      const id = migrated.id;
      if (typeof id !== 'string' || !/^[a-f0-9-]{20,40}$/i.test(id)) continue;
      items.push({
        ...normalizeEfficiencyItemInput(migrated),
        id,
        createdAt: validIso(migrated.createdAt) ? migrated.createdAt : new Date().toISOString(),
        updatedAt: validIso(migrated.updatedAt) ? migrated.updatedAt : new Date().toISOString(),
        lastUsedAt: validIso(migrated.lastUsedAt) ? migrated.lastUsedAt : undefined,
        useCount: typeof migrated.useCount === 'number' && Number.isFinite(migrated.useCount) && migrated.useCount >= 0
          ? Math.floor(migrated.useCount) : 0,
      });
    } catch { /* 单条损坏不拖垮整份清单 */ }
  }
  return items;
}

function parseClipboard(value: unknown): ClipboardEntry[] {
  if (!Array.isArray(value)) return [];
  const entries: ClipboardEntry[] = [];
  for (const entry of value.slice(0, 200)) {
    if (!isRecord(entry)) continue;
    const text = entry.text;
    if (typeof text !== 'string' || !text.trim() || text.length > 30_000) continue;
    const kind = entry.kind === 'snippet' ? 'snippet' : 'clip';
    entries.push({
      id: typeof entry.id === 'string' && entry.id.length <= 60 ? entry.id : randomUUID(),
      text,
      kind,
      createdAt: validIso(entry.createdAt) ? entry.createdAt : new Date().toISOString(),
      updatedAt: validIso(entry.updatedAt) ? entry.updatedAt : new Date().toISOString(),
      pinned: Boolean(entry.pinned),
    });
  }
  return entries;
}

function parseMinecraftDirs(value: unknown): MinecraftDirectory[] {
  if (!Array.isArray(value)) return [];
  const dirs: MinecraftDirectory[] = [];
  for (const entry of value.slice(0, 40)) {
    if (!isRecord(entry)) continue;
    const name = entry.name;
    const dirPath = entry.path;
    if (typeof name !== 'string' || !name.trim() || name.length > 50) continue;
    if (typeof dirPath !== 'string' || !dirPath.trim() || dirPath.length > 4096) continue;
    dirs.push({
      id: typeof entry.id === 'string' && entry.id.length <= 60 ? entry.id : randomUUID(),
      name: name.trim(),
      path: dirPath.trim(),
      kind: entry.kind === 'launcher' ? 'launcher' : 'game',
    });
  }
  return dirs;
}

export class EfficiencyStore {
  private items: EfficiencyItem[] = [];
  private clipboardEntries: ClipboardEntry[] = [];
  private minecraftDirs: MinecraftDirectory[] = [];
  private loaded = false;

  constructor(private readonly root: string) {}

  private file(name: string): string { return path.join(this.root, name); }
  private htmlDir(): string { return path.join(this.root, 'html'); }

  async load(): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;
    await mkdir(this.htmlDir(), { recursive: true }).catch(() => undefined);
    for (const [name, assign] of [
      ['items.json', (value: unknown) => { this.items = parseItems(value); }],
      ['clipboard.json', (value: unknown) => { this.clipboardEntries = parseClipboard(value); }],
      ['minecraft.json', (value: unknown) => { this.minecraftDirs = parseMinecraftDirs(value); }],
    ] as const) {
      try { assign(JSON.parse(await readFile(this.file(name), 'utf8'))); }
      catch { /* 首启或文件损坏时用空集合 */ }
    }
  }

  state(): EfficiencyState {
    return {
      items: this.items.map((item) => ({
        ...item,
        args: item.args ? [...item.args] : undefined,
        fields: item.fields ? item.fields.map((field) => ({ ...field })) : undefined,
      })),
      clipboard: this.clipboardEntries.map((entry) => ({ ...entry })),
      minecraftDirs: this.minecraftDirs.map((dir) => ({ ...dir })),
    };
  }

  item(id: string): EfficiencyItem | undefined {
    return this.items.find((item) => item.id === id);
  }

  async addItem(input: EfficiencyItemInput): Promise<EfficiencyItem> {
    assertEfficiencyItemInput(input);
    const clean = normalizeEfficiencyItemInput(input);
    const now = new Date().toISOString();
    const item: EfficiencyItem = {
      ...clean,
      id: randomUUID(),
      createdAt: now,
      updatedAt: now,
      useCount: 0,
    };
    this.items.unshift(item);
    if (this.items.length > 400) this.items.length = 400;
    await this.persistItems();
    return item;
  }

  async updateItem(id: string, input: EfficiencyItemInput): Promise<EfficiencyItem> {
    assertEfficiencyItemInput(input);
    const index = this.items.findIndex((item) => item.id === id);
    if (index < 0) throw new Error('快捷项不存在');
    const clean = normalizeEfficiencyItemInput(input);
    const existing = this.items[index];
    if (!existing) throw new Error('快捷项不存在');
    const updated: EfficiencyItem = {
      ...existing,
      ...clean,
      updatedAt: new Date().toISOString(),
    };
    this.items[index] = updated;
    await this.persistItems();
    return updated;
  }

  async removeItem(id: string): Promise<boolean> {
    const index = this.items.findIndex((item) => item.id === id);
    if (index < 0) return false;
    this.items.splice(index, 1);
    // 只移除这条快捷记录，磁盘上的文件（包括导入的本地 HTML）原样保留。
    await this.persistItems();
    return true;
  }

  async touchItem(id: string): Promise<void> {
    const item = this.items.find((entry) => entry.id === id);
    if (!item) return;
    item.useCount += 1;
    item.lastUsedAt = new Date().toISOString();
    await this.persistItems();
  }

  /** 记住这次填的字段值，下次打开面板就是这些数。 */
  async rememberFieldValues(id: string, values: Record<string, string>): Promise<void> {
    const item = this.items.find((entry) => entry.id === id);
    if (!item?.fields?.length) return;
    let changed = false;
    const next = item.fields.map((field) => {
      const value = values[field.name];
      if (value === undefined || value === field.value) return field;
      changed = true;
      return { ...field, value: value.slice(0, 200) };
    });
    if (!changed) return;
    item.fields = next;
    item.updatedAt = new Date().toISOString();
    await this.persistItems();
  }

  async importHtml(sourcePath: string, name?: string): Promise<EfficiencyItem> {
    const sourceStat = await stat(sourcePath);
    if (!sourceStat.isFile()) throw new Error('请选择一个 HTML 文件');
    if (!/\.(html?|xhtml)$/i.test(sourcePath)) throw new Error('只支持 .html / .htm 文件');
    if (sourceStat.size > 8 * 1024 * 1024) throw new Error('HTML 文件不能超过 8 MB');
    const id = randomUUID();
    const destination = path.join(this.htmlDir(), `${id}.html`);
    await copyFile(sourcePath, destination);
    return this.addItem({
      name: name?.trim() || path.basename(sourcePath, path.extname(sourcePath)),
      category: 'file',
      target: destination,
      note: `本地 HTML：${path.basename(sourcePath)}`,
    });
  }

  async addMinecraftDirectory(input: { name: string; path: string; kind: 'game' | 'launcher' }): Promise<MinecraftDirectory> {
    const name = input.name.trim();
    const dirPath = input.path.trim();
    if (!name || name.length > 50 || !dirPath || dirPath.length > 4096) throw new Error('目录名称或路径无效');
    const info = await stat(dirPath);
    if (input.kind === 'game' && !info.isDirectory()) throw new Error('游戏目录必须是文件夹');
    if (input.kind === 'launcher' && !info.isFile()) throw new Error('启动器路径必须是文件');
    if (this.minecraftDirs.some((dir) => dir.path.toLowerCase() === dirPath.toLowerCase())) throw new Error('这个目录已经添加过了');
    const dir: MinecraftDirectory = { id: randomUUID(), name, path: dirPath, kind: input.kind };
    this.minecraftDirs.push(dir);
    await this.persistMinecraft();
    return dir;
  }

  async removeMinecraftDirectory(id: string): Promise<boolean> {
    const index = this.minecraftDirs.findIndex((dir) => dir.id === id);
    if (index < 0) return false;
    this.minecraftDirs.splice(index, 1);
    await this.persistMinecraft();
    return true;
  }

  itemForMinecraftDir(dir: MinecraftDirectory): EfficiencyItemInput {
    return {
      name: dir.kind === 'launcher' ? `启动器 · ${dir.name}` : `MC 目录 · ${dir.name}`,
      category: dir.kind === 'launcher' ? 'launch' : 'mc-dir',
      target: dir.path,
      note: dir.kind === 'launcher' ? 'Minecraft 启动器' : 'Minecraft 游戏目录',
    };
  }

  addClipboard(text: string): ClipboardEntry | undefined {
    const clean = text.replace(/\r\n/g, '\n').trim();
    if (!clean || clean.length > 30_000) return undefined;
    const newest = this.clipboardEntries.find((entry) => !entry.pinned);
    if (newest && newest.text === clean && Date.now() - Date.parse(newest.updatedAt) < 120_000) return undefined;
    const duplicate = this.clipboardEntries.find((entry) => entry.text === clean);
    const now = new Date().toISOString();
    if (duplicate) {
      duplicate.updatedAt = now;
      duplicate.createdAt = now;
      this.clipboardEntries = [duplicate, ...this.clipboardEntries.filter((entry) => entry.id !== duplicate.id)];
      void this.persistClipboard();
      return duplicate;
    }
    const entry: ClipboardEntry = {
      id: randomUUID(), text: clean, kind: 'clip', createdAt: now, updatedAt: now, pinned: false,
    };
    this.clipboardEntries.unshift(entry);
    const unpinned = this.clipboardEntries.filter((item) => !item.pinned);
    if (unpinned.length > 40) {
      const removeIds = new Set(unpinned.slice(40).map((item) => item.id));
      this.clipboardEntries = this.clipboardEntries.filter((item) => !removeIds.has(item.id));
    }
    void this.persistClipboard();
    return entry;
  }

  addSnippet(text: string, pinned = true): ClipboardEntry {
    const clean = text.trim();
    if (!clean || clean.length > 30_000) throw new Error('文本片段为空或过长');
    const now = new Date().toISOString();
    const entry: ClipboardEntry = {
      id: randomUUID(), text: clean, kind: 'snippet', createdAt: now, updatedAt: now, pinned,
    };
    this.clipboardEntries.unshift(entry);
    if (this.clipboardEntries.length > 120) this.clipboardEntries.length = 120;
    void this.persistClipboard();
    return entry;
  }

  toggleClipboardPin(id: string): ClipboardEntry | undefined {
    const entry = this.clipboardEntries.find((item) => item.id === id);
    if (!entry) return undefined;
    entry.pinned = !entry.pinned;
    entry.updatedAt = new Date().toISOString();
    void this.persistClipboard();
    return { ...entry };
  }

  removeClipboard(id: string): boolean {
    const index = this.clipboardEntries.findIndex((item) => item.id === id);
    if (index < 0) return false;
    this.clipboardEntries.splice(index, 1);
    void this.persistClipboard();
    return true;
  }

  clearClipboard(includePinned = false): number {
    const before = this.clipboardEntries.length;
    this.clipboardEntries = includePinned ? [] : this.clipboardEntries.filter((entry) => entry.pinned);
    void this.persistClipboard();
    return before - this.clipboardEntries.length;
  }

  async persistAll(): Promise<void> {
    await Promise.all([this.persistItems(), this.persistClipboard(), this.persistMinecraft()]);
  }

  private persistItems(): Promise<void> { return atomicWriteJson(this.file('items.json'), this.items); }
  private persistClipboard(): Promise<void> { return atomicWriteJson(this.file('clipboard.json'), this.clipboardEntries); }
  private persistMinecraft(): Promise<void> { return atomicWriteJson(this.file('minecraft.json'), this.minecraftDirs); }
}

export function efficiencyRoot(userDataPath: string): string {
  return path.join(userDataPath, 'efficiency');
}

export function categoryOfFile(filePath: string): EfficiencyCategory {
  return /\.(exe|lnk|bat|cmd|com)$/i.test(filePath) ? 'launch' : 'file';
}
