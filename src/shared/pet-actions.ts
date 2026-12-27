/**
 * 桌面/手机共用的动作目录（菜单顺序、分组、反馈文案、时长、临时手持道具）。
 * 主进程动作菜单、手机同步快照与协议校验都从这里取，避免两边各维护一份 32 个 id。
 */
export const PET_ACTION_GROUPS = [
  '🙋 互动',
  '😄 情绪',
  '🤪 整活',
  '🏃 活力',
  '🪑 休息',
  '🧰 工作',
] as const;

export type PetActionGroup = typeof PET_ACTION_GROUPS[number];

export interface PetActionSpec {
  label: string;
  durationMs: number;
  feedback: string;
  group: PetActionGroup;
  /** 工作类动作临时举起的原版道具 id（复用 visualItem 通道）。 */
  item?: string;
}

export const PET_ACTION_SPECS = {
  // 🙋 互动
  wave: { label: '👋 挥手打招呼', durationMs: 1400, feedback: '👋 史蒂夫抬手跟你打招呼。', group: '🙋 互动' },
  yes: { label: '🙆 点头', durationMs: 1100, feedback: '🙆 史蒂夫点了点头。', group: '🙋 互动' },
  no: { label: '🙅 摇头', durationMs: 1200, feedback: '🙅 史蒂夫摇了摇头。', group: '🙋 互动' },
  point: { label: '👉 向前指', durationMs: 1500, feedback: '👉 史蒂夫伸手指向前方。', group: '🙋 互动' },
  clap: { label: '👏 鼓掌', durationMs: 2200, feedback: '👏 史蒂夫为你鼓掌。', group: '🙋 互动' },
  bow: { label: '🙇 鞠躬', durationMs: 1700, feedback: '🙇 史蒂夫向你鞠了一躬。', group: '🙋 互动' },
  salute: { label: '🫡 敬礼', durationMs: 1500, feedback: '🫡 史蒂夫抬手敬了个礼。', group: '🙋 互动' },

  // 😄 情绪
  cheer: { label: '🙌 欢呼', durationMs: 2400, feedback: '🙌 史蒂夫欢呼了一声。', group: '😄 情绪' },
  think: { label: '🤔 思考', durationMs: 3000, feedback: '🤔 史蒂夫托着下巴开始思考。', group: '😄 情绪' },
  shrug: { label: '🤷 耸肩', durationMs: 1600, feedback: '🤷 史蒂夫耸了耸肩：我也不知道。', group: '😄 情绪' },
  facepalm: { label: '🤦 捂脸', durationMs: 3400, feedback: '🤦 史蒂夫无奈地捂住了脸。', group: '😄 情绪' },
  weep: { label: '😭 哭泣', durationMs: 5200, feedback: '😭 史蒂夫抹起了眼泪。', group: '😄 情绪' },
  angry: { label: '😠 叉腰生气', durationMs: 2400, feedback: '😠 史蒂夫叉着腰直跺脚。', group: '😄 情绪' },
  smug: { label: '😏 叉腰得意', durationMs: 2200, feedback: '😏 史蒂夫叉着腰，得意地扬起了下巴。', group: '😄 情绪' },

  // 🤪 整活
  headbang: { label: '🤘 甩头', durationMs: 4200, feedback: '🤘 史蒂夫甩了甩头。', group: '🤪 整活' },
  dance: { label: '💃 跳舞', durationMs: 2800, feedback: '💃 史蒂夫跳了一小段。', group: '🤪 整活' },
  dab: { label: '🕺 嘻哈超人手势', durationMs: 2600, feedback: '🕺 史蒂夫摆了个嘻哈超人手势。', group: '🤪 整活' },
  tpose: { label: '🧍 T 型姿势', durationMs: 8000, feedback: '🧍 史蒂夫张开双臂摆成 T 型。', group: '🤪 整活' },
  jet: { label: '🚀 冲天姿势', durationMs: 4200, feedback: '🚀 史蒂夫摆出冲天姿势。', group: '🤪 整活' },
  exorcist: { label: '🌀 驱魔人姿势', durationMs: 8000, feedback: '🌀 史蒂夫的脑袋转了一圈。', group: '🤪 整活' },
  zombie: { label: '🧟 模仿僵尸', durationMs: 6000, feedback: '🧟 史蒂夫模仿起了僵尸。', group: '🤪 整活' },

  // 🏃 活力
  jump: { label: '🦘 原地起跳', durationMs: 1100, feedback: '🦘 史蒂夫原地蹦了一下。', group: '🏃 活力' },
  stretch: { label: '🙆 伸懒腰', durationMs: 2600, feedback: '🙆 史蒂夫伸了个大大的懒腰。', group: '🏃 活力' },
  swim: { label: '🏊 游泳', durationMs: 2800, feedback: '🏊 史蒂夫摆出游泳的姿势。', group: '🏃 活力' },
  heavy_punch: { label: '👊 蓄力重击', durationMs: 1600, feedback: '👊 史蒂夫蓄力打出一记重拳。', group: '🏃 活力' },

  // 🪑 休息
  sit: { label: '🪑 盘腿坐地', durationMs: 8000, feedback: '🪑 史蒂夫盘腿坐下歇一会儿。', group: '🪑 休息' },
  yawn: { label: '🥱 打哈欠', durationMs: 2600, feedback: '🥱 史蒂夫打了个哈欠。', group: '🪑 休息' },
  doze: { label: '😴 站着打盹', durationMs: 3600, feedback: '😴 史蒂夫站着打起了盹。', group: '🪑 休息' },

  // 🧰 工作（复用现有工作方块循环动作，临时举起对应道具）
  work_crafting: { label: '🔨 工作台制作', durationMs: 2600, feedback: '🔨 史蒂夫在工作台前忙活了一阵。', group: '🧰 工作', item: 'oak_planks' },
  work_anvil: { label: '⚒️ 铁砧锻造', durationMs: 2600, feedback: '⚒️ 史蒂夫在铁砧上敲打了一番。', group: '🧰 工作', item: 'iron_axe' },
  work_enchanting: { label: '📖 附魔台附魔', durationMs: 3000, feedback: '📖 史蒂夫对着附魔台比划了几下。', group: '🧰 工作', item: 'book' },
  work_brewing: { label: '🧪 酿造台酿造', durationMs: 2400, feedback: '🧪 史蒂夫在酿造台前忙了一阵。', group: '🧰 工作', item: 'potion-healing' },
} as const satisfies Record<string, PetActionSpec>;

export type PetActionId = keyof typeof PET_ACTION_SPECS;

/** 与 PET_ACTION_GROUPS 同序、与菜单/手机一致的 32 个动作 id。 */
export const PET_ACTION_IDS = Object.keys(PET_ACTION_SPECS) as PetActionId[];