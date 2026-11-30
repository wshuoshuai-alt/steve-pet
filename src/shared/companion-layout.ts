import type { CompanionCardLayout } from './contracts';

export const COMPANION_CARD_IDS = ['countdown', 'alarm', 'anniversary', 'achievement'] as const;

/** 陪伴页默认三段式：倒计时整行 → 闹钟/成就并排 → 纪念日整行，避免短视频卡把右栏拉空。 */
export function defaultCompanionLayout(): CompanionCardLayout[] {
  return [
    { id: 'countdown', visible: true, width: 'full' },
    { id: 'alarm', visible: true, width: 'half' },
    { id: 'achievement', visible: true, width: 'half' },
    { id: 'anniversary', visible: true, width: 'full' },
  ];
}

/** 只接受已知卡片 ID、布尔显隐和 half/full；缺项补默认，重复和未知项丢弃。 */
export function normalizeCompanionLayout(value: unknown): CompanionCardLayout[] {
  const fallback = defaultCompanionLayout();
  if (!Array.isArray(value)) return fallback;
  const seen = new Set<string>();
  const out: CompanionCardLayout[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue;
    const id = (raw as { id?: unknown }).id;
    if (typeof id !== 'string' || !COMPANION_CARD_IDS.includes(id as CompanionCardLayout['id']) || seen.has(id)) continue;
    seen.add(id);
    const visible = (raw as { visible?: unknown }).visible;
    const width = (raw as { width?: unknown }).width;
    out.push({
      id: id as CompanionCardLayout['id'],
      visible: visible === undefined ? true : visible === true,
      width: width === 'full' ? 'full' : 'half',
    });
  }
  for (const card of fallback) if (!seen.has(card.id)) out.push(card);
  // 配置损坏或旧数据把四张卡都关了：至少让第一张回来，避免整页空白。
  if (out.length > 0 && out.every((card) => !card.visible)) {
    const first = out[0];
    if (first) first.visible = true;
  }
  return out;
}
