// 「存档监控」页签：展示 Minecraft 配套模组推送的容器快照、阈值状态；支持开关/重复提醒/静音，
// 以及直接编辑监控规则（阈值、多于/低于、增删规则），规则经桌宠回发给模组写回存档。
import type {
  McMonitorCandidate, McMonitorEntry, McMonitorRuleInput, McMonitorRuleOp, McMonitorRuleSnapshot, McMonitorState,
} from '../../shared/mc-monitor';
import { MC_MONITOR_HOST, MC_MONITOR_PORT, ruleUnitSuffix } from '../../shared/mc-monitor';
import './monitor.css';

const api = window.petAPI;
let root: HTMLElement | null = null;
let mounted = false;
let current: McMonitorState | null = null;
let hintText = '';
let hintTone: 'hint' | 'error' = 'hint';
let busy = false;

interface RuleEditor {
  monitorId: string;
  /** 编辑已有规则时的下标；新增规则时为 null。 */
  index: number | null;
  op: McMonitorRuleOp;
  threshold: string;
  /** 新增规则时选中的候选键 `${type}|${id}|${unit}`。 */
  candidateKey: string;
}

let editor: RuleEditor | null = null;
let ruleBusy = false;
let ruleHintText = '';
let ruleHintTone: 'hint' | 'error' = 'hint';

// 静态骨架引用
let statusBadge: HTMLElement | null = null;
let statusMeta: HTMLElement | null = null;
let statusDetail: HTMLElement | null = null;
let toggleButton: HTMLButtonElement | null = null;
let repeatInput: HTMLInputElement | null = null;
let saveButton: HTMLButtonElement | null = null;
let hintNode: HTMLElement | null = null;
let ruleHintNode: HTMLElement | null = null;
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

function candidateSuffix(candidate: McMonitorCandidate): string {
  return ruleUnitSuffix({ type: candidate.type, unit: candidate.unit } as McMonitorRuleSnapshot);
}

function candidateKey(candidate: McMonitorCandidate): string {
  return `${candidate.type}|${candidate.id}|${candidate.unit}`;
}

function ruleKey(rule: McMonitorRuleInput): string {
  return `${rule.type}|${rule.id}|${rule.unit}`;
}

function ruleInputs(entry: McMonitorEntry): McMonitorRuleInput[] {
  return entry.rules.map((rule) => ({ type: rule.type, id: rule.id, op: rule.op, threshold: rule.threshold, unit: rule.unit }));
}

function parseThreshold(raw: string): number | null {
  const text = raw.trim();
  if (!/^-?\d{1,13}$/.test(text)) return null;
  const value = Number(text);
  if (!Number.isInteger(value) || Math.abs(value) > 1e12) return null;
  return value;
}

function setRuleHint(text: string, tone: 'hint' | 'error' = 'hint'): void {
  ruleHintText = text;
  ruleHintTone = tone;
  if (ruleHintNode) {
    ruleHintNode.textContent = ruleHintText;
    ruleHintNode.classList.toggle('is-error', ruleHintTone === 'error');
  }
}

function setHint(text: string, tone: 'hint' | 'error' = 'hint'): void {
  hintText = text;
  hintTone = tone;
  if (hintNode) {
    hintNode.textContent = hintText;
    hintNode.classList.toggle('is-error', hintTone === 'error');
  }
}

function rerender(): void {
  if (current) renderList(current);
}

function renderRule(entry: McMonitorEntry, rule: McMonitorRuleSnapshot, index: number): HTMLElement {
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

  const editable = entry.available && !entry.conflict;
  if (editable) {
    const actions = el('div', 'monitor-rule-actions');
    const editBtn = el('button', 'monitor-mini-btn', '编辑');
    editBtn.type = 'button';
    editBtn.disabled = ruleBusy;
    editBtn.addEventListener('click', () => {
      if (ruleBusy) return;
      editor = { monitorId: entry.id, index, op: rule.op, threshold: String(rule.threshold), candidateKey: '' };
      setRuleHint('');
      rerender();
    });
    const delBtn = el('button', 'monitor-mini-btn is-danger', '删除');
    delBtn.type = 'button';
    delBtn.disabled = ruleBusy;
    delBtn.addEventListener('click', () => {
      if (ruleBusy) return;
      if (entry.rules.length <= 1) {
        setRuleHint('至少保留 1 条规则；只想停用提醒可以点右上角「静音」。', 'error');
        return;
      }
      const next = ruleInputs(entry).filter((_, i) => i !== index);
      void submitRules(entry.id, next, `已删除规则「${rule.label}」`);
    });
    actions.append(editBtn, delBtn);
    row.append(actions);
  }
  return row;
}

function renderEditor(entry: McMonitorEntry): HTMLElement {
  if (!editor || editor.monitorId !== entry.id) return el('div');
  const wrap = el('div', 'monitor-rule-editor');
  const existing = editor.index !== null ? entry.rules[editor.index] : undefined;

  let labelText = existing ? existing.label : '新增规则';
  let unit = existing?.unit ?? '';
  let type: 'item' | 'fluid' | 'energy' = existing?.type ?? 'item';
  let id = existing?.id ?? '';

  if (editor.index === null) {
    const select = el('select', 'monitor-editor-select');
    const groups: Record<string, HTMLOptGroupElement> = {};
    for (const candidate of entry.candidates) {
      const groupLabel = candidate.type === 'item' ? '物品' : candidate.type === 'fluid' ? '流体' : '能量';
      const group = groups[candidate.type] ?? (() => {
        const g = document.createElement('optgroup');
        g.label = groupLabel;
        groups[candidate.type] = g;
        return g;
      })();
      const option = document.createElement('option');
      option.value = candidateKey(candidate);
      option.textContent = `${candidate.label}（当前 ${candidate.value}${candidateSuffix(candidate)}）`;
      group.append(option);
    }
    const groupList = Object.values(groups);
    if (groupList.length === 0) {
      wrap.append(el('div', 'mc-hint', '容器里暂时没有可添加的物品、流体或能量。'));
      const cancelOnly = el('button', 'monitor-mini-btn', '关闭');
      cancelOnly.type = 'button';
      cancelOnly.addEventListener('click', () => { editor = null; rerender(); });
      wrap.append(cancelOnly);
      return wrap;
    }
    if (!editor.candidateKey) editor.candidateKey = candidateKey(entry.candidates[0]!);
    const selected = entry.candidates.find((c) => candidateKey(c) === editor?.candidateKey) ?? entry.candidates[0]!;
    type = selected.type;
    id = selected.id;
    unit = selected.unit;
    labelText = selected.label;
    for (const group of groupList) select.append(group);
    select.value = candidateKey(selected);
    select.addEventListener('change', () => {
      if (!editor) return;
      const picked = entry.candidates.find((c) => candidateKey(c) === select.value);
      if (!picked) return;
      editor.candidateKey = select.value;
      // 切换目标时按该单位给一个合理默认阈值。
      if (picked.type === 'fluid') editor.threshold = picked.unit === 'bucket' ? '1' : '1000';
      else if (picked.type === 'energy') editor.threshold = '1000';
      else editor.threshold = '1';
      rerender();
    });
    wrap.append(el('div', 'monitor-editor-label', '目标（取自容器当前内容）'), select);
  } else {
    wrap.append(el('div', 'monitor-editor-label', `编辑规则：${labelText}`));
  }

  const controls = el('div', 'monitor-editor-controls');
  const opSelect = el('select', 'monitor-editor-select is-op');
  const above = document.createElement('option');
  above.value = 'above';
  above.textContent = '多于';
  const below = document.createElement('option');
  below.value = 'below';
  below.textContent = '低于';
  opSelect.append(above, below);
  opSelect.value = editor.op;

  const input = el('input', 'monitor-editor-input');
  input.type = 'text';
  input.inputMode = 'numeric';
  input.value = editor.threshold;
  const suffix = type === 'fluid' ? (unit === 'bucket' ? ' 桶' : ' mB') : type === 'energy' ? ' FE' : '';
  const unitNode = el('span', 'monitor-editor-unit', suffix);
  opSelect.addEventListener('change', () => {
    if (!editor) return;
    editor.op = opSelect.value === 'below' ? 'below' : 'above';
  });
  input.addEventListener('input', () => {
    if (!editor) return;
    editor.threshold = input.value;
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') saveBtn.click();
    if (event.key === 'Escape') { editor = null; setRuleHint(''); rerender(); }
  });
  controls.append(el('span', 'monitor-editor-prefix', type === 'energy' ? '能量' : '数量'), opSelect, input, unitNode);

  const buttons = el('div', 'monitor-editor-buttons');
  const saveBtn = el('button', 'mc-button mc-button-quiet monitor-editor-save', '保存');
  saveBtn.type = 'button';
  saveBtn.disabled = ruleBusy;
  saveBtn.addEventListener('click', () => {
    if (!editor || ruleBusy) return;
    const threshold = parseThreshold(editor.threshold);
    if (threshold === null) {
      setRuleHint('阈值请填 -1000000000000 到 1000000000000 之间的整数', 'error');
      return;
    }
    const op = editor.op;
    if (editor.index === null) {
      const picked = entry.candidates.find((c) => candidateKey(c) === editor?.candidateKey);
      if (!picked) {
        setRuleHint('请先选择要监控的目标', 'error');
        return;
      }
      const next: McMonitorRuleInput[] = [...ruleInputs(entry), { type: picked.type, id: picked.id, op, threshold, unit: picked.unit }];
      void submitRules(entry.id, next, `已添加规则「${picked.label}」`);
    } else {
      const next = ruleInputs(entry).map((rule, i) => (i === editor!.index ? { ...rule, op, threshold } : rule));
      void submitRules(entry.id, next, `已保存规则「${labelText}」`);
    }
  });
  const cancelBtn = el('button', 'monitor-mini-btn', '取消');
  cancelBtn.type = 'button';
  cancelBtn.disabled = ruleBusy;
  cancelBtn.addEventListener('click', () => {
    if (ruleBusy) return;
    editor = null;
    setRuleHint('');
    rerender();
  });
  buttons.append(saveBtn, cancelBtn);
  wrap.append(controls, buttons);
  return wrap;
}

async function submitRules(monitorId: string, rules: McMonitorRuleInput[], doneText: string): Promise<void> {
  if (!api?.mcMonitor || ruleBusy) return;
  ruleBusy = true;
  setRuleHint('正在把规则写回存档中的监控器…');
  rerender();
  try {
    const result = await api.mcMonitor.updateRules(monitorId, rules);
    if (result.ok) {
      editor = null;
      ruleBusy = false;
      setRuleHint(`${doneText}，约 1 秒后刷新读数`);
      await refreshMonitorPage();
    } else {
      ruleBusy = false;
      setRuleHint(result.message || '模组没有接受这次修改', 'error');
      rerender();
    }
  } catch (error) {
    ruleBusy = false;
    setRuleHint(error instanceof Error ? error.message : '保存规则失败', 'error');
    rerender();
  }
}

async function toggleMute(entry: McMonitorEntry, muted: boolean): Promise<void> {
  if (!api?.mcMonitor || ruleBusy) return;
  ruleBusy = true;
  setRuleHint('');
  rerender();
  try {
    const state = await api.mcMonitor.setMuted(entry.id, muted);
    ruleBusy = false;
    if (state) applyState(state);
    setRuleHint(muted ? `已静音「${entry.label}」：仍会显示读数，但不再弹提醒` : `已取消静音「${entry.label}」`);
    rerender();
  } catch (error) {
    ruleBusy = false;
    setRuleHint(error instanceof Error ? error.message : '切换静音失败', 'error');
    rerender();
  }
}

function renderMonitor(entry: McMonitorEntry, state: McMonitorState): HTMLElement {
  const muted = state.mutedIds.includes(entry.id);
  const card = el('div', 'monitor-card');
  if (entry.conflict) card.classList.add('is-conflict');
  if (!entry.available) card.classList.add('is-offline');
  if (muted) card.classList.add('is-muted');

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
  if (muted) badges.append(el('span', 'monitor-badge is-off', '已静音'));
  const muteBtn = el('button', `monitor-mini-btn monitor-mute-btn${muted ? '' : ' is-quiet'}`, muted ? '取消静音' : '静音');
  muteBtn.type = 'button';
  muteBtn.disabled = ruleBusy;
  muteBtn.title = '静音只影响桌宠提醒，不会修改或删除游戏里的监控规则';
  muteBtn.addEventListener('click', () => { void toggleMute(entry, !muted); });
  badges.append(muteBtn);
  head.append(badges);
  card.append(head);

  if (entry.conflict && entry.conflictReason) {
    card.append(el('div', 'monitor-card-alert', `冲突原因：${entry.conflictReason}`));
  } else if (!entry.available) {
    card.append(el('div', 'monitor-card-alert', '容器所在区块未加载或方块已不存在，暂时无法读取或修改规则。'));
  }

  const editable = entry.available && !entry.conflict;
  if (entry.rules.length === 0) {
    card.append(el('div', 'mc-hint', entry.conflict ? '冲突解除前规则不会生效；解除后自动恢复。' : '这个监控器还没有设置监控规则。'));
  } else {
    const rules = el('div', 'monitor-rules');
    entry.rules.forEach((rule, index) => {
      if (editable && editor && editor.monitorId === entry.id && editor.index === index) {
        rules.append(renderEditor(entry));
      } else {
        rules.append(renderRule(entry, rule, index));
      }
    });
    card.append(rules);
  }

  if (editable && editor && editor.monitorId === entry.id && editor.index === null) {
    card.append(renderEditor(entry));
  } else if (editable && !(editor && editor.monitorId === entry.id)) {
    const addBtn = el('button', 'monitor-add-rule', entry.candidates.length > 0 ? '＋ 添加规则' : '＋ 添加规则（容器里暂无可选内容）');
    addBtn.type = 'button';
    addBtn.disabled = ruleBusy || entry.candidates.length === 0;
    addBtn.addEventListener('click', () => {
      if (ruleBusy) return;
      const first = entry.candidates[0];
      if (!first) return;
      editor = {
        monitorId: entry.id,
        index: null,
        op: 'above',
        threshold: first.type === 'energy' ? '1000' : first.type === 'fluid' ? (first.unit === 'bucket' ? '1' : '1000') : '1',
        candidateKey: candidateKey(first),
      };
      setRuleHint('');
      rerender();
    });
    card.append(addBtn);
  } else if (!editable) {
    card.append(el('div', 'mc-hint', '当前监控器不可编辑：等容器区块加载、冲突解除或回到存档后再试。'));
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
  for (const entry of sorted) listNode.append(renderMonitor(entry, state));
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
  if (ruleHintNode) {
    ruleHintNode.textContent = ruleHintText;
    ruleHintNode.classList.toggle('is-error', ruleHintTone === 'error');
  }
}

function updateMonitorSummary(state: McMonitorState | null): void {
  const node = document.getElementById('settings-monitor-summary');
  if (!node) return;
  if (!state) {
    node.textContent = '正在读取存档监控状态…';
    return;
  }
  const status = !state.enabled
    ? '未启用'
    : state.connected
      ? '已连接'
      : state.error
        ? '监听失败'
        : state.listening
          ? '等待模组连接'
          : '未监听';
  const parts = [status];
  if (state.enabled) {
    parts.push(`监控器 ${state.monitors.length} 个`);
    const triggered = state.monitors.reduce(
      (total, entry) => total + entry.rules.filter((rule) => rule.applicable && rule.triggered).length,
      0,
    );
    if (triggered > 0) parts.push(`${triggered} 条触发中`);
    const conflicts = state.monitors.filter((entry) => entry.conflict).length;
    if (conflicts > 0) parts.push(`${conflicts} 个冲突`);
  }
  node.textContent = parts.join(' · ');
}

function applyState(state: McMonitorState): void {
  current = state;
  updateMonitorSummary(state);
  if (!root) return;
  // 编辑规则时暂停每秒重建列表，避免输入框被快照刷新打断；保存/取消后再同步最新状态。
  if (editor && !ruleBusy) {
    syncControls(state);
    return;
  }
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

async function saveSettings(nextEnabled: boolean, repeatMinutes: number, doneText: string): Promise<void> {
  if (!api?.settings || busy || !current) return;
  busy = true;
  setHint('');
  if (current) syncControls(current);
  try {
    // 设置整体替换：把当前静音列表一并带上，避免保存时被清空。
    await api.settings.update({ mcMonitor: { enabled: nextEnabled, repeatMinutes, muted: [...current.mutedIds] } });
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
  const listHead = el('div', 'monitor-list-head');
  listHead.append(el('div', 'monitor-card-title', '监控中的容器'));
  listHead.append(el('div', 'mc-hint', '规则改动会直接写回存档里的监控器（需模组 v1.1.0）；区块未加载或冲突中的监控器暂不可改。'));
  listCard.append(listHead);
  ruleHintNode = el('div', 'monitor-save-hint monitor-rule-hint');
  listCard.append(ruleHintNode);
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
    updateMonitorSummary(null);
    const summary = document.getElementById('settings-monitor-summary');
    if (summary) summary.textContent = '读取存档监控状态失败';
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