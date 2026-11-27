// 喂食一次到底该喂几份：差多少饥饿吃多少份；饿满但没好利索就补一份；都满就一口不吃。
// 背包里能吃的排成队按顺序吃；不够一顿就全吃了（喂多少算多少，剩多少饿着）。
import { PET_BITE_HUNGER, PET_MAX_HUNGER } from './pet-stats';

export interface FeedStockEntry { id: string; count: number }
export interface FeedBite { id: string; count: number }

/** 这一顿要吃几份（按饥饿/血量算）。 */
export function bitesToFill(hunger: number, health: number, maxHealth: number): number {
  const hungerGap = Math.max(0, PET_MAX_HUNGER - Math.max(0, hunger));
  const forHunger = hungerGap > 0 ? Math.ceil(hungerGap / PET_BITE_HUNGER) : 0;
  const forHealth = health < maxHealth ? 1 : 0;
  return Math.max(forHunger, forHealth);
}

export interface FeedPlan {
  /** 想喂几份（够饱的份数）。 */
  needed: number;
  /** 背包里的食物够不够这一顿。 */
  short: boolean;
  /** 实际要吃的份数，按 food 表顺序分配到具体物品。 */
  eat: FeedBite[];
}

export function planFeed(
  stock: readonly FeedStockEntry[],
  hunger: number,
  health: number,
  maxHealth: number,
): FeedPlan {
  const needed = bitesToFill(hunger, health, maxHealth);
  const available = stock.reduce((sum, entry) => sum + Math.max(0, Math.floor(entry.count)), 0);
  const short = needed > available;
  if (needed === 0) return { needed: 0, short: false, eat: [] };
  let remaining = Math.min(needed, available);
  const eat: FeedBite[] = [];
  for (const entry of stock) {
    if (remaining <= 0) break;
    const take = Math.min(Math.max(0, Math.floor(entry.count)), remaining);
    if (take <= 0) continue;
    eat.push({ id: entry.id, count: take });
    remaining -= take;
  }
  return { needed, short, eat };
}
