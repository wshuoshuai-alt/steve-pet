export type TrayClickAction = 'show' | 'menu';

/**
 * 托盘左键只负责“把藏起来的桌宠叫回来”；桌宠已经显示时打开托盘菜单。
 * 不再直接隐藏，避免单击误触，也避免连续两次点击互相抵消看起来“没反应”。
 */
export function trayClickAction(petVisible: boolean): TrayClickAction {
  return petVisible ? 'menu' : 'show';
}
