import './settings.css';
import type { Settings } from '../../shared/contracts';
import { settingsTextMatches, type SettingsSearchOptions } from '../../shared/settings-search';

const $ = <T extends HTMLElement>(id: string): T | null => document.getElementById(id) as T | null;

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

/**
 * 设置页搜索：只按已渲染的 DOM 过滤，不碰任何开关状态。
 * 命中关键词的分组和条目留下、其余隐藏；回车跳到第一条命中。
 */
export function initSettingsUi(): void {
  const search = $<HTMLInputElement>('settings-search');
  const hint = $('settings-search-hint');
  const empty = $('settings-empty');
  const groups = [...document.querySelectorAll<HTMLElement>('[data-settings-group]')];
  if (!search || !groups.length) return;

  let hits = 0;

  const apply = (): void => {
    const query = search.value.trim();
    hits = 0;
    for (const group of groups) {
      const groupKeys = group.dataset.keywords ?? '';
      const groupTitle = group.querySelector('.mc-section-title')?.textContent ?? '';
      let groupHit = false;
      for (const item of group.querySelectorAll<HTMLElement>('[data-setting-item]')) {
        const haystack = `${groupKeys} ${groupTitle} ${item.dataset.keywords ?? ''} ${item.textContent ?? ''}`;
        const visible = settingsTextMatches(haystack, query, searchOptions);
        item.hidden = !visible;
        if (visible) groupHit = true;
      }
      group.hidden = Boolean(query) && !groupHit;
      if (groupHit) hits += 1;
    }
    if (empty) empty.hidden = !query || hits > 0;
    if (hint) {
      hint.hidden = !query;
      const pinyinOff = !searchOptions.pinyinFull && !searchOptions.pinyinInitials;
      hint.textContent = query
        ? (hits
          ? `命中 ${hits} 组 · 回车跳转`
          : (pinyinOff ? '拼音已关闭 · 看下方开关' : '没有匹配 · 换关键词'))
        : '';
    }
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
      .find((item) => !item.hidden && (item.closest('[data-settings-group]') as HTMLElement | null)?.hidden !== true);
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
