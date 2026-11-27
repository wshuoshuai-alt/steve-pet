// 8 个工作方块的动作、手持道具与粒子。主进程只需要按 blockId 查表。
import { BLOCK_BY_ID, type WorkBlockKind } from '../shared/mc-catalog';

export interface WorkSpec {
  kind: WorkBlockKind;
  label: string;
  /** renderer 的 3D 循环状态 id */
  visual: string;
  /** 临时手持的原版物品 id */
  prop: string;
  particle: 'sawdust' | 'smoke' | 'spark' | 'enchant' | 'paper' | 'bubble' | 'fiber' | 'fire';
  startFeedback: string;
  stopFeedback: string;
}

export const WORK_SPECS: Record<WorkBlockKind, WorkSpec> = {
  crafting_table: {
    kind: 'crafting_table',
    label: '工作台',
    visual: 'work_crafting',
    prop: 'oak_planks',
    particle: 'sawdust',
    startFeedback: '🔨 史蒂夫在工作台上敲敲打打。',
    stopFeedback: '🔨 史蒂夫放下了手里的活。',
  },
  furnace: {
    kind: 'furnace',
    label: '熔炉',
    visual: 'work_furnace',
    prop: 'coal',
    particle: 'smoke',
    startFeedback: '🔥 史蒂夫往熔炉里添煤，炉火旺了起来。',
    stopFeedback: '🔥 史蒂夫退开熔炉，火苗慢慢低下去。',
  },
  anvil: {
    kind: 'anvil',
    label: '铁砧',
    visual: 'work_anvil',
    prop: 'iron_axe',
    particle: 'spark',
    startFeedback: '⚒️ 史蒂夫抡起锤子，铁砧上火星四溅。',
    stopFeedback: '⚒️ 史蒂夫把锤子搁回铁砧边。',
  },
  enchanting_table: {
    kind: 'enchanting_table',
    label: '附魔台',
    visual: 'work_enchanting',
    prop: 'book',
    particle: 'enchant',
    startFeedback: '📖 史蒂夫捧着书，附魔台的符文浮了起来。',
    stopFeedback: '📖 史蒂夫合上书，符文慢慢暗下去。',
  },
  bookshelf: {
    kind: 'bookshelf',
    label: '书架',
    visual: 'work_bookshelf',
    prop: 'book',
    particle: 'paper',
    startFeedback: '📚 史蒂夫从书架上抽出一本书翻了起来。',
    stopFeedback: '📚 史蒂夫把书插回书架。',
  },
  brewing_stand: {
    kind: 'brewing_stand',
    label: '酿造台',
    visual: 'work_brewing',
    prop: 'potion-healing',
    particle: 'bubble',
    startFeedback: '🧪 史蒂夫晃着药水瓶，酿造台开始冒泡。',
    stopFeedback: '🧪 史蒂夫把药水瓶放回酿造台。',
  },
  loom: {
    kind: 'loom',
    label: '织布机',
    visual: 'work_loom',
    prop: 'string',
    particle: 'fiber',
    startFeedback: '🧵 史蒂夫推着梭子，织布机咔哒咔哒响。',
    stopFeedback: '🧵 史蒂夫停下织布机，线轴还在转。',
  },
  campfire: {
    kind: 'campfire',
    label: '营火',
    visual: 'work_campfire',
    prop: 'stick',
    particle: 'fire',
    startFeedback: '🔥 史蒂夫蹲在营火边，用木棍拨着火堆。',
    stopFeedback: '🔥 史蒂夫把木棍收回来，火堆继续烧着。',
  },
};

export function workSpecForBlock(blockId: string | undefined): WorkSpec | undefined {
  const kind = blockId ? BLOCK_BY_ID[blockId]?.work : undefined;
  return kind ? WORK_SPECS[kind] : undefined;
}
