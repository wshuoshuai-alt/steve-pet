import { normalizeCompanionLayout } from '../../shared/companion-layout';
import type { CompanionCardId, CompanionCardLayout, Settings } from '../../shared/contracts';

function cardElement(id: CompanionCardId): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-companion-card="${id}"]`);
}

/** 只负责把已保存的排版落到 DOM；排版编辑台已经移除。 */
export function applyCompanionLayout(value: unknown): void {
  const layout: CompanionCardLayout[] = normalizeCompanionLayout(value);
  const grid = document.querySelector<HTMLElement>('.companion-grid');
  if (!grid) return;
  for (const card of layout) {
    const el = cardElement(card.id);
    if (!el) continue;
    el.dataset.companionWidth = card.width;
    el.hidden = !card.visible;
    grid.append(el);
  }
}

export function applyCompanionSettings(settings: Pick<Settings, 'companionLayout'>): void {
  applyCompanionLayout(settings.companionLayout);
}
