import { pinyin } from 'pinyin-pro';

export interface SettingsSearchGroup {
  id: string;
  title: string;
  keywords: string;
}

/**
 * 设置页的全局搜索索引：只到分组级，点击后打开小屋并滚到该分组。
 * 分组内的逐条搜索仍由小屋设置页自己做，避免两套索引互相漂移。
 */
export const SETTINGS_SEARCH_GROUPS: readonly SettingsSearchGroup[] = [
  {
    id: 'pet',
    title: '桌宠大小',
    keywords: '桌宠 外观 大小 尺寸 缩放 迷你 标准 滑条',
  },
  {
    id: 'skin',
    title: '主题与皮肤',
    keywords: '主题 皮肤 换肤 配色 外观 上传 下载 花园 樱花 海盐 森林 表情 眨眼 像素脸',
  },
  {
    id: 'behavior',
    title: '行为与互动',
    keywords: '行为 互动 方块 放置 网格 范围 显示 精准 床',
  },
  {
    id: 'window',
    title: '桌面与窗口',
    keywords: '桌面 窗口 置顶 层级 开机 自启动 鼠标穿透 透明 捕获 截图 隐身 边缘吸附 打字反应 全屏',
  },
  {
    id: 'audio',
    title: '声音中心',
    keywords: '声音 音量 静音 扬声器 麦克风 设备 应用 输出 输入 备注 声音中心',
  },
  {
    id: 'office',
    title: '办公模式',
    keywords: '办公 手动 模式 免打扰 提醒 打扰 弹窗 层级 置顶 切换 暂停 生命 饥饿',
  },
  {
    id: 'game',
    title: '游戏模式',
    keywords: '游戏 模式 自动 检测 全屏 判定 进程 名单 快捷键 热键 截图 OCR 识字 取色 剪贴板 提醒 弹窗 悬浮球',
  },
  {
    id: 'efficiency',
    title: '悬浮球与功能球',
    keywords: '效率与悬浮球 效率 悬浮球 功能球 排序 添加 删除 启用 悬停',
  },
  {
    id: 'hotkeys',
    title: '快捷键',
    keywords: '快捷键 热键 组合键 键盘 办公模式 游戏模式 切换',
  },
  {
    id: 'sync',
    title: '手机同步',
    keywords: '手机同步 手机 同步 二维码 扫码 配对 局域网 wifi Wi-Fi 端口 设备 解绑 连接 远程 喂食 剪贴板 陪伴 背包 sync',
  },
  {
    id: 'monitor',
    title: '存档监控',
    keywords: '存档监控 存档 监控 我的世界 minecraft 模组 容器 箱子 背包 精妙背包 精致存储 机械动力 储罐 流体 能量 提醒 阈值 mc monitor',
  },
  {
    id: 'doubao',
    title: 'AI Agent 监控',
    keywords: 'AI Agent 豆包 Claude Code Codex WorkBuddy DeepSeek Harness dsh 工作 监控 插件 技能 史蒂夫桌宠监控 任务 完成 失败 等待回复 等待授权 信号 进度 提醒 弹窗 状态',
  },
  {
    id: 'extension',
    title: '扩展与工具',
    keywords: '扩展与工具 扩展 工具 AI Agent 技能包 插件包 模组 存档监控 下载 豆包 Claude Codex WorkBuddy DeepSeek Harness dsh Minecraft 我的世界',
  },
  {
    id: 'search',
    title: '搜索与拼音',
    keywords: '搜索 拼音 全拼 首字母 输入 关键词 中文 英文 匹配',
  },
  {
    id: 'about',
    title: '数据与关于',
    keywords: '关于 数据 版本 配置 目录 日志 备份',
  },
] as const;

function normalize(value: string): string {
  return value
    .toLowerCase()
    .replace(/[\s\-_·:：/\\()[\]{}<>《》"“”'‘’×]+/g, '');
}

const pinyinCache = new Map<string, { full: string; initials: string }>();

function pinyinForms(text: string): { full: string; initials: string } {
  const cached = pinyinCache.get(text);
  if (cached) return cached;
  let forms = { full: '', initials: '' };
  try {
    const full = pinyin(text, { toneType: 'none', type: 'array', nonZh: 'consecutive' })
      .join('')
      .toLowerCase()
      .replace(/\s+/g, '');
    const initials = pinyin(text, { pattern: 'first', toneType: 'none', type: 'array', nonZh: 'consecutive' })
      .join('')
      .toLowerCase()
      .replace(/\s+/g, '');
    forms = { full: normalize(full), initials: normalize(initials) };
  } catch {
    forms = { full: '', initials: '' };
  }
  pinyinCache.set(text, forms);
  return forms;
}

function score(query: string, text: string, options: SettingsSearchOptions): number {
  const normalizedText = normalize(text);
  const forms = pinyinForms(text);
  if (normalizedText === query) return 100;
  if (normalizedText.startsWith(query)) return 82;
  if (normalizedText.includes(query)) return 64;
  if (options.pinyinFull && forms.full.startsWith(query)) return 60;
  if (options.pinyinFull && forms.full.includes(query)) return 48;
  if (options.pinyinInitials && forms.initials.startsWith(query)) return 44;
  if (options.pinyinInitials && forms.initials.includes(query)) return 30;
  return 0;
}

export interface SettingsSearchOptions {
  pinyinFull: boolean;
  pinyinInitials: boolean;
}

const DEFAULT_SEARCH_OPTIONS: SettingsSearchOptions = { pinyinFull: true, pinyinInitials: false };

/** 设置搜索：按当前开关决定是否启用全拼/首字母。 */
export function searchSettingsGroups(query: string, options: SettingsSearchOptions = DEFAULT_SEARCH_OPTIONS): SettingsSearchGroup[] {
  const raw = normalize(query.trim());
  if (!raw) return [];
  return SETTINGS_SEARCH_GROUPS
    .map((group) => {
      const best = Math.max(score(raw, group.title, options), score(raw, group.keywords, options));
      return { group, best };
    })
    .filter((entry) => entry.best > 0)
    .sort((a, b) => b.best - a.best)
    .slice(0, 6)
    .map((entry) => entry.group);
}

/** 设置页内搜索用：中文始终匹配；全拼和首字母按开关启用。 */
export function settingsTextMatches(text: string, query: string, options: SettingsSearchOptions = DEFAULT_SEARCH_OPTIONS): boolean {
  const raw = normalize(query.trim());
  if (!raw) return true;
  return score(raw, text, options) > 0;
}
