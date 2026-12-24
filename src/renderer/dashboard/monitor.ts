// 「存档监控」页签：展示 Minecraft 配套模组推送的容器快照、阈值状态，并提供开关/重复提醒设置。
import type { McMonitorEntry, McMonitorRuleSnapshot, McMonitorState } from '../../shared/mc-monitor';
import { MC_MONITOR_HOST, MC_MONITOR_PORT, ruleUnitSuffix } from '../../shared/mc-monitor';
import './monitor.css';

const api = window.petAPI;
let root: HTMLElement | null = null;
let mounted = false;
let current: McMonitorState | null = null;
let hintText = '';
let hintTone: 'hint' | 'error' = 'hint';
let busy = false;

// 静态骨架引用
let statusBadge: HTMLElement | null = null;
let statusMeta: HTMLElement | null = null;
let statusDetail: HTMLElement | null = null;
let toggleButton: HTMLButtonElement | null = null;
let repeatInput: HTMLInputElement | null = null;
let saveButton: HTMLButtonElement | null = null;
let hintNode: HTMLElement | null = null;
let listNode: HTMLElement | null = null;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function formatTime(iso: string | null): string {
  if (!iso) return '尚未收到';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function sourceLabel(entry: McMonitorEntry): string {
  if (entry.containerType === 'rs' || entry.source === 'rs') return '精致存储网络';
  if (entry.source === 'player') return '玩家背包';
  if (entry.source === 'backpack') return '精妙背包';
  return entry.containerType === 'block' ? '容器' : entry.containerType;
}

function ruleSuffix(rule: McMonitorRuleSnapshot): string {
  return ruleUnitSuffix(rule);
}

function renderRule(rule: McMonitorRuleSnapshot): HTMLElement {
  const suffix = ruleSuffix(rule);
  const row = el('div', 'monitor-rule');
  const state = !rule.applicable ? 'off' : rule.triggered ? 'triggered' : 'ok';
  const statusLabel = state === 'off' ? '不适用' : state === 'triggered' ? '已触发' : '正常';
  const name = el('div', 'monitor-rule-name', rule.label);
  name.title = `${rule.label} · ${rule.op === 'above' ? '多于' : '低于'} ${rule.threshold}${suffix}`;
  const value = el('div', 'monitor-rule-value', `${rule.value}${suffix}`);
  value.classList.add(`is-${state}`);
  const cond = el('div', 'monitor-rule-cond', `${rule.op === 'above' ? '多于' : '低于'} ${rule.threshold}${suffix}`);
  const badge = el('span', `monitor-rule-state is-${state}`, statusLabel);
  row.append(name, value, cond, badge);
  return row;
}

function renderMonitor(entry: McMonitorEntry): HTMLElement {
  const card = el('div', 'monitor-card');
  if (entry.conflict) card.classList.add('is-conflict');
  if (!entry.available) card.classList.add('is-offline');

  const head = el('div', 'monitor-card-head');
  const titleWrap = el('div', 'monitor-card-title-wrap');
  const title = el('div', 'monitor-card-title', entry.label);
  const meta = el('div', 'monitor-card-meta');
  const bits = [sourceLabel(entry), entry.mode === 'bind' ? '右键绑定生效' : '容器内生效'];
  if (entry.dimension) bits.push(entry.dimension);
  if (typeof entry.x === 'number' && typeof entry.y === 'number' && typeof entry.z === 'number') {
    bits.push(`${entry.x}, ${entry.y}, ${entry.z}`);
  }
  meta.textContent = bits.join(' · ');
  titleWrap.append(title, meta);
  head.append(titleWrap);

  const badges = el('div', 'monitor-card-badges');
  if (entry.conflict) badges.append(el('span', 'monitor-badge is-danger', '冲突'));
  if (!entry.available) badges.append(el('span', 'monitor-badge is-warn', '不可用'));
  if (!entry.conflict && entry.available) badges.append(el('span', 'monitor-badge is-ok', '监控中'));
  head.append(badges);
  card.append(head);

  if (entry.conflict && entry.conflictReason) {
    card.append(el('div', 'monitor-card-alert', `冲突原因：${entry.conflictReason}`));
  } else if (!entry.available) {
    card.append(el('div', 'monitor-card-alert', '容器所在区块未加载或方块已不存在，暂时无法读取数量。'));
  }

  if (entry.rules.length === 0) {
    card.append(el('div', 'mc-hint', entry.conflict ? '冲突解除前规则不会生效；解除后自动恢复。' : '这个监控器还没有设置监控规则。'));
  } else {
    const rules = el('div', 'monitor-rules');
    for (const rule of entry.rules) rules.append(renderRule(rule));
    card.append(rules);
  }
  return card;
}

function renderList(state: McMonitorState): void {
  if (!listNode) return;
  listNode.textContent = '';
  if (state.monitors.length === 0) {
    const empty = el('div', 'monitor-empty');
    empty.append(el('div', 'monitor-empty-title', state.connected ? '已连接，但还没有监控器' : '等待 Minecraft 模组连接'));
    empty.append(el('div', 'mc-hint', state.connected
      ? '在存档里用「史蒂夫监控器」右键空气设置目标，再选择容器内生效或右键容器绑定生效。'
      : `把配套模组 jar 放进整合包的 mods 文件夹，进入存档后会自动连接本机 ${MC_MONITOR_HOST}:${MC_MONITOR_PORT}。`));
    listNode.append(empty);
    return;
  }
  const sorted = [...state.monitors].sort((a, b) => {
    const rank = (entry: McMonitorEntry): number => (entry.conflict ? 0 : entry.available ? 1 : 2);
    return rank(a) - rank(b);
  });
  for (const entry of sorted) listNode.append(renderMonitor(entry));
}

function syncControls(state: McMonitorState): void {
  if (toggleButton) {
    toggleButton.textContent = state.enabled ? '已开启' : '已关闭';
    toggleButton.classList.toggle('is-on', state.enabled);
    toggleButton.classList.toggle('is-off', !state.enabled);
    toggleButton.disabled = busy;
    toggleButton.setAttribute('aria-pressed', state.enabled ? 'true' : 'false');
  }
  if (repeatInput && document.activeElement !== repeatInput) {
    repeatInput.value = String(state.repeatMinutes);
    repeatInput.disabled = !state.enabled || busy;
  }
  if (saveButton) saveButton.disabled = !state.enabled || busy;
  if (hintNode) {
    hintNode.textContent = hintText;
    hintNode.classList.toggle('is-error', hintTone === 'error');
  }
}

function applyState(state: McMonitorState): void {
  current = state;
  if (!root) return;
  if (statusBadge) {
    const status = !state.enabled ? '未启用' : state.connected ? '已连接' : state.listening ? '等待模组连接' : state.error ? '监听失败' : '未监听';
    statusBadge.textContent = status;
    statusBadge.className = `monitor-badge monitor-status-badge ${!state.enabled ? 'is-off' : state.connected ? 'is-ok' : state.error ? 'is-danger' : 'is-warn'}`;
  }
  if (statusMeta) {
    const parts: string[] = [];
    if (state.player) parts.push(`玩家：${state.player}`);
    if (state.world) parts.push(`存档：${state.world}`);
    parts.push(`最近快照：${formatTime(state.lastSnapshotAt)}`);
    statusMeta.textContent = parts.join(' · ');
  }
  if (statusDetail) {
    if (state.error) {
      statusDetail.textContent = state.error;
      statusDetail.classList.add('is-error');
    } else if (!state.enabled) {
      statusDetail.textContent = '存档监控已关闭，不监听模组推送，也不会触发提醒。';
      statusDetail.classList.remove('is-error');
    } else {
      statusDetail.textContent = `本机监听 ${MC_MONITOR_HOST}:${MC_MONITOR_PORT} · 每秒接收一次容器快照 · 当前监控器 ${state.monitors.length} 个`;
      statusDetail.classList.remove('is-error');
    }
  }
  syncControls(state);
  renderList(state);
}

function setHint(text: string, tone: 'hint' | 'error' = 'hint'): void {
  hintText = text;
  hintTone = tone;
  if (hintNode) {
    hintNode.textContent = hintText;
    hintNode.classList.toggle('is-error', hintTone === 'error');
  }
}

async function saveSettings(nextEnabled: boolean, repeatMinutes: number, doneText: string): Promise<void> {
  if (!api?.settings || busy || !current) return;
  busy = true;
  setHint('');
  if (current) syncControls(current);
  try {
    await api.settings.update({ mcMonitor: { enabled: nextEnabled, repeatMinutes } });
    hintTone = 'hint';
    hintText = doneText;
    await refreshMonitorPage();
  } catch (error) {
    hintTone = 'error';
    hintText = error instanceof Error ? error.message : '保存设置失败';
  } finally {
    busy = false;
    if (current) syncControls(current);
  }
}

function buildSkeleton(): void {
  if (!root || mounted) return;
  mounted = true;
  const page = el('div', 'monitor-page');
  if (!root.closest('.settings-embed')) {
    const head = el('div', 'mc-page-head');
    const headText = el('div');
    headText.append(el('div', 'mc-section-title', '存档监控'));
    headText.append(el('div', 'mc-hint', '配套模组会把当前存档里监控容器的物品、流体、能量数量每秒推送到桌宠；触发规则时史蒂夫会提醒你，同一监控器的多条触发规则会合并成一条，恢复后自动重置。'));
    head.append(headText);
    page.append(head);
  }

  // 连接状态卡
  const statusCard = el('section', 'mc-section monitor-card-block');
  const statusHead = el('div', 'monitor-status-head');
  statusBadge = el('span', 'monitor-badge monitor-status-badge is-off', '读取中');
  const statusTitle = el('div', 'monitor-card-title', '模组连接');
  const refreshBtn = el('button', 'mc-button mc-button-quiet monitor-refresh', '刷新');
  refreshBtn.type = 'button';
  refreshBtn.addEventListener('click', () => { void refreshMonitorPage(); });
  statusHead.append(statusTitle, statusBadge);
  statusMeta = el('div', 'monitor-status-meta', '正在读取状态…');
  statusDetail = el('div', 'monitor-status-detail', '');
  statusCard.append(statusHead, statusMeta, statusDetail, refreshBtn);
  page.append(statusCard);

  // 设置卡
  const settingsCard = el('section', 'mc-section monitor-card-block');
  settingsCard.append(el('div', 'monitor-card-title', '提醒设置'));
  const rows = el('div', 'monitor-setting-rows');

  const enableRow = el('div', 'monitor-setting-row');
  const enableText = el('div', 'monitor-setting-text');
  enableText.append(el('div', 'monitor-setting-label', '启用存档监控'));
  enableText.append(el('div', 'mc-hint', '关闭后不再监听 47800 端口，也不会弹出提醒。'));
  toggleButton = el('button', 'mc-button monitor-toggle', '读取中');
  toggleButton.type = 'button';
  toggleButton.addEventListener('click', () => {
    if (!current || busy) return;
    void saveSettings(!current.enabled, current.repeatMinutes, current.enabled ? '已关闭存档监控' : '已开启存档监控');
  });
  enableRow.append(enableText, toggleButton);
  rows.append(enableRow);

  const repeatRow = el('div', 'monitor-setting-row');
  const repeatText = el('div', 'monitor-setting-text');
  repeatText.append(el('div', 'monitor-setting-label', '未恢复时重复提醒'));
  repeatText.append(el('div', 'mc-hint', '规则持续触发、尚未恢复时每隔多少分钟再提醒一次；填 0 表示只提醒一次，恢复后重新计数。'));
  const repeatControls = el('div', 'monitor-repeat-controls');
  repeatInput = el('input', 'monitor-repeat-input');
  repeatInput.type = 'number';
  repeatInput.min = '0';
  repeatInput.max = '1440';
  repeatInput.step = '1';
  repeatInput.value = '0';
  repeatInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') saveButton?.click();
  });
  const unit = el('span', 'monitor-repeat-unit', '分钟');
  saveButton = el('button', 'mc-button mc-button-quiet monitor-save', '保存');
  saveButton.type = 'button';
  saveButton.addEventListener('click', () => {
    if (!current || busy) return;
    const raw = repeatInput?.value.trim() ?? '';
    if (!/^\d{1,4}$/.test(raw)) {
      setHint('重复提醒间隔请填 0–1440 的整数分钟', 'error');
      return;
    }
    const minutes = Math.max(0, Math.min(1440, Number(raw)));
    if (repeatInput) repeatInput.value = String(minutes);
    void saveSettings(current.enabled, minutes, minutes === 0 ? '已保存：未恢复时只提醒一次' : `已保存：未恢复时每 ${minutes} 分钟重复提醒`);
  });
  repeatControls.append(repeatInput, unit, saveButton);
  repeatRow.append(repeatText, repeatControls);
  rows.append(repeatRow);

  settingsCard.append(rows);
  hintNode = el('div', 'monitor-save-hint');
  settingsCard.append(hintNode);
  page.append(settingsCard);

  // 监控器列表
  const listCard = el('section', 'mc-section monitor-card-block');
  listCard.append(el('div', 'monitor-card-title', '监控中的容器'));
  listNode = el('div', 'monitor-list');
  listNode.append(el('div', 'mc-hint', '正在读取存档监控状态…'));
  listCard.append(listNode);
  page.append(listCard);

  root.textContent = '';
  root.append(page);
}

export async function refreshMonitorPage(): Promise<void> {
  if (!api?.mcMonitor) return;
  buildSkeleton();
  try {
    const state = await api.mcMonitor.state();
    if (state) applyState(state);
  } catch (error) {
    setHint(error instanceof Error ? error.message : '读取存档监控状态失败', 'error');
  }
}

export function mountMonitorPage(): void {
  root = document.getElementById('monitor-root');
  if (!root) return;
  buildSkeleton();
  if (!(root as HTMLElement & { __monitorBound?: boolean }).__monitorBound) {
    (root as HTMLElement & { __monitorBound?: boolean }).__monitorBound = true;
    api?.events.onMcMonitorState((state) => {
      if (!mounted) buildSkeleton();
      applyState(state);
    });
  }
  void refreshMonitorPage();
}