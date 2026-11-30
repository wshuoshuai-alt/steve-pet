import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Anniversary, AnniversaryCycleUnit, LunarDateParts } from '../shared/contracts';
import { parseAnniversaryDate, anniversaryDateKey } from '../shared/anniversary';
import { isValidLunarDate, lunarToSolar } from '../shared/lunar';
import { atomicWriteJson, readValidatedJson } from './persistence';

interface PersistedAnniversaries {
  version: number;
  items: Anniversary[];
}

const MAX_ITEMS = 60;
const PHOTO_PATTERN = /^anniversary-photos\/[a-zA-Z0-9-]+\.(?:jpg|jpeg|png)$/;

function isInt(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

function isUnit(value: unknown): value is AnniversaryCycleUnit {
  return value === 'year' || value === 'quarter' || value === 'month' || value === 'week' || value === 'day';
}

function daysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

function legacyStartDate(record: Record<string, unknown>): string | undefined {
  const month = isInt(record.month, 1, 12) ? record.month : undefined;
  const day = isInt(record.day, 1, 31) ? record.day : undefined;
  if (!month || !day) return undefined;
  const year = isInt(record.year, 1900, 2100) ? record.year : new Date().getFullYear();
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(Math.min(day, daysInMonth(year, month))).padStart(2, '0')}`;
}

function cleanPhotoFile(value: unknown): string | undefined {
  return typeof value === 'string' && PHOTO_PATTERN.test(value) ? value : undefined;
}

function cleanItem(value: unknown): Anniversary | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  const title = typeof record.title === 'string' ? record.title.trim().slice(0, 32) : '';
  if (!title) return undefined;
  const legacyDate = legacyStartDate(record);
  const rawStart = typeof record.startDate === 'string' && parseAnniversaryDate(record.startDate)
    ? record.startDate
    : legacyDate;
  if (!rawStart) return undefined;
  const start = parseAnniversaryDate(rawStart);
  if (!start) return undefined;
  const id = typeof record.id === 'string' && record.id.length <= 80 ? record.id : randomUUID();
  const cycleUnit: AnniversaryCycleUnit = isUnit(record.cycleUnit) ? record.cycleUnit : 'year';
  const cycleEvery = isInt(record.cycleEvery, 1, 99) ? record.cycleEvery : 1;
  const note = typeof record.note === 'string' && record.note.trim() ? record.note.trim().slice(0, 80) : undefined;
  const photoFile = cleanPhotoFile(record.photoFile);

  let lunar: LunarDateParts | undefined;
  const rawLunar = record.lunar && typeof record.lunar === 'object' ? record.lunar as Record<string, unknown> : undefined;
  if (rawLunar) {
    const candidate: LunarDateParts = {
      year: Number(rawLunar.year),
      month: Number(rawLunar.month),
      day: Number(rawLunar.day),
      leap: Boolean(rawLunar.leap),
    };
    if (isValidLunarDate(candidate)) lunar = candidate;
  }
  const calendar: 'solar' | 'lunar' = record.calendar === 'lunar' && lunar ? 'lunar' : 'solar';
  const lunarSolar = calendar === 'lunar' && lunar ? lunarToSolar(lunar) : undefined;
  const startDate = lunarSolar ? anniversaryDateKey(lunarSolar) : anniversaryDateKey(start);

  let lastRemindedKey = typeof record.lastRemindedKey === 'string' ? record.lastRemindedKey.slice(0, 80) : undefined;
  // v1 只记到年份：如果旧记录正好是年周期，转成具体日期，避免升级当天重复弹一次。
  if (lastRemindedKey && /:(\d{4})$/.test(lastRemindedKey) && record.month && record.day && record.year) {
    const year = Number(lastRemindedKey.split(':').pop());
    const month = Number(record.month);
    const day = Math.min(Number(record.day), daysInMonth(year, month));
    lastRemindedKey = `${id}:${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  return {
    id,
    title,
    startDate,
    cycleUnit,
    cycleEvery,
    calendar,
    ...(lunar ? { lunar } : {}),
    ...(note ? { note } : {}),
    ...(photoFile ? { photoFile } : {}),
    ...(lastRemindedKey ? { lastRemindedKey } : {}),
  };
}

export function parseAnniversaries(value: unknown): Anniversary[] {
  const raw = value && typeof value === 'object' && Array.isArray((value as Record<string, unknown>).items)
    ? (value as Record<string, unknown>).items
    : Array.isArray(value) ? value : [];
  const seen = new Set<string>();
  const items: Anniversary[] = [];
  for (const entry of raw as unknown[]) {
    const item = cleanItem(entry);
    if (!item || seen.has(item.id)) continue;
    seen.add(item.id);
    items.push(item);
  }
  return items.slice(-MAX_ITEMS);
}

export function anniversaryFilePath(userData: string): string {
  return path.join(userData, 'anniversaries.json');
}

export class AnniversaryStore {
  private items: Anniversary[] = [];

  constructor(private readonly filePath: string, private readonly onChange?: () => void) {}

  async load(): Promise<void> {
    this.items = await readValidatedJson<Anniversary[]>(this.filePath, [], parseAnniversaries);
  }

  list(): Anniversary[] {
    return this.items.map((item) => ({ ...item }));
  }

  find(id: string): Anniversary | undefined {
    const item = this.items.find((entry) => entry.id === id);
    return item ? { ...item } : undefined;
  }

  async add(input: {
    title: string;
    startDate: string;
    cycleUnit: AnniversaryCycleUnit;
    cycleEvery: number;
    note?: string;
    calendar?: 'solar' | 'lunar';
    lunar?: LunarDateParts;
  }): Promise<Anniversary[]> {
    const item = cleanItem({ ...input, id: randomUUID() });
    if (!item) return this.list();
    this.items = [...this.items, item].slice(-MAX_ITEMS);
    await this.persist();
    this.onChange?.();
    return this.list();
  }

  async update(id: string, input: {
    title: string;
    startDate: string;
    cycleUnit: AnniversaryCycleUnit;
    cycleEvery: number;
    note?: string;
    calendar?: 'solar' | 'lunar';
    lunar?: LunarDateParts;
  }): Promise<Anniversary[]> {
    const current = this.items.find((item) => item.id === id);
    if (!current) return this.list();
    const updated = cleanItem({ ...current, ...input, id });
    if (!updated) return this.list();
    this.items = this.items.map((item) => (item.id === id ? updated : item));
    await this.persist();
    this.onChange?.();
    return this.list();
  }

  async setPhoto(id: string, photoFile: string | undefined): Promise<Anniversary[]> {
    const item = this.items.find((entry) => entry.id === id);
    if (!item) return this.list();
    if (photoFile) item.photoFile = photoFile;
    else delete item.photoFile;
    await this.persist();
    this.onChange?.();
    return this.list();
  }

  async remove(id: string): Promise<Anniversary[]> {
    this.items = this.items.filter((item) => item.id !== id);
    await this.persist();
    this.onChange?.();
    return this.list();
  }

  async markReminded(id: string, key: string): Promise<void> {
    const item = this.items.find((entry) => entry.id === id);
    if (!item) return;
    item.lastRemindedKey = key;
    await this.persist();
    this.onChange?.();
  }

  private async persist(): Promise<void> {
    const payload: PersistedAnniversaries = { version: 2, items: this.items.map((item) => ({ ...item })) };
    await atomicWriteJson(this.filePath, payload);
  }
}
