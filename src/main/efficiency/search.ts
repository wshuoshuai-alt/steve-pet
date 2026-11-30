import { pinyin } from 'pinyin-pro';
import {
  EFFICIENCY_CATEGORY_LABELS,
  type BuiltinTool,
  type EfficiencyItem,
  type EfficiencySearchResult,
} from '../../shared/efficiency';

interface BuiltinEntry {
  tool: BuiltinTool;
  name: string;
  categoryLabel: string;
  detail: string;
  keywords: string;
}

export interface SearchPinyinOptions {
  pinyinFull: boolean;
  pinyinInitials: boolean;
}

const BUILTINS: BuiltinEntry[] = [
  { tool: 'boost', name: '一键加速', categoryLabel: '效率工具', detail: '清理史蒂夫缓存、整理工作集；系统级可结束占用高的进程', keywords: 'cpu 内存 清理 加速 卡顿 boost' },
  { tool: 'capture', name: '截图', categoryLabel: '效率工具', detail: '框选屏幕区域，复制到剪贴板', keywords: 'screenshot 截屏 截图' },
  { tool: 'ocr', name: '截图识字 OCR', categoryLabel: '效率工具', detail: '框选屏幕并识别其中的文字', keywords: 'ocr 文字 识别 截图识字' },
  { tool: 'color', name: '屏幕取色', categoryLabel: '效率工具', detail: '点击屏幕任意位置取出颜色值', keywords: '颜色 色值 取色器 color' },
  { tool: 'dashboard', name: '打开史蒂夫的小屋', categoryLabel: '效率工具', detail: '管理快捷项、搜索偏好与我的世界目录', keywords: 'dashboard 设置 管理 小屋' },
  { tool: 'clipboard', name: '剪贴板历史', categoryLabel: '效率工具', detail: '查看最近的复制内容与文本片段', keywords: 'clipboard 剪贴板 历史 片段' },
];

interface IndexedItem {
  item: EfficiencyItem;
  name: string;
  namePinyin: string;
  initials: string;
  target: string;
  note: string;
  category: string;
}

function normalize(value: string): string {
  return value.toLowerCase().replace(/[\s\-_·:：/\\()[\]{}<>《》"“”'‘’]+/g, '');
}

function pinyinForms(text: string): { full: string; initials: string } {
  try {
    const full = pinyin(text, { toneType: 'none', type: 'array', nonZh: 'consecutive' })
      .join('')
      .toLowerCase()
      .replace(/\s+/g, '');
    const initials = pinyin(text, { pattern: 'first', toneType: 'none', type: 'array', nonZh: 'consecutive' })
      .join('')
      .toLowerCase()
      .replace(/\s+/g, '');
    return { full: normalize(full), initials: normalize(initials) };
  } catch {
    return { full: '', initials: '' };
  }
}

function indexItem(item: EfficiencyItem): IndexedItem {
  const forms = pinyinForms(`${item.name} ${item.note ?? ''}`);
  return {
    item,
    name: normalize(item.name),
    namePinyin: forms.full,
    initials: forms.initials,
    target: normalize(item.target),
    note: normalize(item.note ?? ''),
    category: normalize(EFFICIENCY_CATEGORY_LABELS[item.category]),
  };
}

function builtinForms(entry: BuiltinEntry): { name: string; full: string; initials: string; keywords: string } {
  const forms = pinyinForms(entry.name);
  return {
    name: normalize(entry.name),
    full: forms.full,
    initials: forms.initials,
    keywords: normalize(`${entry.keywords} ${entry.detail}`),
  };
}

function scoreText(query: string, indexed: { name: string; full: string; initials: string; other: string }, options: SearchPinyinOptions): number {
  if (!query) return 0;
  if (indexed.name === query) return 120;
  if (indexed.name.startsWith(query)) return 90;
  if (indexed.name.includes(query)) return 65;
  if (options.pinyinFull && indexed.full.startsWith(query)) return 58;
  if (options.pinyinFull && indexed.full.includes(query)) return 45;
  if (options.pinyinInitials && indexed.initials.startsWith(query)) return 42;
  if (indexed.other.includes(query)) return 24;
  return 0;
}

function recencyBonus(item: EfficiencyItem): number {
  let bonus = Math.min(12, item.useCount * 2);
  if (item.lastUsedAt) {
    const ageHours = (Date.now() - Date.parse(item.lastUsedAt)) / 3_600_000;
    if (Number.isFinite(ageHours) && ageHours >= 0 && ageHours < 72) bonus += Math.max(0, 8 - ageHours / 9);
  }
  return bonus;
}

export function searchEfficiency(stateItems: EfficiencyItem[], query: string, options: boolean | SearchPinyinOptions = true, limit = 14): EfficiencySearchResult[] {
  const pinyinOptions: SearchPinyinOptions = typeof options === 'boolean'
    ? { pinyinFull: true, pinyinInitials: options }
    : options;
  const raw = query.trim();
  if (!raw) return [];
  const queryNormalized = normalize(raw);
  const tokens = raw.toLowerCase().split(/\s+/).filter(Boolean);
  const indexedItems = stateItems.map(indexItem);
  const scored: Array<{ score: number; result: EfficiencySearchResult }> = [];

  for (const entry of indexedItems) {
    const fields = [
      entry.name,
      ...(pinyinOptions.pinyinFull ? [entry.namePinyin] : []),
      ...(pinyinOptions.pinyinInitials ? [entry.initials] : []),
      entry.target,
      entry.note,
      entry.category,
    ];
    let score = scoreText(queryNormalized, {
      name: entry.name,
      full: entry.namePinyin,
      initials: entry.initials,
      other: `${entry.target} ${entry.note} ${entry.category}`,
    }, pinyinOptions);
    // 多词查询：不要求整串连续，每个词命中任一字段即可，再按词数给基础分。
    let tokenHits = 0;
    for (const token of tokens) {
      if (!fields.some((field) => field.includes(normalize(token)))) {
        tokenHits = 0;
        break;
      }
      tokenHits += 1;
    }
    if (!tokenHits) continue;
    if (!score) score = 20 + tokenHits * 8;
    if (!score) continue;
    const label = EFFICIENCY_CATEGORY_LABELS[entry.item.category];
    scored.push({
      score: score + recencyBonus(entry.item),
      result: {
        id: `item:${entry.item.id}`,
        itemId: entry.item.id,
        name: entry.item.name,
        category: entry.item.category,
        categoryLabel: label,
        detail: entry.item.note || (entry.item.category === 'mc-command' ? entry.item.target : entry.item.target),
        keywords: `${entry.item.name} ${entry.item.note ?? ''} ${entry.item.target}`,
        lastUsedAt: entry.item.lastUsedAt,
        useCount: entry.item.useCount,
      },
    });
  }

  for (const builtin of BUILTINS) {
    const forms = builtinForms(builtin);
    const fields = [
      forms.name,
      ...(pinyinOptions.pinyinFull ? [forms.full] : []),
      ...(pinyinOptions.pinyinInitials ? [forms.initials] : []),
      forms.keywords,
    ];
    let score = scoreText(queryNormalized, {
      name: forms.name,
      full: forms.full,
      initials: forms.initials,
      other: `${forms.keywords} ${builtin.categoryLabel}`,
    }, pinyinOptions);
    let tokenHits = 0;
    for (const token of tokens) {
      if (!fields.some((field) => field.includes(normalize(token)))) {
        tokenHits = 0;
        break;
      }
      tokenHits += 1;
    }
    if (!tokenHits) continue;
    if (!score) score = 18 + tokenHits * 8;
    scored.push({
      score,
      result: {
        id: `tool:${builtin.tool}`,
        builtin: builtin.tool,
        name: builtin.name,
        category: 'tool',
        categoryLabel: builtin.categoryLabel,
        detail: builtin.detail,
        keywords: `${builtin.name} ${builtin.keywords}`,
        useCount: 0,
      },
    });
  }

  return scored
    .sort((a, b) => b.score - a.score || (b.result.lastUsedAt ?? '').localeCompare(a.result.lastUsedAt ?? ''))
    .slice(0, Math.max(1, Math.min(30, limit)))
    .map(({ result }) => result);
}

export function defaultDockResults(items: EfficiencyItem[], limit = 8): EfficiencySearchResult[] {
  return items
    .slice()
    .sort((a, b) => {
      const pinned = Number(Boolean(b.lastUsedAt)) - Number(Boolean(a.lastUsedAt));
      if (pinned) return pinned;
      return (b.lastUsedAt ?? b.createdAt).localeCompare(a.lastUsedAt ?? a.createdAt);
    })
    .slice(0, Math.max(1, Math.min(20, limit)))
    .map((item) => ({
      id: `item:${item.id}`,
      itemId: item.id,
      name: item.name,
      category: item.category,
      categoryLabel: EFFICIENCY_CATEGORY_LABELS[item.category],
      detail: item.note || item.target,
      keywords: `${item.name} ${item.note ?? ''} ${item.target}`,
      lastUsedAt: item.lastUsedAt,
      useCount: item.useCount,
    }));
}
