import './settings.css';
import type { Settings } from '../../shared/contracts';
import {
  COLLAPSIBLE_SETTINGS_GROUPS,
  DEFAULT_SETTINGS_CATEGORY,
  SETTINGS_CATEGORIES,
} from '../../shared/settings-categories';
import { settingsTextMatches, type SettingsSearchOptions } from '../../shared/settings-search';

const $ = <T extends HTMLElement>(id: string): T | null => document.getElementById(id) as T | null;

const CATEGORY_STORAGE_KEY = 'stevepet.settingsCategory.v1';
const COLLAPSE_STORAGE_KEY = 'stevepet.settingsCollapsed.v1';

let searchOptions: SettingsSearchOptions = { pinyinFull: true, pinyinInitials: false };
let applyFilter: () => void = () => undefined;
let onSettingsUpdated: ((settings: Settings) => void) | null = null;

/** 设置开关更新后回写主界面 currentSettings，避免其他模块读到旧值。 */
export function bindSearchSettingsSync(handler: (settings: Settings) => void): void {
  onSettingsUpdated = handler;
}

function syncSearchToggle(button: HTMLButtonElement | null, active: boolean, label?: string): void {
  if (!button) return;
  button.classList.toggle('active', active);
  button.textContent = label ? `${label} ${active ? '开' : '关'}` : active ? '开' : '关';
}

function updateEmptyStateHint(): void {
  const hint = $('settings-empty-state-hint');
  if (!hint) return;
  const full = searchOptions.pinyinFull ? '开' : '关';
  const initials = searchOptions.pinyinInitials ? '开' : '关';
  hint.textContent = `当前拼音检索：全拼${full} · 首字母${initials}`;
}

/** 设置加载或保存后调用：同步两个搜索开关，并立即重新过滤。 */
export function applySearchSettings(settings: Pick<Settings, 'pinyinFull' | 'pinyinInitials'>): void {
  searchOptions = {
    pinyinFull: settings.pinyinFull !== false,
    pinyinInitials: settings.pinyinInitials === true,
  };
  syncSearchToggle($('toggle-pinyin-full'), searchOptions.pinyinFull);
  syncSearchToggle($('toggle-pinyin-initials'), searchOptions.pinyinInitials);
  syncSearchToggle($('empty-toggle-pinyin-full'), searchOptions.pinyinFull, '全拼');
  syncSearchToggle($('empty-toggle-pinyin-initials'), searchOptions.pinyinInitials, '首字母');
  updateEmptyStateHint();
  applyFilter();
}

async function updateSearchSetting(patch: Partial<Pick<Settings, 'pinyinFull' | 'pinyinInitials'>>): Promise<void> {
  const updated = await window.petAPI?.settings.update(patch);
  if (!updated) return;
  onSettingsUpdated?.(updated);
  applySearchSettings(updated);
}

interface CollapsibleEntry {
  section: HTMLElement;
  button: HTMLButtonElement;
  body: HTMLElement;
  stateLabel: HTMLElement | null;
}

let uiReady = false;
let activeCategoryId = DEFAULT_SETTINGS_CATEGORY;
let collapseState: Record<string, boolean> = {};
let collapsibles = new Map<string, CollapsibleEntry>();
const navButtons = new Map<string, HTMLButtonElement>();
const categoryWrappers = new Map<string, HTMLElement>();

function readStoredCategory(): string {
  try {
    const stored = localStorage.getItem(CATEGORY_STORAGE_KEY);
    if (stored && SETTINGS_CATEGORIES.some((category) => category.id === stored)) return stored;
  } catch { /* localStorage 不可用时退回默认分类 */ }
  return DEFAULT_SETTINGS_CATEGORY;
}

function storeCategory(categoryId: string): void {
  try { localStorage.setItem(CATEGORY_STORAGE_KEY, categoryId); } catch { /* 忽略 */ }
}

function readCollapseState(): Record<string, boolean> {
  const next: Record<string, boolean> = {};
  for (const groupId of COLLAPSIBLE_SETTINGS_GROUPS) next[groupId] = false;
  try {
    const raw = localStorage.getItem(COLLAPSE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      for (const groupId of COLLAPSIBLE_SETTINGS_GROUPS) {
        if (typeof parsed[groupId] === 'boolean') next[groupId] = parsed[groupId] as boolean;
      }
    }
  } catch { /* 损坏的记忆直接当默认折叠 */ }
  return next;
}

function writeCollapseState(): void {
  try { localStorage.setItem(COLLAPSE_STORAGE_KEY, JSON.stringify(collapseState)); } catch { /* 忽略 */ }
}

function isCollapsedVisual(groupId: string): boolean {
  return collapsibles.get(groupId)?.body.hidden ?? false;
}

function setCollapseVisual(groupId: string, expanded: boolean, persist: boolean, notify: boolean): void {
  const entry = collapsibles.get(groupId);
  if (!entry) return;
  entry.body.hidden = !expanded;
  entry.button.setAttribute('aria-expanded', String(expanded));
  if (entry.stateLabel) entry.stateLabel.textContent = expanded ? '收起' : '展开';
  if (persist) {
    collapseState[groupId] = expanded;
    writeCollapseState();
  }
  if (notify) {
    document.dispatchEvent(new CustomEvent('settings:group-toggle', { detail: { groupId, expanded } }));
  }
}

/** 把平铺分组搬进 6 大类容器，并生成顶部分类导航。 */
function setupLayout(): void {
  const groupsRoot = $('settings-groups');
  const nav = $('settings-nav');
  if (!groupsRoot || !nav || groupsRoot.dataset.categorized === 'true') return;
  groupsRoot.dataset.categorized = 'true';

  const existing = new Map<string, HTMLElement>();
  for (const group of groupsRoot.querySelectorAll<HTMLElement>(':scope > [data-settings-group]')) {
    const id = group.dataset.settingsGroup;
    if (id) existing.set(id, group);
  }

  const wrappers: HTMLElement[] = [];
  for (const category of SETTINGS_CATEGORIES) {
    const wrapper = document.createElement('div');
    wrapper.className = 'settings-category';
    wrapper.dataset.settingsCategory = category.id;

    const head = document.createElement('div');
    head.className = 'settings-category-head';
    const title = document.createElement('div');
    title.className = 'settings-category-title';
    title.textContent = category.title;
    const desc = document.createElement('div');
    desc.className = 'settings-category-desc';
    desc.textContent = category.hint;
    head.append(title, desc);
    wrapper.append(head);

    for (const groupId of category.groups) {
      const group = existing.get(groupId);
      if (!group) continue;
      wrapper.append(group);
      existing.delete(groupId);
    }
    categoryWrappers.set(category.id, wrapper);
    wrappers.push(wrapper);
  }

  // 兜底：配置里漏写的分组也挂到默认分类，避免直接消失。
  const fallback = categoryWrappers.get(DEFAULT_SETTINGS_CATEGORY);
  for (const leftover of existing.values()) {
    fallback?.append(leftover);
  }
  groupsRoot.replaceChildren(...wrappers);

  nav.textContent = '';
  for (const category of SETTINGS_CATEGORIES) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'settings-nav-btn';
    button.dataset.settingsCategory = category.id;
    button.textContent = category.title;
    button.title = category.hint;
    button.addEventListener('click', () => {
      activeCategoryId = category.id;
      storeCategory(category.id);
      const search = $<HTMLInputElement>('settings-search');
      if (search?.value) search.value = '';
      applyFilter();
    });
    nav.append(button);
    navButtons.set(category.id, button);
  }

  collapsibles = new Map();
  for (const groupId of COLLAPSIBLE_SETTINGS_GROUPS) {
    const section = document.querySelector<HTMLElement>(`[data-settings-group="${groupId}"]`);
    if (!section) continue;
    const button = section.querySelector<HTMLButtonElement>('.settings-collapse-toggle');
    const body = section.querySelector<HTMLElement>('.settings-collapse-body');
    if (!button || !body) continue;
    collapsibles.set(groupId, {
      section,
      button,
      body,
      stateLabel: button.querySelector<HTMLElement>('.settings-collapse-state'),
    });
    button.addEventListener('click', () => {
      const next = isCollapsedVisual(groupId);
      setCollapseVisual(groupId, next, true, true);
    });
  }
}

/** 外部锚点/全局搜索跳转：先切到对应分类并展开折叠块，再交给调用方滚动。 */
export function revealSettingsGroup(groupId: string): HTMLElement | null {
  const group = document.querySelector<HTMLElement>(`[data-settings-group="${groupId}"]`);
  if (!group) return null;
  if (!uiReady) return group;
  const categoryId = group.closest('[data-settings-category]')?.getAttribute('data-settings-category');
  if (categoryId && categoryId !== activeCategoryId) {
    activeCategoryId = categoryId;
    storeCategory(categoryId);
  }
  const search = $<HTMLInputElement>('settings-search');
  if (search?.value) search.value = '';
  if (group.classList.contains('settings-collapsible')) {
    collapseState[groupId] = true;
    writeCollapseState();
  }
  applyFilter();
  return group;
}

/** 声音模块折叠或不在当前分类时不轮询，展开后再恢复刷新。 */
export function isSettingsGroupExpanded(groupId: string): boolean {
  const group = document.querySelector<HTMLElement>(`[data-settings-group="${groupId}"]`);
  if (!group) return true;
  const category = group.closest('.settings-category') as HTMLElement | null;
  if (group.hidden || category?.hidden) return false;
  const body = group.querySelector<HTMLElement>('.settings-collapse-body');
  return body ? !body.hidden : true;
}

/**
 * 设置页搜索与分类导航：只按已渲染的 DOM 过滤，不碰任何开关状态。
 * 未搜索时只显示当前分类；搜索时跨全部分类过滤并按分类展示，命中折叠块自动展开。
 */
export function initSettingsUi(): void {
  const search = $<HTMLInputElement>('settings-search');
  const hint = $('settings-search-hint');
  const empty = $('settings-empty');
  if (!search) return;

  setupLayout();
  const groups = [...document.querySelectorAll<HTMLElement>('[data-settings-group]')];
  if (!groups.length) return;

  activeCategoryId = readStoredCategory();
  collapseState = readCollapseState();
  uiReady = true;

  let hits = 0;

  const apply = (): void => {
    const query = search.value.trim();
    const searching = Boolean(query);
    hits = 0;
    const searchOpened = new Set<string>();

    for (const group of groups) {
      const groupId = group.dataset.settingsGroup ?? '';
      const groupKeys = group.dataset.keywords ?? '';
      const groupTitle = group.querySelector('.mc-section-title')?.textContent ?? '';
      const items = [...group.querySelectorAll<HTMLElement>('[data-setting-item]')];
      let groupHit = false;

      if (!items.length) {
        // 兜底：没有条目的分组按整块内容匹配，避免整组在搜索里消失。
        groupHit = !searching || settingsTextMatches(`${groupKeys} ${groupTitle} ${group.textContent ?? ''}`, query, searchOptions);
      } else {
        for (const item of items) {
          const haystack = `${groupKeys} ${groupTitle} ${item.dataset.keywords ?? ''} ${item.textContent ?? ''}`;
          const visible = !searching || settingsTextMatches(haystack, query, searchOptions);
          item.hidden = !visible;
          if (visible) groupHit = true;
        }
      }

      group.hidden = searching && !groupHit;
      if (searching && groupHit) {
        hits += 1;
        if (group.classList.contains('settings-collapsible')) searchOpened.add(groupId);
      }
    }

    for (const [categoryId, wrapper] of categoryWrappers) {
      if (searching) {
        const hasVisibleGroup = [...wrapper.querySelectorAll<HTMLElement>('[data-settings-group]')]
          .some((group) => !group.hidden);
        wrapper.hidden = !hasVisibleGroup;
      } else {
        wrapper.hidden = categoryId !== activeCategoryId;
      }
    }

    // 搜索命中折叠块时临时打开；清空搜索后恢复用户记住的展开/收起状态。
    for (const [groupId] of collapsibles) {
      const expanded = searching ? searchOpened.has(groupId) : Boolean(collapseState[groupId]);
      setCollapseVisual(groupId, expanded, false, false);
    }

    for (const [categoryId, button] of navButtons) {
      const active = !searching && categoryId === activeCategoryId;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    }
    $('settings-groups')?.closest('.settings-layout')?.classList.toggle('is-searching', searching);

    if (empty) empty.hidden = !searching || hits > 0;
    if (hint) {
      hint.hidden = !searching;
      const pinyinOff = !searchOptions.pinyinFull && !searchOptions.pinyinInitials;
      hint.textContent = searching
        ? (hits
          ? `命中 ${hits} 组 · 回车跳转`
          : (pinyinOff ? '拼音已关闭 · 看下方开关' : '没有匹配 · 换关键词'))
        : '';
    }
    // 嵌套折叠模块（例如手机同步里的二级折叠）按同一搜索词展开命中子块。
    document.dispatchEvent(new CustomEvent('settings:filter-applied', { detail: { searching, query } }));
  };
  applyFilter = apply;

  const bindToggle = (id: string, key: 'pinyinFull' | 'pinyinInitials'): void => {
    $<HTMLButtonElement>(id)?.addEventListener('click', () => {
      const patch = key === 'pinyinFull'
        ? { pinyinFull: !searchOptions.pinyinFull }
        : { pinyinInitials: !searchOptions.pinyinInitials };
      void updateSearchSetting(patch).catch(() => undefined);
    });
  };
  bindToggle('toggle-pinyin-full', 'pinyinFull');
  bindToggle('toggle-pinyin-initials', 'pinyinInitials');
  bindToggle('empty-toggle-pinyin-full', 'pinyinFull');
  bindToggle('empty-toggle-pinyin-initials', 'pinyinInitials');

  search.addEventListener('input', apply);
  search.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      search.value = '';
      apply();
      return;
    }
    if (event.key !== 'Enter') return;
    const first = [...document.querySelectorAll<HTMLElement>('[data-setting-item]')]
      .find((item) => {
        if (item.hidden) return false;
        const group = item.closest('[data-settings-group]') as HTMLElement | null;
        const category = item.closest('[data-settings-category]') as HTMLElement | null;
        const body = item.closest('.settings-collapse-body') as HTMLElement | null;
        return group?.hidden !== true && category?.hidden !== true && body?.hidden !== true;
      });
    if (first) first.scrollIntoView({ block: 'center', behavior: 'smooth' });
  });

  apply();
}

/** 打开数据目录（只读定位，不改任何文件）。 */
export function bindSettingsActions(): void {
  const pocket = $<HTMLButtonElement>('settings-open-pocket');
  pocket?.addEventListener('click', () => {
    void window.petAPI?.files.openPocket().catch(() => undefined);
  });
}