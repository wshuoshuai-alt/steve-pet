/**
 * 设置页的 6 大类归类：只管分组归属与顺序，不改任何 group id，
 * 这样全局搜索、面板锚点和旧链接仍然可用。
 */
export interface SettingsCategoryDef {
  id: string;
  title: string;
  hint: string;
  groups: readonly string[];
}

export const SETTINGS_CATEGORIES: readonly SettingsCategoryDef[] = [
  {
    id: 'appearance',
    title: '桌宠与外观',
    hint: '大小、主题皮肤与放置交互',
    groups: ['pet', 'skin', 'behavior'],
  },
  {
    id: 'system',
    title: '桌面与系统',
    hint: '窗口行为与声音中心',
    groups: ['window', 'audio'],
  },
  {
    id: 'modes',
    title: '模式与提醒',
    hint: '手动办公模式与自动游戏模式',
    groups: ['office', 'game'],
  },
  {
    id: 'efficiency',
    title: '效率与快捷键',
    hint: '悬浮球功能与全局快捷键',
    groups: ['efficiency', 'hotkeys'],
  },
  {
    id: 'extensions',
    title: '连接与扩展',
    hint: '手机同步、存档监控、AI Agent 监控与扩展工具',
    groups: ['sync', 'monitor', 'doubao', 'extension'],
  },
  {
    id: 'advanced',
    title: '高级与关于',
    hint: '搜索拼音偏好与数据目录',
    groups: ['search', 'about'],
  },
] as const;

/** 默认折叠为摘要行的几块大模块。 */
export const COLLAPSIBLE_SETTINGS_GROUPS = ['audio', 'sync', 'monitor', 'extension'] as const;

export const DEFAULT_SETTINGS_CATEGORY = 'appearance';

export function settingsCategoryOfGroup(groupId: string): SettingsCategoryDef | null {
  return SETTINGS_CATEGORIES.find((category) => category.groups.includes(groupId)) ?? null;
}

/** 按分类顺序展开全部 group id，用于初始化时重排 DOM。 */
export function orderedSettingGroupIds(): string[] {
  return SETTINGS_CATEGORIES.flatMap((category) => [...category.groups]);
}