import type { Settings } from '../../shared/contracts';
import orbSafeBoost from '../../assets/efficiency/orbs/safe-boost.png';
import orbSystemBoost from '../../assets/efficiency/orbs/system-boost.png';
import orbSearch from '../../assets/efficiency/orbs/search.png';
import orbScreenshot from '../../assets/efficiency/orbs/screenshot.png';
import orbOcr from '../../assets/efficiency/orbs/ocr.png';
import orbColor from '../../assets/efficiency/orbs/color.png';
import orbClipboard from '../../assets/efficiency/orbs/clipboard.png';
import orbDashboard from '../../assets/efficiency/orbs/dashboard.png';
import './efficiency.css';
import {
  EFFICIENCY_ACTION_LABELS,
  EFFICIENCY_CATEGORIES,
  EFFICIENCY_CATEGORY_LABELS,
  ORB_ACTIONS,
  assertEfficiencyHotkeys,
  assertOrbFunctions,
  commandConditionChoices,
  commandFieldsForTarget,
  commandOptionValues,
  expandCommandNumbers,
  isValidCommandFieldName,
  joinCommandOption,
  parseCommandFieldNames,
  renderCommandWithFields,
  splitCommandOption,
  type CommandField,
  type CommandFieldCondition,
  type CommandFieldKind,
  type EfficiencyAction,
  type EfficiencyCategory,
  type EfficiencyHotkeys,
  type EfficiencyItem,
  type EfficiencySearchResult,
  type EfficiencyState,
} from '../../shared/efficiency';
import { createInlineCommand, type InlineCommand } from '../shared/command-inline';

const api = window.petAPI;
let root: HTMLElement | undefined;
let state: EfficiencyState = { items: [], clipboard: [], minecraftDirs: [] };
let settings: Settings | undefined;
let mounted = false;
let activeSection: 'items' | 'minecraft' | 'search' | 'clipboard' = 'items';
let activeFilter: EfficiencyCategory | 'all' = 'all';
let editingId: string | undefined;
let dialogCategory: EfficiencyCategory = 'web';
let searchSequence = 0;
let statusTimer: ReturnType<typeof setTimeout> | undefined;
let pendingHotkeys: EfficiencyHotkeys = {};
const ORB_IMAGES: Record<EfficiencyAction, string> = {
  'safe-boost': orbSafeBoost,
  'system-boost': orbSystemBoost,
  search: orbSearch,
  screenshot: orbScreenshot,
  ocr: orbOcr,
  color: orbColor,
  clipboard: orbClipboard,
  dashboard: orbDashboard,
};

const ICONS: Record<string, string> = {
  launch: '⚡', file: '▤', folder: '▣', web: '◎', 'mc-command': '⌨', 'mc-dir': '⛏', settings: '⚙',
};

let dialogIcon: string | undefined;

/** 把自定义图标（表情/短符号或本地图片 data URL）画进目标容器；没设置就回退分类默认图标。 */
function paintEffIcon(container: HTMLElement, icon: string | undefined, fallback: string): void {
  container.textContent = '';
  if (icon?.startsWith('data:image/')) {
    const img = document.createElement('img');
    img.src = icon;
    img.alt = '';
    img.draggable = false;
    container.append(img);
    return;
  }
  container.textContent = icon || fallback;
}

function renderDialogIcon(): void {
  const preview = $('eff-icon-preview');
  const input = $<HTMLInputElement>('eff-icon-text');
  if (input && document.activeElement !== input) input.value = dialogIcon?.startsWith('data:image/') ? '' : (dialogIcon ?? '');
  const hint = $('eff-icon-hint');
  if (preview) {
    preview.classList.toggle('has-image', Boolean(dialogIcon?.startsWith('data:image/')));
    paintEffIcon(preview, dialogIcon, ICONS[dialogCategory] ?? '▪');
  }
  if (hint) {
    hint.textContent = dialogIcon?.startsWith('data:image/')
      ? '已选择本地图片（压缩为 96×96 PNG 随快捷项保存并同步到手机）。'
      : '不设置就使用分类默认图标；可填 1 个表情/短符号，或选择本地图片。';
  }
}

function pickIconFile(file: File): void {
  if (!/^image\/(png|jpeg|webp)$/i.test(file.type)) {
    dialogHint('请选择 PNG / JPG / WEBP 图片', true);
    return;
  }
  if (file.size > 4 * 1024 * 1024) {
    dialogHint('图片不能超过 4MB', true);
    return;
  }
  const reader = new FileReader();
  reader.onerror = () => dialogHint('读取图片失败', true);
  reader.onload = () => {
    const img = new Image();
    img.onerror = () => dialogHint('图片解码失败，换一张试试', true);
    img.onload = () => {
      const size = 96;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      // 等比缩放并居中，透明区域保留透明。
      const scale = Math.min(size / img.width, size / img.height);
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      ctx.drawImage(img, Math.round((size - w) / 2), Math.round((size - h) / 2), w, h);
      const dataUrl = canvas.toDataURL('image/png');
      if (dataUrl.length > 170_000) {
        dialogHint('压缩后的图标仍然过大，请换一张更简单的图片', true);
        return;
      }
      dialogIcon = dataUrl;
      renderDialogIcon();
      dialogHint('已选择本地图片图标');
    };
    img.src = String(reader.result ?? '');
  };
  reader.readAsDataURL(file);
}

const $ = <T extends HTMLElement>(id: string): T | null => document.getElementById(id) as T | null;

function categoryLabel(category: EfficiencySearchResult['category']): string {
  if (category === 'tool') return '工具';
  if (category === 'settings') return '设置';
  return EFFICIENCY_CATEGORY_LABELS[category];
}

function showStatus(message: string, error = false, alsoHotkeyPanel = false): void {
  const ids = alsoHotkeyPanel ? ['eff-status', 'eff-hotkey-status'] : ['eff-status'];
  const els = ids.map((id) => $(id)).filter((el): el is HTMLElement => Boolean(el));
  if (els.length === 0) return;
  if (statusTimer) clearTimeout(statusTimer);
  for (const el of els) {
    el.textContent = message;
    el.hidden = false;
    el.classList.toggle('error', error);
  }
  statusTimer = setTimeout(() => { els.forEach((el) => { el.hidden = true; }); }, 4200);
}

/** 弹窗里的提示：错误必须写在弹窗自己身上，页面底部的状态条会被 dialog 盖住。 */
function dialogHint(text: string, error = false): void {
  const hint = $('eff-dialog-hint');
  if (!hint) return;
  hint.textContent = text;
  hint.classList.toggle('error', error);
  if (error) hint.scrollIntoView({ block: 'nearest' });
}

function template(): string {
  return `
    <div class="eff-page">
      <div class="mc-page-head eff-head">
        <div>
          <div class="mc-section-title">效率中心</div>
          <div class="mc-hint">日常入口在桌面：鼠标停在史蒂夫身上，功能球围绕史蒂夫排成一圈；搜索面板不常驻，点“搜索”球打开。</div>
        </div>
        <button class="mc-button" id="eff-open-dock">打开搜索面板</button>
      </div>
      <div class="eff-status" id="eff-status" hidden></div>
      <div class="eff-stats">
        <div class="eff-stat"><span>快捷项</span><b id="eff-stat-items">0</b><small>软件 / 文件 / 网址 / 快捷复制</small></div>
        <div class="eff-stat"><span>剪贴板</span><b id="eff-stat-clip">0</b><small>普通记录 + 固定片段</small></div>
        <div class="eff-stat"><span>MC 目录</span><b id="eff-stat-mc">0</b><small>游戏目录与启动器</small></div>
      </div>
      <div class="eff-subtabs" id="eff-subtabs">
        <button class="eff-subtab active" data-eff-section="items">快捷项</button>
        <button class="eff-subtab" data-eff-section="minecraft">我的世界</button>
        <button class="eff-subtab" data-eff-section="search">搜索与入口</button>
        <button class="eff-subtab" data-eff-section="clipboard">剪贴板</button>
      </div>

      <section class="eff-pane" id="eff-pane-items">
        <div class="eff-toolbar" id="eff-add-toolbar">
          <button class="mc-button" data-eff-pick="app">＋ 快捷启动</button>
          <button class="mc-button mc-button-quiet" data-eff-pick="file">＋ 文件</button>
          <button class="mc-button mc-button-quiet" data-eff-pick="folder">＋ 文件夹</button>
          <button class="mc-button mc-button-quiet" data-eff-open="web">＋ 快捷网址</button>
          <button class="mc-button mc-button-quiet" data-eff-open="mc-command">＋ 快捷复制</button>
        </div>
        <div class="eff-filter" id="eff-filter"></div>
        <div class="eff-list" id="eff-items-list"></div>
      </section>

      <section class="eff-pane" id="eff-pane-minecraft" hidden>
        <div class="eff-toolbar">
          <button class="mc-button" id="eff-scan-mc">🔍 自动扫描 PCL2 / HMCL</button>
          <button class="mc-button mc-button-quiet" id="eff-add-game">＋ 游戏目录</button>
          <button class="mc-button mc-button-quiet" id="eff-add-launcher">＋ 启动器</button>
        </div>
        <div class="mc-hint eff-block-hint">扫描会读取桌面快捷方式，并在常用磁盘位置寻找 .minecraft 文件夹；找不到时也可以手动添加。</div>
        <div class="eff-list" id="eff-mc-list"></div>
      </section>

      <section class="eff-pane" id="eff-pane-search" hidden>
        <div class="mc-hint eff-block-hint">悬浮球、搜索开关和全局快捷键已经统一挪到「设置」页，这里只留一个搜索预览。</div>
        <div class="eff-search-test">
          <div class="mc-section-title">搜索预览</div>
          <input class="mc-input mc-search" id="eff-search-preview" placeholder="试试输入软件名、文件备注、pcl、hs 或快捷复制名称…" spellcheck="false" autocomplete="off">
          <div class="eff-list compact" id="eff-search-results"></div>
        </div>
      </section>

      <section class="eff-pane" id="eff-pane-clipboard" hidden>
        <div class="eff-toolbar">
          <input class="mc-input" id="eff-snippet-input" maxlength="2000" placeholder="把常用文字钉成片段…">
          <button class="mc-button" id="eff-snippet-add">钉住片段</button>
          <button class="mc-button mc-button-quiet" id="eff-clipboard-clear">清空未固定</button>
        </div>
        <div class="mc-hint eff-block-hint">普通剪贴板记录最多保留 40 条；固定片段不会被自动清理。</div>
        <div class="eff-list compact" id="eff-clipboard-list"></div>
      </section>
    </div>

    <dialog class="eff-dialog" id="eff-dialog">
      <form class="eff-dialog-form" id="eff-form">
        <div class="mc-section-title" id="eff-dialog-title">新建快捷项</div>
        <label class="mc-field"><span>名称</span><input class="mc-input" id="eff-name" maxlength="40" required autocomplete="off"></label>
        <label class="mc-field" id="eff-target-field"><span id="eff-target-label">目标</span><input class="mc-input" id="eff-target" maxlength="4096" required autocomplete="off" spellcheck="false"></label>
        <div class="cmd-edit" id="eff-cmd" hidden>
          <div class="cmd-edit-head">
            <span class="cmd-edit-title">复制时可填的段</span>
            <span class="mc-hint" id="eff-cmd-hint">整条指令就在上面的「指令原文」里直接改；只有复制时要现场填的地方，才在这里插一段。</span>
          </div>
          <div class="cmd-edit-tools">
            <button type="button" class="mc-button mc-button-quiet" id="eff-cmd-numbers">从数字生成字段</button>
            <select class="mc-select cmd-edit-kind" id="eff-cmd-kind" title="插入的字段先用这个类型，插完也能改">
              <option value="number">数字</option>
              <option value="list">下拉</option>
              <option value="toggle">开关</option>
              <option value="text">文本</option>
            </select>
            <button type="button" class="mc-button mc-button-quiet" id="eff-cmd-insert">插入字段</button>
          </div>
          <div class="cmd-edit-list" id="eff-cmd-list"></div>
          <div class="cmd-edit-preview"><span>预览</span><code id="eff-cmd-preview"></code></div>
        </div>
        <div class="mc-field eff-icon-field">
          <span>自定义图标（可选）</span>
          <div class="eff-icon-row">
            <div class="eff-item-icon eff-icon-preview" id="eff-icon-preview">▤</div>
            <input class="mc-input" id="eff-icon-text" maxlength="16" placeholder="1 个表情/短符号，或选择本地图片" autocomplete="off">
            <button type="button" class="mc-button mc-button-quiet" id="eff-icon-pick">选择本地图片</button>
            <button type="button" class="mc-button mc-button-quiet" id="eff-icon-clear">用默认</button>
            <input type="file" id="eff-icon-file" accept="image/png,image/jpeg,image/webp" hidden>
          </div>
          <div class="mc-hint" id="eff-icon-hint">不设置就使用分类默认图标；本地图片会压缩成 96×96 PNG 后随快捷项保存并同步。</div>
        </div>
        <label class="mc-field"><span>备注（可选）</span><input class="mc-input" id="eff-note" maxlength="200" autocomplete="off"></label>
        <div class="mc-form-actions">
          <span class="mc-hint" id="eff-dialog-hint">保存后就能在搜索面板搜索到。</span>
          <div class="mc-row">
            <button type="button" class="mc-button mc-button-quiet" id="eff-dialog-cancel">取消</button>
            <button type="submit" class="mc-button">保存</button>
          </div>
        </div>
      </form>
    </dialog>
  `;
}

function setSections(): void {
  for (const button of root?.querySelectorAll<HTMLButtonElement>('[data-eff-section]') ?? []) {
    button.classList.toggle('active', button.dataset.effSection === activeSection);
  }
  const map: Record<typeof activeSection, string> = {
    items: 'eff-pane-items', minecraft: 'eff-pane-minecraft', search: 'eff-pane-search', clipboard: 'eff-pane-clipboard',
  };
  for (const [key, id] of Object.entries(map) as Array<[typeof activeSection, string]>) {
    const pane = $(id);
    if (pane) pane.hidden = key !== activeSection;
  }
}

function refreshStats(): void {
  const items = $('eff-stat-items');
  const clip = $('eff-stat-clip');
  const mc = $('eff-stat-mc');
  if (items) items.textContent = String(state.items.length);
  if (clip) clip.textContent = String(state.clipboard.length);
  if (mc) mc.textContent = String(state.minecraftDirs.length);
}

function renderFilter(): void {
  const filter = $('eff-filter');
  if (!filter) return;
  filter.textContent = '';
  const counts = new Map<string, number>();
  for (const item of state.items) counts.set(item.category, (counts.get(item.category) ?? 0) + 1);
  const all = document.createElement('button');
  all.type = 'button';
  all.className = `eff-chip${activeFilter === 'all' ? ' active' : ''}`;
  all.textContent = `全部 ${state.items.length}`;
  all.addEventListener('click', () => { activeFilter = 'all'; renderFilter(); renderItems(); });
  filter.append(all);
  for (const category of EFFICIENCY_CATEGORIES) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `eff-chip${activeFilter === category ? ' active' : ''}`;
    button.textContent = `${EFFICIENCY_CATEGORY_LABELS[category]} ${counts.get(category) ?? 0}`;
    button.addEventListener('click', () => { activeFilter = category; renderFilter(); renderItems(); });
    filter.append(button);
  }
}

function itemRow(item: EfficiencyItem): HTMLElement {
  const row = document.createElement('div');
  row.className = 'eff-item';
  const icon = document.createElement('div');
  icon.className = 'eff-item-icon';
  paintEffIcon(icon, item.icon, ICONS[item.category] ?? '▪');
  const main = document.createElement('div');
  main.className = 'eff-item-main';
  const nameLine = document.createElement('div');
  nameLine.className = 'eff-item-name';
  nameLine.textContent = item.name;
  const tag = document.createElement('span');
  tag.className = 'eff-item-tag';
  tag.textContent = EFFICIENCY_CATEGORY_LABELS[item.category];
  nameLine.append(tag);
  const detail = document.createElement('div');
  detail.className = 'eff-item-target';
  let inline: InlineCommand | undefined;
  if (item.category === 'mc-command' && item.fields?.length) {
    // 字段直接铺在指令原文里：想改哪个值当场点，点右边「复制」就走。
    inline = createInlineCommand(item, { alwaysInteractive: true });
    detail.classList.add('eff-item-inline');
    detail.title = item.target;
    if (item.note) {
      const note = document.createElement('span');
      note.className = 'eff-item-note';
      note.textContent = item.note;
      detail.append(note);
    }
    detail.append(inline.element);
  } else {
    const shown = item.target;
    detail.textContent = item.note ? `${item.note} · ${shown}` : shown;
    detail.title = item.target;
  }
  main.append(nameLine, detail);
  const actions = document.createElement('div');
  actions.className = 'eff-item-actions';
  const run = document.createElement('button');
  run.className = 'mc-button mc-button-quiet eff-small';
  run.textContent = item.category === 'mc-command' ? '复制' : '打开';
  run.title = item.category === 'mc-command' ? '复制上面这条指令（值就是现在行里选的）' : '';
  run.addEventListener('click', () => void runItem(item, inline));
  const edit = document.createElement('button');
  edit.className = 'mc-button mc-button-quiet eff-small';
  edit.textContent = '编辑';
  edit.addEventListener('click', () => openEditor(item));
  const remove = document.createElement('button');
  remove.className = 'mc-button mc-button-danger eff-small';
  remove.textContent = '删除';
  remove.addEventListener('click', () => void removeItem(item));
  actions.append(run, edit, remove);
  row.append(icon, main, actions);
  return row;
}

function renderItems(): void {
  const list = $('eff-items-list');
  if (!list) return;
  list.textContent = '';
  const items = activeFilter === 'all' ? state.items : state.items.filter((item) => item.category === activeFilter);
  if (!items.length) {
    const empty = document.createElement('div');
    empty.className = 'eff-empty';
    empty.innerHTML = '还没有这一类快捷项。<br>点上方按钮添加；日常在搜索面板里输入名称、备注或拼音就能找到。';
    list.append(empty);
    return;
  }
  for (const item of items) list.append(itemRow(item));
}

function renderMinecraft(): void {
  const list = $('eff-mc-list');
  if (!list) return;
  list.textContent = '';
  if (!state.minecraftDirs.length) {
    const empty = document.createElement('div');
    empty.className = 'eff-empty';
    empty.innerHTML = '还没有登记 Minecraft 目录。<br>用“自动扫描”找 PCL2 / HMCL 和 .minecraft，或者手动添加。';
    list.append(empty);
  } else {
    for (const dir of state.minecraftDirs) {
      const row = document.createElement('div');
      row.className = 'eff-item';
      const icon = document.createElement('div');
      icon.className = 'eff-item-icon';
      icon.textContent = dir.kind === 'launcher' ? '⚡' : '⛏';
      const main = document.createElement('div');
      main.className = 'eff-item-main';
      const name = document.createElement('div');
      name.className = 'eff-item-name';
      name.textContent = dir.name;
      const tag = document.createElement('span');
      tag.className = 'eff-item-tag';
      tag.textContent = dir.kind === 'launcher' ? '启动器' : '游戏目录';
      name.append(tag);
      const detail = document.createElement('div');
      detail.className = 'eff-item-target';
      detail.textContent = dir.path;
      detail.title = dir.path;
      main.append(name, detail);
      const actions = document.createElement('div');
      actions.className = 'eff-item-actions';
      const open = document.createElement('button');
      open.className = 'mc-button mc-button-quiet eff-small';
      open.textContent = '打开';
      open.addEventListener('click', () => {
        void api?.efficiency.openMinecraftDirectory(dir.id)
          .then((result) => showStatus(result.message, !result.ok))
          .catch((error: unknown) => showStatus(error instanceof Error ? error.message : String(error), true));
      });
      const remove = document.createElement('button');
      remove.className = 'mc-button mc-button-quiet eff-small';
      remove.textContent = '移除';
      remove.addEventListener('click', () => {
        if (!window.confirm(`从目录列表中移除「${dir.name}」？它带出来的快捷项会一起移除，本地文件夹不会被删除。`)) return;
        void api?.efficiency.removeMinecraftDirectory(dir.id)
          .then((next) => { state = next; refreshStats(); renderMinecraft(); })
          .catch(() => undefined);
      });
      actions.append(open, remove);
      row.append(icon, main, actions);
      list.append(row);
    }
  }
  const gameCount = state.minecraftDirs.filter((dir) => dir.kind === 'game').length;
  const launcherCount = state.minecraftDirs.filter((dir) => dir.kind === 'launcher').length;
  if (gameCount || launcherCount) {
    const summary = document.createElement('div');
    summary.className = 'mc-hint eff-block-hint';
    summary.textContent = `${gameCount} 个游戏目录 · ${launcherCount} 个启动器；搜索面板里输入“MC”“PCL2”“HMCL”就能直达。`;
    list.append(summary);
  }
}

function clipboardRows(): void {
  const list = $('eff-clipboard-list');
  if (!list) return;
  list.textContent = '';
  if (!state.clipboard.length) {
    const empty = document.createElement('div');
    empty.className = 'eff-empty';
    empty.textContent = '还没有剪贴板记录。复制文字后会自动收录，也可以在上方钉住常用片段。';
    list.append(empty);
    return;
  }
  const entries = [...state.clipboard].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.createdAt.localeCompare(a.createdAt));
  for (const entry of entries) {
    const row = document.createElement('div');
    row.className = 'eff-item clip-item';
    const icon = document.createElement('div');
    icon.className = 'eff-item-icon';
    icon.textContent = entry.pinned ? '📌' : '▤';
    const main = document.createElement('div');
    main.className = 'eff-item-main';
    const text = document.createElement('div');
    text.className = 'eff-clip-text';
    text.textContent = entry.text;
    main.append(text);
    const actions = document.createElement('div');
    actions.className = 'eff-item-actions';
    const copy = document.createElement('button');
    copy.className = 'mc-button mc-button-quiet eff-small';
    copy.textContent = '复制';
    copy.addEventListener('click', () => {
      void api?.efficiency.clipboardCopy(entry.id)
        .then((result) => showStatus(result.message, !result.ok))
        .catch(() => undefined);
    });
    const pin = document.createElement('button');
    pin.className = 'mc-button mc-button-quiet eff-small';
    pin.textContent = entry.pinned ? '取消钉' : '钉住';
    pin.addEventListener('click', () => {
      void api?.efficiency.clipboardPin(entry.id)
        .then((next) => { state = next; refreshStats(); clipboardRows(); })
        .catch(() => undefined);
    });
    const remove = document.createElement('button');
    remove.className = 'mc-button mc-button-danger eff-small';
    remove.textContent = '删';
    remove.addEventListener('click', () => {
      void api?.efficiency.clipboardRemove(entry.id)
        .then((next) => { state = next; refreshStats(); clipboardRows(); })
        .catch(() => undefined);
    });
    actions.append(copy, pin, remove);
    row.append(icon, main, actions);
    list.append(row);
  }
}

function renderToggles(): void {
  if (!settings) return;
  const pairs: Array<[string, boolean]> = [
    ['eff-toggle-orb', settings.orbEnabled],
    ['eff-toggle-fullscreen', settings.dockAutoHideFullscreen],
  ];
  for (const [id, value] of pairs) {
    const button = $(id);
    if (!button) continue;
    button.classList.toggle('active', value);
    button.textContent = value ? '开' : '关';
  }
}


function renderOrbs(): void {
  const list = $('eff-orb-list');
  if (!list || !settings) return;
  list.textContent = '';
  const functions = settings.orbFunctions;
  functions.forEach((action, index) => {
    const row = document.createElement('div');
    row.className = 'eff-orb-row';
    const badge = document.createElement('span');
    badge.className = 'eff-orb-index';
    const badgeIcon = document.createElement('img');
    badgeIcon.className = 'eff-orb-icon';
    badgeIcon.src = ORB_IMAGES[action];
    badgeIcon.alt = '';
    badge.appendChild(badgeIcon);
    const select = document.createElement('select');
    select.className = 'mc-input eff-orb-select';
    for (const option of ORB_ACTIONS) {
      const item = document.createElement('option');
      item.value = option;
      item.textContent = EFFICIENCY_ACTION_LABELS[option];
      if (option === action) item.selected = true;
      if (functions.includes(option) && option !== action) item.disabled = true;
      select.append(item);
    }
    select.addEventListener('change', () => {
      const next = [...functions];
      next[index] = select.value as EfficiencyAction;
      void saveOrbFunctions(next);
    });
    const up = document.createElement('button');
    up.type = 'button';
    up.className = 'mc-button mc-button-quiet eff-small';
    up.textContent = '↑';
    up.title = '向前挪一个位置';
    up.disabled = index === 0;
    up.addEventListener('click', () => {
      const next = [...functions];
      [next[index - 1], next[index]] = [next[index] as EfficiencyAction, next[index - 1] as EfficiencyAction];
      void saveOrbFunctions(next);
    });
    const down = document.createElement('button');
    down.type = 'button';
    down.className = 'mc-button mc-button-quiet eff-small';
    down.textContent = '↓';
    down.title = '向后挪一个位置';
    down.disabled = index === functions.length - 1;
    down.addEventListener('click', () => {
      const next = [...functions];
      [next[index], next[index + 1]] = [next[index + 1] as EfficiencyAction, next[index] as EfficiencyAction];
      void saveOrbFunctions(next);
    });
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'mc-button mc-button-danger eff-small';
    remove.textContent = '移除';
    remove.disabled = functions.length <= 1;
    remove.addEventListener('click', () => {
      if (functions.length <= 1) { showStatus('至少保留一个悬浮球', true); return; }
      void saveOrbFunctions(functions.filter((_, itemIndex) => itemIndex !== index));
    });
    const label = document.createElement('span');
    label.className = 'eff-orb-order';
    label.textContent = `第 ${index + 1} 个`;
    row.append(label, badge, select, up, down, remove);
    list.append(row);
  });
  const composite = $('eff-orb-hint');
  if (composite) composite.textContent = `已用 ${functions.length} / ${ORB_ACTIONS.length} 个位置 · 按顺序沿弧线环绕`;
  const add = $<HTMLButtonElement>('eff-orb-add');
  if (add) add.disabled = functions.length >= ORB_ACTIONS.length;
}

async function saveOrbFunctions(next: EfficiencyAction[]): Promise<void> {
  try {
    assertOrbFunctions(next);
    settings = await api!.settings.update({ orbFunctions: next });
    renderOrbs();
    showStatus('悬浮球配置已保存，悬停史蒂夫即可看到');
  } catch (error) {
    showStatus(error instanceof Error ? error.message : String(error), true);
    renderOrbs();
  }
}

function bindHotkeyInput(input: HTMLInputElement, action: EfficiencyAction): void {
  input.addEventListener('keydown', (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape' || event.key === 'Backspace' || event.key === 'Delete') {
      input.value = '';
      pendingHotkeys[action] = '';
      return;
    }
    if (['Control', 'Alt', 'Shift', 'Meta', 'ControlLeft', 'ControlRight', 'AltLeft', 'AltRight', 'ShiftLeft', 'ShiftRight', 'MetaLeft', 'MetaRight'].includes(event.key)) return;
    const parts: string[] = [];
    if (event.ctrlKey) parts.push('Control');
    if (event.altKey) parts.push('Alt');
    if (event.shiftKey) parts.push('Shift');
    if (event.metaKey) parts.push('Super');
    if (!parts.length && !/^F\d{1,2}$/.test(event.key)) {
      showStatus('快捷键至少需要 Ctrl / Alt / Shift / Win 中的一个修饰键', true);
      return;
    }
    const key = event.key.length === 1 ? event.key.toUpperCase() : ({
      ' ': 'Space', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
      Escape: 'Esc', PageUp: 'PageUp', PageDown: 'PageDown', Home: 'Home', End: 'End',
    }[event.key] ?? event.key);
    parts.push(key);
    const accelerator = parts.join('+');
    input.value = accelerator;
    pendingHotkeys[action] = accelerator;
    const hint = $('eff-hotkey-hint');
    if (hint) hint.textContent = '改完记得点“保存快捷键”';
  });
}

function renderHotkeys(): void {
  const list = $('eff-hotkey-list');
  if (!list) return;
  list.textContent = '';
  for (const action of ORB_ACTIONS) {
    const row = document.createElement('div');
    row.className = 'eff-hotkey-row';
    const label = document.createElement('span');
    label.className = 'eff-hotkey-label';
    label.textContent = EFFICIENCY_ACTION_LABELS[action];
    const input = document.createElement('input');
    input.className = 'mc-input';
    input.readOnly = true;
    input.placeholder = '未绑定 · 点这里按组合键';
    input.value = pendingHotkeys[action] ?? '';
    input.dataset.hotkeyAction = action;
    bindHotkeyInput(input, action);
    const clear = document.createElement('button');
    clear.type = 'button';
    clear.className = 'mc-button mc-button-quiet eff-small';
    clear.textContent = '清除';
    clear.addEventListener('click', () => {
      input.value = '';
      pendingHotkeys[action] = '';
    });
    row.append(label, input, clear);
    list.append(row);
  }
}

async function saveHotkeys(): Promise<void> {
  try {
    assertEfficiencyHotkeys(pendingHotkeys);
    settings = await api!.settings.update({ hotkeys: pendingHotkeys });
    pendingHotkeys = settings.hotkeys;
    renderHotkeys();
    const hint = $('eff-hotkey-hint');
    if (hint) hint.textContent = '快捷键已保存；被其他软件占用的组合键不会生效';
    showStatus('快捷键已保存', false, true);
  } catch (error) {
    showStatus(error instanceof Error ? error.message : String(error), true, true);
  }
}

function renderAll(): void {
  refreshStats();
  renderFilter();
  renderItems();
  renderMinecraft();
  clipboardRows();
  renderToggles();
  renderOrbs();
  renderHotkeys();
}

async function reload(): Promise<void> {
  if (!api) return;
  try {
    const [nextState, nextSettings] = await Promise.all([
      api.efficiency.getState(),
      api.settings.get(),
    ]);
    state = nextState;
    settings = nextSettings;
    pendingHotkeys = nextSettings.hotkeys ?? {};
    renderAll();
  } catch (error) {
    showStatus(error instanceof Error ? error.message : String(error), true);
  }
}

async function runItem(item: EfficiencyItem, inline?: InlineCommand): Promise<void> {
  if (item.category === 'mc-command') {
    // 值就在列表那一行里选好了，这里只做校验和复制。
    const values = inline?.values();
    const problems = inline?.issues() ?? [];
    if (problems.length) {
      showStatus(`${problems.length} 个字段还不对：${problems[0]!.name} ${problems[0]!.problem}`, true);
      return;
    }
    const result = await api?.efficiency.copyCommand(item.id, values ?? {}).catch((error: unknown) => ({
      ok: false, message: error instanceof Error ? error.message : String(error),
    }));
    if (result) showStatus(result.message, !result.ok);
    return;
  }
  const result = await api?.efficiency.runItem(item.id).catch((error: unknown) => ({
    ok: false, message: error instanceof Error ? error.message : String(error),
  }));
  if (result) showStatus(result.message, !result.ok);
}

async function removeItem(item: EfficiencyItem): Promise<void> {
  const linked = item.category === 'mc-dir' || item.category === 'launch';
  if (!window.confirm(linked
    ? `删除快捷项「${item.name}」？对应的 MC 目录记录会一起移除，本地文件夹不会被删除。`
    : `删除快捷项「${item.name}」？只删这条记录，本地文件不会被删除。`)) return;
  try {
    state = await api!.efficiency.removeItem(item.id);
    renderAll();
    showStatus('已删除（本地文件保留）');
  } catch (error) {
    showStatus(error instanceof Error ? error.message : String(error), true);
  }
}

function targetHintFor(category: EfficiencyCategory): { placeholder: string; hint: string } {
  if (category === 'mc-command') {
    return { placeholder: '例如 /give @s diamond 64', hint: '点击后会直接复制指令到剪贴板，不会自动发送到游戏。' };
  }
  if (category === 'web') {
    return { placeholder: 'https://example.com', hint: '只支持 http/https 网址。' };
  }
  return { placeholder: 'C:\\路径\\程序.exe 或文件夹路径', hint: '可以修改名称、路径和备注；文件或文件夹不存在时，搜索结果会提示目标已失效。' };
}

let dialogFields: CommandField[] = [];

function currentTargetInput(): HTMLInputElement | null {
  return $<HTMLInputElement>('eff-target');
}

function updateCmdPreview(): void {
  const preview = $('eff-cmd-preview');
  const input = currentTargetInput();
  if (!preview || !input) return;
  preview.textContent = renderCommandWithFields(input.value, dialogFields);
}

function removeCmdField(field: CommandField): void {
  const input = currentTargetInput();
  if (!input) return;
  // 删字段 = 把占位还原成它的值，指令仍然是完整可用的一条。
  input.value = input.value.split(`$(${field.name})`).join(field.value);
  dialogFields = commandFieldsForTarget(input.value, dialogFields.filter((entry) => entry.name !== field.name));
  renderCmdFields();
  showStatus(`已把 $(${field.name}) 还原成固定文本`);
}

function commandKindLabel(kind: CommandFieldKind): string {
  return kind === 'number' ? '数字' : kind === 'list' ? '下拉' : kind === 'toggle' ? '开关' : '文本';
}

function defaultCommandConditionValue(field: CommandField): string {
  if (field.kind === 'list') return commandOptionValues(field.options)[0] ?? '';
  if (field.kind === 'toggle') {
    const on = field.onText?.trim() || 'true';
    const off = field.offText?.trim() || 'false';
    return field.value === off ? off : on;
  }
  if (field.kind === 'number') return field.value.trim() || '0';
  return field.value.trim();
}

function cmdFieldRow(field: CommandField): HTMLElement {
  const block = document.createElement('div');
  block.className = 'cmd-field';

  const head = document.createElement('div');
  head.className = 'cmd-field-head';

  const name = document.createElement('code');
  name.className = 'cmd-field-name';
  name.textContent = `$(${field.name})`;
  name.title = field.note ? `字段名：${field.name} · ${field.note}` : '正文里写的就是这一段；删字段会把它还原成固定文本';

  const kind = document.createElement('select');
  kind.className = 'mc-select cmd-field-kind';
  const kinds: Array<[CommandFieldKind, string]> = [['number', '数字'], ['text', '文本'], ['list', '下拉'], ['toggle', '开关']];
  for (const [optionValue, optionLabel] of kinds) {
    const option = document.createElement('option');
    option.value = optionValue;
    option.textContent = optionLabel;
    kind.append(option);
  }
  kind.value = field.kind;
  kind.addEventListener('change', () => {
    const next = kind.value as CommandFieldKind;
    field.kind = next;
    if (next === 'number') {
      field.step = field.step ?? 1;
      delete field.options;
      delete field.onText;
      delete field.offText;
      delete field.onNote;
      delete field.offNote;
    } else if (next === 'list') {
      delete field.step;
      delete field.min;
      delete field.max;
      delete field.onText;
      delete field.offText;
      delete field.onNote;
      delete field.offNote;
      const options = field.options?.length ? field.options : [field.value.trim() || '选项1', '选项2'];
      field.options = options;
      if (!commandOptionValues(options).includes(field.value)) field.value = commandOptionValues(options)[0] ?? '';
    } else if (next === 'toggle') {
      delete field.step;
      delete field.min;
      delete field.max;
      delete field.options;
      field.onText = field.onText?.trim() || 'true';
      field.offText = field.offText?.trim() || 'false';
      if (field.value !== field.onText && field.value !== field.offText) field.value = field.onText;
    } else {
      delete field.step;
      delete field.min;
      delete field.max;
      delete field.options;
      delete field.onText;
      delete field.offText;
      delete field.onNote;
      delete field.offNote;
    }
    renderCmdFields();
  });

  let refreshValueControl: (() => void) | undefined;

  let control: HTMLInputElement | HTMLSelectElement;
  if (field.kind === 'list' || field.kind === 'toggle') {
    const select = document.createElement('select');
    select.className = 'mc-select cmd-field-value';
    // 选项和开关词都写成「值 // 备注」：下拉里带出备注，取到的 value 永远只有值。
    refreshValueControl = () => {
      const parts = field.kind === 'toggle'
        ? [
            { value: field.offText?.trim() || 'false', note: field.offNote?.trim() ?? '' },
            { value: field.onText?.trim() || 'true', note: field.onNote?.trim() ?? '' },
          ]
        : (field.options ?? []).map((option) => splitCommandOption(option));
      select.textContent = '';
      for (const part of parts) {
        const entry = document.createElement('option');
        entry.value = part.value;
        entry.textContent = part.note ? `${part.value} · ${part.note}` : part.value;
        entry.title = part.note || part.value;
        select.append(entry);
      }
      if (!parts.some((part) => part.value === field.value)) field.value = parts[0]?.value ?? '';
      select.value = field.value;
    };
    refreshValueControl();
    select.addEventListener('change', () => {
      field.value = select.value;
      updateCmdPreview();
    });
    control = select;
  } else {
    const input = document.createElement('input');
    input.className = 'mc-input cmd-field-value';
    input.value = field.value;
    input.placeholder = field.kind === 'number' ? '默认数字' : '默认文本';
    input.spellcheck = false;
    input.autocomplete = 'off';
    input.addEventListener('input', () => {
      field.value = input.value;
      updateCmdPreview();
    });
    control = input;
  }

  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'mc-button mc-button-danger cmd-field-remove';
  remove.textContent = '×';
  remove.title = '删掉这个字段，指令里还原成固定文本';
  remove.addEventListener('click', () => removeCmdField(field));

  head.append(name, kind, control, remove);

  const detail = document.createElement('div');
  detail.className = 'cmd-field-detail';
  if (field.kind === 'number') {
    const numInput = (value: number | undefined, placeholder: string, onInput: (next: number | undefined) => void): HTMLInputElement => {
      const box = document.createElement('input');
      box.className = 'mc-input cmd-field-num';
      box.value = typeof value === 'number' && Number.isFinite(value) ? String(value) : '';
      box.placeholder = placeholder;
      box.spellcheck = false;
      box.inputMode = 'decimal';
      box.addEventListener('input', () => {
        const text = box.value.trim();
        onInput(text ? (Number.isFinite(Number(text)) ? Number(text) : undefined) : undefined);
        updateCmdPreview();
      });
      return box;
    };
    detail.append(text('最小'));
    detail.append(numInput(field.min, '不限', (next) => { if (next === undefined) delete field.min; else field.min = next; }));
    detail.append(text('最大'));
    detail.append(numInput(field.max, '不限', (next) => { if (next === undefined) delete field.max; else field.max = next; }));
    detail.append(text('步长'));
    const stepBox = numInput(field.step ?? 1, '1', (next) => {
      field.step = next === undefined || next === 0 ? 1 : Math.abs(next);
    });
    detail.append(stepBox);
    detail.append(text('超出范围不给复制'));
  } else if (field.kind === 'list') {
    // 每个选项一行：值 + 备注 + 删除，和开关的两个词一样各写各的。
    const rows: Array<{ value: HTMLInputElement; note: HTMLInputElement }> = [];
    const collect = (): string[] => rows
      .map((entry) => joinCommandOption(entry.value.value, entry.note.value))
      .filter((entry) => splitCommandOption(entry).value);
    const writeBack = (): void => {
      const next = collect();
      if (next.length) field.options = next;
      refreshValueControl?.();
      updateCmdPreview();
    };
    for (const raw of field.options ?? []) {
      const part = splitCommandOption(raw);
      const line = document.createElement('div');
      line.className = 'cmd-field-line';
      const optionValue = document.createElement('input');
      optionValue.className = 'mc-input cmd-field-option-value';
      optionValue.value = part.value;
      optionValue.maxLength = 40;
      optionValue.placeholder = '值';
      optionValue.spellcheck = false;
      optionValue.autocomplete = 'off';
      const optionNote = document.createElement('input');
      optionNote.className = 'mc-input cmd-field-option-note';
      optionNote.value = part.note;
      optionNote.placeholder = '备注（只显示给人看）';
      optionNote.maxLength = 40;
      optionNote.spellcheck = false;
      optionNote.autocomplete = 'off';
      const row = { value: optionValue, note: optionNote };
      rows.push(row);
      optionValue.addEventListener('input', writeBack);
      optionNote.addEventListener('input', writeBack);
      const drop = document.createElement('button');
      drop.type = 'button';
      drop.className = 'mc-button mc-button-quiet cmd-field-option-remove';
      drop.textContent = '×';
      drop.title = '删掉这个选项';
      drop.addEventListener('click', () => {
        if (rows.length <= 1) return;
        rows.splice(rows.indexOf(row), 1);
        field.options = collect();
        if (!commandOptionValues(field.options).includes(field.value)) {
          field.value = commandOptionValues(field.options)[0] ?? field.value;
        }
        renderCmdFields();
      });
      line.append(optionValue, optionNote, drop);
      detail.append(line);
    }
    const addLine = document.createElement('div');
    addLine.className = 'cmd-field-line';
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'mc-button mc-button-quiet cmd-field-option-add';
    add.textContent = '＋ 选项';
    add.addEventListener('click', () => {
      const next = `选项${(field.options?.length ?? 0) + 1}`;
      field.options = [...(field.options ?? []), next];
      field.value = next;
      renderCmdFields();
    });
    addLine.append(add);
    detail.append(addLine);
  } else if (field.kind === 'toggle') {
    // 两个词各自可改，后面跟一句只给人看的备注。
    const wordBox = (
      labelText: string,
      current: string,
      fallback: string,
      apply: (next: string) => void,
    ): HTMLElement => {
      const wrap = document.createElement('span');
      wrap.className = 'cmd-field-pair';
      wrap.append(text(labelText));
      const box = document.createElement('input');
      box.className = 'mc-input cmd-field-num cmd-field-word';
      box.value = current;
      box.placeholder = fallback;
      box.spellcheck = false;
      box.autocomplete = 'off';
      box.addEventListener('input', () => {
        apply(box.value.trim().slice(0, 24));
        updateCmdPreview();
      });
      box.addEventListener('change', () => {
        const next = box.value.trim().slice(0, 24) || fallback;
        box.value = next;
        apply(next);
        if (field.value !== (field.onText ?? '') && field.value !== (field.offText ?? '')) {
          field.value = field.onText ?? 'true';
        }
        refreshValueControl?.();
        updateCmdPreview();
      });
      wrap.append(box);
      return wrap;
    };
    const noteBox = (current: string, apply: (next: string | undefined) => void): HTMLElement => {
      const wrap = document.createElement('span');
      wrap.className = 'cmd-field-pair cmd-field-pair-wide';
      wrap.append(text('备注'));
      const box = document.createElement('input');
      box.className = 'mc-input cmd-field-num cmd-field-note';
      box.value = current;
      box.placeholder = '只给人看，不填进指令';
      box.spellcheck = false;
      box.autocomplete = 'off';
      box.addEventListener('input', () => apply(box.value.trim().slice(0, 40) || undefined));
      box.addEventListener('change', () => {
        refreshValueControl?.();
        updateCmdPreview();
      });
      wrap.append(box);
      return wrap;
    };
    const onLine = document.createElement('div');
    onLine.className = 'cmd-field-line';
    onLine.append(
      wordBox('开', field.onText ?? 'true', 'true', (next) => { field.onText = next || 'true'; }),
      noteBox(field.onNote ?? '', (next) => { field.onNote = next; }),
    );
    const offLine = document.createElement('div');
    offLine.className = 'cmd-field-line';
    offLine.append(
      wordBox('关', field.offText ?? 'false', 'false', (next) => { field.offText = next || 'false'; }),
      noteBox(field.offNote ?? '', (next) => { field.offNote = next; }),
    );
    detail.append(onLine, offLine);
  }

  // 字段备注：数字、下拉、开关、文本都能写，只给人看，不进指令。
  const fieldNoteLine = document.createElement('div');
  fieldNoteLine.className = 'cmd-field-line';
  fieldNoteLine.append(text('字段备注'));
  const fieldNoteBox = document.createElement('input');
  fieldNoteBox.className = 'mc-input cmd-field-note cmd-field-note-wide';
  fieldNoteBox.value = field.note ?? '';
  fieldNoteBox.maxLength = 40;
  fieldNoteBox.placeholder = '只给人看，不填进指令';
  fieldNoteBox.spellcheck = false;
  fieldNoteBox.autocomplete = 'off';
  fieldNoteBox.addEventListener('input', () => {
    field.note = fieldNoteBox.value.trim().slice(0, 40) || undefined;
    name.title = field.note ? `字段名：${field.name} · ${field.note}` : '正文里写的就是这一段；删字段会把它还原成固定文本';
  });
  fieldNoteBox.addEventListener('change', () => {
    refreshValueControl?.();
    updateCmdPreview();
  });
  fieldNoteLine.append(fieldNoteBox);
  detail.append(fieldNoteLine);

  // 显示条件：满足后才显示并参与复制；多条条件可选全部满足或任一满足。
  const otherFields = dialogFields.filter((entry) => entry.name !== field.name);
  const condBox = document.createElement('div');
  condBox.className = 'cmd-field-conditions';
  const rules = Array.isArray(field.conditions) ? field.conditions : [];
  const condHead = document.createElement('div');
  condHead.className = 'cmd-field-line cmd-field-condition-head';
  condHead.append(text('显示条件'));
  if (!rules.length) {
    condHead.append(text(otherFields.length ? '始终显示' : '没有其他字段，无法设置条件'));
  }
  const addCondition = document.createElement('button');
  addCondition.type = 'button';
  addCondition.className = 'mc-button mc-button-quiet cmd-field-cond-add';
  addCondition.textContent = '＋ 条件';
  addCondition.title = otherFields.length ? '添加一条显示条件' : '至少还需要另一个字段才能设置条件';
  addCondition.disabled = !otherFields.length || rules.length >= 8;
  addCondition.addEventListener('click', () => {
    const source = otherFields.find((entry) => entry.kind !== 'text') ?? otherFields[0];
    if (!source) return;
    field.conditions = [...(field.conditions ?? []), { field: source.name, value: defaultCommandConditionValue(source) }];
    if (!field.conditionMode) field.conditionMode = 'all';
    renderCmdFields();
  });
  condHead.append(addCondition);
  condBox.append(condHead);

  if (rules.length > 1) {
    const modeLine = document.createElement('div');
    modeLine.className = 'cmd-field-line cmd-field-cond-row';
    modeLine.append(text('该字段在'));
    const modeSelect = document.createElement('select');
    modeSelect.className = 'mc-select cmd-field-select cmd-field-cond-mode';
    for (const [value, label] of [['all', '全部条件满足时显示'], ['any', '任一条件满足时显示']] as const) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      modeSelect.append(option);
    }
    modeSelect.value = field.conditionMode === 'any' ? 'any' : 'all';
    modeSelect.addEventListener('change', () => {
      field.conditionMode = modeSelect.value === 'any' ? 'any' : 'all';
      updateCmdPreview();
    });
    modeLine.append(modeSelect);
    condBox.append(modeLine);
  }

  rules.forEach((rule: CommandFieldCondition, index: number) => {
    const row = document.createElement('div');
    row.className = 'cmd-field-line cmd-field-cond-row';
    row.append(text('当'));
    const sourceSelect = document.createElement('select');
    sourceSelect.className = 'mc-select cmd-field-select cmd-field-cond-source';
    for (const entry of otherFields) {
      const option = document.createElement('option');
      option.value = entry.name;
      option.textContent = `${entry.name} · ${commandKindLabel(entry.kind)}`;
      option.title = entry.note ? `${entry.name} · ${entry.note}` : entry.name;
      sourceSelect.append(option);
    }
    if (!otherFields.some((entry) => entry.name === rule.field) && otherFields[0]) {
      rule.field = otherFields[0].name;
      rule.value = defaultCommandConditionValue(otherFields[0]);
    }
    sourceSelect.value = rule.field;
    sourceSelect.addEventListener('change', () => {
      rule.field = sourceSelect.value;
      const nextSource = dialogFields.find((entry) => entry.name === rule.field);
      rule.value = nextSource ? defaultCommandConditionValue(nextSource) : '';
      renderCmdFields();
    });
    row.append(sourceSelect, text('等于'));

    const source = dialogFields.find((entry) => entry.name === rule.field);
    if (source && (source.kind === 'list' || source.kind === 'toggle')) {
      const choices = commandConditionChoices(source);
      const choiceValues = choices.map((choice) => choice.value);
      if (!choiceValues.includes(rule.value)) rule.value = choices[0]?.value ?? '';
      const valueSelect = document.createElement('select');
      valueSelect.className = 'mc-select cmd-field-select cmd-field-cond-value';
      for (const choice of choices) {
        const option = document.createElement('option');
        option.value = choice.value;
        option.textContent = choice.note ? `${choice.value} · ${choice.note}` : choice.value;
        option.title = choice.note || choice.value;
        valueSelect.append(option);
      }
      valueSelect.value = rule.value;
      valueSelect.addEventListener('change', () => {
        rule.value = valueSelect.value;
        updateCmdPreview();
      });
      row.append(valueSelect);
    } else {
      const valueInput = document.createElement('input');
      valueInput.className = 'mc-input cmd-field-cond-value';
      valueInput.value = rule.value;
      valueInput.placeholder = source?.kind === 'number' ? '等于这个数字' : '等于这段文字';
      valueInput.spellcheck = false;
      valueInput.autocomplete = 'off';
      valueInput.addEventListener('input', () => {
        rule.value = valueInput.value;
        updateCmdPreview();
      });
      row.append(valueInput);
    }

    const drop = document.createElement('button');
    drop.type = 'button';
    drop.className = 'mc-button mc-button-quiet cmd-field-cond-remove';
    drop.textContent = '×';
    drop.title = '删掉这条显示条件';
    drop.addEventListener('click', () => {
      const next = (field.conditions ?? []).filter((_, position) => position !== index);
      if (next.length) {
        field.conditions = next;
        if (next.length < 2) delete field.conditionMode;
      } else {
        delete field.conditions;
        delete field.conditionMode;
      }
      renderCmdFields();
    });
    row.append(drop);
    condBox.append(row);
  });
  detail.append(condBox);

  block.append(head, detail);
  return block;
}

function text(value: string): HTMLSpanElement {
  const span = document.createElement('span');
  span.className = 'cmd-field-tip';
  span.textContent = value;
  return span;
}

function renderCmdFields(): void {
  const box = $('eff-cmd');
  const list = $('eff-cmd-list');
  if (!box || !list) return;
  box.hidden = dialogCategory !== 'mc-command';
  if (box.hidden) {
    list.textContent = '';
    return;
  }
  const input = currentTargetInput();
  dialogFields = commandFieldsForTarget(input?.value ?? '', dialogFields);
  list.textContent = '';
  if (!dialogFields.length) {
    const empty = document.createElement('div');
    empty.className = 'cmd-edit-empty';
    empty.textContent = '还没有字段：可以点「从数字生成字段」，或选中一段数字后点「插入字段」。';
    list.append(empty);
  }
  for (const field of dialogFields) list.append(cmdFieldRow(field));
  updateCmdPreview();
}

function insertCmdField(): void {
  const input = currentTargetInput();
  if (!input) return;
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? start;
  const selected = input.value.slice(start, end).trim();
  const existing = parseCommandFieldNames(input.value);
  const selectedIsNumber = /^-?\d+(?:\.\d+)?$/.test(selected);
  // 先选类型再插：插进去就是那个类型，插完还能在行里改。
  const picked = $<HTMLSelectElement>('eff-cmd-kind')?.value;
  const kind: CommandFieldKind = picked === 'list' ? 'list' : picked === 'toggle' ? 'toggle' : picked === 'text' ? 'text' : 'number';
  let name: string;
  if (selected && !selectedIsNumber && isValidCommandFieldName(selected) && !existing.includes(selected)) {
    name = selected;
  } else {
    const prefix = kind === 'number' ? '数量' : kind === 'list' ? '选项' : kind === 'toggle' ? '开关' : '文本';
    let index = existing.filter((entry) => entry.startsWith(prefix)).length + 1;
    name = index === 1 ? prefix : `${prefix}${index}`;
    while (existing.includes(name)) { index += 1; name = index === 1 ? prefix : `${prefix}${index}`; }
  }
  const insertion = `$(${name})`;
  input.value = `${input.value.slice(0, start)}${insertion}${input.value.slice(end)}`;
  const caret = start + insertion.length;
  input.focus();
  input.setSelectionRange(caret, caret);
  const fresh: CommandField = kind === 'number'
    ? { name, kind, value: selectedIsNumber ? selected : '', step: 1 }
    : kind === 'list'
      ? { name, kind, value: '选项1', options: ['选项1', '选项2'] }
      : kind === 'toggle'
        ? { name, kind, value: 'true', onText: 'true', offText: 'false' }
        : { name, kind: 'text', value: '' };
  dialogFields = commandFieldsForTarget(input.value, [
    ...dialogFields.filter((field) => field.name !== name),
    fresh,
  ]);
  renderCmdFields();
  if (kind === 'number') {
    showStatus(selected ? `已把「${selected}」变成可编辑字段` : `已插入数字字段 $(${name})`);
  } else if (kind === 'text') {
    showStatus(`已插入文本字段 $(${name})，默认空白，复制时会记住上次填的内容`);
  } else {
    showStatus(`已插入${kind === 'list' ? '下拉' : '开关'}字段 $(${name})，选项在下面那一行改`);
  }
}

function cmdFieldsFromNumbers(): void {
  const input = currentTargetInput();
  if (!input) return;
  const { target, fields } = expandCommandNumbers(input.value);
  if (!fields.length) {
    showStatus('这条指令里没有可以拆出来的独立数字', true);
    return;
  }
  input.value = target;
  dialogFields = commandFieldsForTarget(target, [...dialogFields, ...fields]);
  renderCmdFields();
  showStatus(`已生成 ${fields.length} 个数字字段，默认值就是原来的数字`);
}

function setTargetLabel(category: EfficiencyCategory): void {
  const label = $('eff-target-label');
  if (!label) return;
  label.textContent = category === 'mc-command' ? '指令原文' : '目标';
}

function openEditor(item?: EfficiencyItem): void {
  const dialog = $<HTMLDialogElement>('eff-dialog');
  if (!dialog) return;
  editingId = item?.id;
  dialogCategory = item?.category ?? 'web';
  const title = $('eff-dialog-title');
  const name = $<HTMLInputElement>('eff-name');
  const target = $<HTMLInputElement>('eff-target');
  const note = $<HTMLInputElement>('eff-note');
  const hint = $('eff-dialog-hint');
  if (!title || !name || !target || !note || !hint) return;
  setTargetLabel(dialogCategory);
  dialogIcon = item?.icon;
  if (item) {
    title.textContent = `编辑 · ${item.name}`;
    name.value = item.name;
    target.value = item.target;
    note.value = item.note ?? '';
    const text = targetHintFor(item.category);
    target.placeholder = text.placeholder;
    dialogHint(item.category === 'mc-command'
      ? '「快捷复制」里的 MC 指令：改指令原文就是改整条指令，下面只是复制时可以现场填的段。'
      : text.hint);
  } else {
    title.textContent = `新建${EFFICIENCY_CATEGORY_LABELS[dialogCategory]}`;
    name.value = '';
    target.value = '';
    note.value = '';
    const text = targetHintFor(dialogCategory);
    target.placeholder = text.placeholder;
    hint.textContent = text.hint;
  }
  dialogFields = item?.category === 'mc-command' ? (item.fields ?? []).map((field) => ({ ...field })) : [];
  renderCmdFields();
  renderDialogIcon();
  dialog.showModal();
}

function openAdd(category: 'web' | 'mc-command'): void {
  const dialog = $<HTMLDialogElement>('eff-dialog');
  if (!dialog) return;
  editingId = undefined;
  dialogCategory = category;
  dialogIcon = undefined;
  const title = $('eff-dialog-title');
  const name = $<HTMLInputElement>('eff-name');
  const target = $<HTMLInputElement>('eff-target');
  const note = $<HTMLInputElement>('eff-note');
  const hint = $('eff-dialog-hint');
  if (!title || !name || !target || !note || !hint) return;
  setTargetLabel(category);
  title.textContent = `新建${EFFICIENCY_CATEGORY_LABELS[category]}`;
  name.value = '';
  target.value = '';
  note.value = '';
  target.placeholder = category === 'mc-command' ? '例如 /give @s diamond 64' : 'https://example.com';
  dialogHint(category === 'mc-command'
    ? '「快捷复制」可以放 MC 指令或常用命令：整条直接写在这里，默认原样复制；要现场填的段先点「插入字段」。'
    : '只支持 http/https 网址。');
  dialogFields = [];
  renderCmdFields();
  renderDialogIcon();
  dialog.showModal();
}

async function saveDialog(): Promise<void> {
  const name = $<HTMLInputElement>('eff-name')?.value.trim() ?? '';
  const target = $<HTMLInputElement>('eff-target')?.value.trim() ?? '';
  const note = $<HTMLInputElement>('eff-note')?.value.trim() ?? '';
  const iconText = $<HTMLInputElement>('eff-icon-text')?.value.trim() ?? '';
  const icon = dialogIcon?.startsWith('data:image/') ? dialogIcon : (iconText || undefined);
  if (!name || !target) {
    dialogHint('名称和目标不能为空', true);
    showStatus('名称和目标不能为空', true);
    return;
  }
  const category: EfficiencyCategory = editingId
    ? (state.items.find((item) => item.id === editingId)?.category ?? dialogCategory)
    : dialogCategory;
  try {
    const input = {
      name,
      target,
      note: note || undefined,
      icon,
      category,
      fields: category === 'mc-command' ? commandFieldsForTarget(target, dialogFields) : undefined,
    };
    if (editingId) await api!.efficiency.updateItem(editingId, input);
    else await api!.efficiency.addItem(input);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    dialogHint(message, true);
    showStatus(message, true);
    return;
  }
  $<HTMLDialogElement>('eff-dialog')?.close();
  await reload();
  showStatus(editingId ? '已保存' : '已添加，搜索面板马上就能搜到');
}

async function savePatch(patch: Partial<Settings>): Promise<void> {
  try {
    settings = await api!.settings.update(patch);
    renderToggles();
    showStatus('设置已保存');
  } catch (error) {
    showStatus(error instanceof Error ? error.message : String(error), true);
  }
}

async function scanMinecraft(): Promise<void> {
  const button = $<HTMLButtonElement>('eff-scan-mc');
  if (button) button.disabled = true;
  showStatus('正在扫描桌面快捷方式和磁盘…');
  try {
    const result = await api!.efficiency.scanMinecraft();
    state = await api!.efficiency.getState();
    renderAll();
    showStatus(result.message, !result.ok);
  } catch (error) {
    showStatus(error instanceof Error ? error.message : String(error), true);
  } finally {
    if (button) button.disabled = false;
  }
}

async function addMinecraft(kind: 'game' | 'launcher'): Promise<void> {
  try {
    const result = await api!.efficiency.addMinecraftDirectory(kind);
    if (!result.ok) { showStatus(result.message); return; }
    state = await api!.efficiency.getState();
    renderAll();
    showStatus(result.message);
  } catch (error) {
    showStatus(error instanceof Error ? error.message : String(error), true);
  }
}

async function pick(kind: 'app' | 'file' | 'folder'): Promise<void> {
  try {
    const result = await api!.efficiency.pick(kind);
    if (!result.ok) { showStatus(result.message); return; }
    state = await api!.efficiency.getState();
    renderAll();
    showStatus(result.message);
  } catch (error) {
    showStatus(error instanceof Error ? error.message : String(error), true);
  }
}

async function previewSearch(query: string): Promise<void> {
  const list = $('eff-search-results');
  if (!list) return;
  const seq = ++searchSequence;
  if (!query.trim()) {
    list.textContent = '';
    const hint = document.createElement('div');
    hint.className = 'eff-empty compact';
    hint.textContent = '输入关键词后在这里预览搜索结果。中文、全拼默认可用。';
    list.append(hint);
    return;
  }
  const results = await api!.efficiency.search(query).catch(() => []);
  if (seq !== searchSequence) return;
  list.textContent = '';
  if (!results.length) {
    const empty = document.createElement('div');
    empty.className = 'eff-empty compact';
    empty.textContent = '没有匹配结果。';
    list.append(empty);
    return;
  }
  for (const result of results) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'eff-search-row';
    const icon = document.createElement('span');
    icon.className = 'eff-item-icon';
    paintEffIcon(icon, result.icon, ICONS[result.category] ?? '✦');
    const main = document.createElement('span');
    main.className = 'eff-item-main';
    const name = document.createElement('span');
    name.className = 'eff-item-name';
    name.textContent = result.name;
    const tag = document.createElement('span');
    tag.className = 'eff-item-tag';
    tag.textContent = categoryLabel(result.category);
    name.append(tag);
    const detail = document.createElement('span');
    detail.className = 'eff-item-target';
    detail.textContent = result.detail;
    main.append(name, detail);
    row.append(icon, main);
    row.addEventListener('click', () => void executeSearchResult(result));
    list.append(row);
  }
}

async function executeSearchResult(result: EfficiencySearchResult): Promise<void> {
  if (!api) return;
  if (result.builtin) {
    if (result.builtin === 'boost') {
      const boost = await api.efficiency.boostSafe().catch((error: unknown) => ({
        ok: false, message: error instanceof Error ? error.message : String(error),
      }));
      if ('mode' in boost) showStatus(boost.message);
      else showStatus(boost.message, true);
      return;
    }
    if (result.builtin === 'dashboard') { showStatus('已经在小屋里'); return; }
    if (result.builtin === 'clipboard') { activeSection = 'clipboard'; setSections(); return; }
    if (result.builtin === 'capture' || result.builtin === 'ocr' || result.builtin === 'color') {
      const started = await api.efficiency.runBuiltin(result.builtin).catch((error: unknown) => ({
        ok: false, message: error instanceof Error ? error.message : String(error),
      }));
      showStatus(started.message, !started.ok);
      return;
    }
  }
  if (!result.itemId) return;
  const run = await api.efficiency.runItem(result.itemId).catch((error: unknown) => ({
    ok: false, message: error instanceof Error ? error.message : String(error),
  }));
  showStatus(run.message, !run.ok);
}

function bind(): void {
  if (!root) return;
  for (const input of root.querySelectorAll<HTMLInputElement>('input')) input.spellcheck = false;
  root.addEventListener('click', (event) => {
    const section = (event.target as HTMLElement).closest<HTMLElement>('[data-eff-section]');
    if (section?.dataset.effSection) {
      activeSection = section.dataset.effSection as typeof activeSection;
      setSections();
      return;
    }
    const pickKind = (event.target as HTMLElement).closest<HTMLElement>('[data-eff-pick]')?.dataset.effPick;
    if (pickKind) { void pick(pickKind as 'app' | 'file' | 'folder'); return; }
    const open = (event.target as HTMLElement).closest<HTMLElement>('[data-eff-open]')?.dataset.effOpen;
    if (open === 'web' || open === 'mc-command') { openAdd(open); return; }
  });
  $('eff-open-dock')?.addEventListener('click', () => {
    void (async () => {
      try {
        if (!settings?.dockEnabled) settings = await api!.settings.update({ dockEnabled: true });
        await api!.efficiency.setDockVisible(true);
        showStatus('搜索面板已打开');
      } catch (error) {
        showStatus(error instanceof Error ? error.message : String(error), true);
      }
    })();
  });
  $('eff-toggle-orb')?.addEventListener('click', () => void savePatch({ orbEnabled: !settings?.orbEnabled }));
  $('eff-toggle-fullscreen')?.addEventListener('click', () => void savePatch({ dockAutoHideFullscreen: !settings?.dockAutoHideFullscreen }));
  $('eff-orb-add')?.addEventListener('click', () => {
    if (!settings) return;
    if (settings.orbFunctions.length >= ORB_ACTIONS.length) { showStatus(`最多 ${ORB_ACTIONS.length} 个悬浮球`, true); return; }
    const unused = ORB_ACTIONS.find((action) => !settings!.orbFunctions.includes(action));
    if (!unused) { showStatus('可选的功能已经全部放上去了', true); return; }
    void saveOrbFunctions([...settings.orbFunctions, unused]);
  });
  $('eff-save-hotkeys')?.addEventListener('click', () => void saveHotkeys());
  $('eff-clear-hotkeys')?.addEventListener('click', () => {
    pendingHotkeys = {};
    renderHotkeys();
    const hint = $('eff-hotkey-hint');
    if (hint) hint.textContent = '已全部清空，点保存后生效';
  });
  $('eff-scan-mc')?.addEventListener('click', () => void scanMinecraft());
  $('eff-add-game')?.addEventListener('click', () => void addMinecraft('game'));
  $('eff-add-launcher')?.addEventListener('click', () => void addMinecraft('launcher'));
  $('eff-snippet-add')?.addEventListener('click', () => {
    const input = $<HTMLInputElement>('eff-snippet-input');
    if (!input?.value.trim()) return;
    void api?.efficiency.clipboardSnippet(input.value.trim()).then((next) => {
      state = next;
      input.value = '';
      refreshStats();
      clipboardRows();
      showStatus('片段已钉住');
    }).catch((error: unknown) => showStatus(error instanceof Error ? error.message : String(error), true));
  });
  $('eff-snippet-input')?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); $('eff-snippet-add')?.click(); }
  });
  $('eff-clipboard-clear')?.addEventListener('click', () => {
    void api?.efficiency.clipboardClear().then((next) => {
      state = next;
      refreshStats();
      clipboardRows();
      showStatus('已清空未固定记录');
    }).catch(() => undefined);
  });
  const preview = $<HTMLInputElement>('eff-search-preview');
  preview?.addEventListener('input', () => void previewSearch(preview.value));
  const dialog = $<HTMLDialogElement>('eff-dialog');
  $('eff-dialog-cancel')?.addEventListener('click', () => dialog?.close());
  const iconText = $<HTMLInputElement>('eff-icon-text');
  iconText?.addEventListener('input', () => {
    dialogIcon = iconText.value.trim() || undefined;
    renderDialogIcon();
  });
  $('eff-icon-pick')?.addEventListener('click', () => $<HTMLInputElement>('eff-icon-file')?.click());
  $<HTMLInputElement>('eff-icon-file')?.addEventListener('change', (event) => {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (file) pickIconFile(file);
  });
  $('eff-icon-clear')?.addEventListener('click', () => {
    dialogIcon = undefined;
    if (iconText) iconText.value = '';
    renderDialogIcon();
  });
  $<HTMLInputElement>('eff-target')?.addEventListener('input', () => {
    dialogFields = commandFieldsForTarget($<HTMLInputElement>('eff-target')?.value ?? '', dialogFields);
    renderCmdFields();
  });
  $('eff-cmd-numbers')?.addEventListener('click', () => cmdFieldsFromNumbers());
  $('eff-cmd-insert')?.addEventListener('click', () => insertCmdField());
  $('eff-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    void saveDialog();
  });
  dialog?.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
  const list = $('eff-search-results');
  if (list) {
    const hint = document.createElement('div');
    hint.className = 'eff-empty compact';
    hint.textContent = '输入关键词后在这里预览搜索结果。中文、全拼默认可用。';
    list.append(hint);
  }
}

export async function mountEfficiencyPage(): Promise<void> {
  if (mounted) return;
  root = document.getElementById('efficiency-root') ?? undefined;
  if (!root) return;
  mounted = true;
  root.innerHTML = template();
  bind();
  setSections();
  await reload();
  api?.events.onEfficiencyChanged((next) => {
    state = next;
    refreshStats();
    renderItems();
    renderMinecraft();
    clipboardRows();
    if (activeSection === 'search') void previewSearch($<HTMLInputElement>('eff-search-preview')?.value ?? '');
  });
  api?.events.onEfficiencyToast((message) => showStatus(message));
}

export async function refreshEfficiencyPage(): Promise<void> {
  if (!mounted) await mountEfficiencyPage();
  else await reload();
}

