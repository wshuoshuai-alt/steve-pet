import type { CompanionCardLayout } from './contracts';

export const COMPANION_CARD_IDS = ['countdown', 'alarm', 'anniversary', 'achievement'] as const;

/** 陪伴页固定 2×2 Bento：第一行 倒计时｜闹钟，第二行 纪念日｜成就。 */
export function defaultCompanionLayout(): CompanionCardLayout[] {
  return [
    { id: 'countdown', visible: true, width: 'half' },
    { id: 'alarm', visible: true, width: 'half' },
    { id: 'anniversary', visible: true, width: 'half' },
    { id: 'achievement', visible: true, width: 'half' },
  ];
}

/**
 * 只保留显隐设置；顺序与宽度统一收口到 2×2 等宽布局。
 * 旧配置里的 full/half 宽度和旧顺序自动迁移，不破坏用户之前隐藏的卡片。
 */
export function normalizeCompanionLayout(value: unknown): CompanionCardLayout[] {
  const defaults = defaultCompanionLayout();
  if (!Array.isArray(value)) return defaults;
  const visibleById = new Map<string, boolean>();
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue;
    const id = (raw as { id?: unknown }).id;
    if (typeof id !== 'string' || !COMPANION_CARD_IDS.includes(id as CompanionCardLayout['id'])) continue;
    if (visibleById.has(id)) continue;
    const visible = (raw as { visible?: unknown }).visible;
    visibleById.set(id, visible === undefined ? true : visible === true);
  }
  const out = defaults.map((card) => ({
    id: card.id,
    visible: visibleById.has(card.id) ? visibleById.get(card.id) === true : true,
    width: 'half' as const,
  }));
  // 配置损坏或旧数据把四张卡都关了：至少让倒计时回来，避免整页空白。
  if (out.every((card) => !card.visible)) out[0]!.visible = true;
  return out;
}