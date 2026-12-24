// 「手机同步」页签：局域网直连配对（二维码 / 配对文本 / 设备解绑 / 启停同步）。
import type { SyncDeviceInfo, SyncUiState } from '../../shared/contracts';
import './sync.css';

const api = window.petAPI;
let root: HTMLElement | null = null;
let bound = false;
let current: SyncUiState | null = null;
let busy = false;
let actionHint = '';
let actionTone: 'hint' | 'error' = 'hint';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${date.getMonth() + 1}月${date.getDate()}日 ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

async function copyText(text: string, button: HTMLButtonElement): Promise<void> {
  let copied = false;
  try {
    await navigator.clipboard.writeText(text);
    copied = true;
  } catch {
    copied = false;
  }
  if (!copied) {
    const area = el('textarea', 'sync-copy-helper');
    area.value = text;
    document.body.appendChild(area);
    area.select();
    try { copied = document.execCommand('copy'); } catch { copied = false; }
    area.remove();
  }
  const original = button.textContent;
  button.textContent = copied ? '已复制' : '复制失败';
  window.setTimeout(() => { button.textContent = original; }, 1400);
}

function setHint(text: string, tone: 'hint' | 'error' = 'hint'): void {
  actionHint = text;
  actionTone = tone;
  draw();
}

async function runAction(action: () => Promise<SyncUiState>, done: string): Promise<void> {
  if (busy || !api?.sync) return;
  busy = true;
  setHint('');
  draw();
  try {
    current = await action();
    actionHint = done;
    actionTone = 'hint';
  } catch (error) {
    actionHint = error instanceof Error ? error.message : '操作没有成功，稍后再试';
    actionTone = 'error';
  } finally {
    busy = false;
    draw();
  }
}

function renderDevice(device: SyncDeviceInfo): HTMLElement {
  const row = el('div', 'sync-device');
  const info = el('div', 'sync-device-info');
  info.append(el('div', 'sync-device-name', device.name || '手机'));
  info.append(el('div', 'sync-device-meta', `上次在线：${formatTime(device.lastSeenAt)}`));
  const remove = el('button', 'mc-button mc-button-quiet sync-device-remove', '解绑');
  remove.type = 'button';
  remove.disabled = busy;
  remove.addEventListener('click', () => {
    if (!window.confirm(`解绑「${device.name || '手机'}」后，这台手机需要重新扫码配对。确定吗？`)) return;
    void runAction(() => api!.sync.removeDevice(device.id), '已解绑这台设备');
  });
  row.append(info, remove);
  return row;
}

function draw(): void {
  if (!root) return;
  root.textContent = '';
  const page = el('div', 'sync-page');

  const embedded = Boolean(root.closest('.settings-embed'));
  if (!embedded) {
    const head = el('div', 'mc-page-head sync-head');
    const headText = el('div');
    headText.append(el('div', 'mc-section-title', '手机同步'));
    headText.append(el('div', 'mc-hint', '手机和电脑连同一个 Wi-Fi（或电脑开热点给手机连），扫码直连。电脑是唯一权威：手机上的喂食、背包、陪伴、剪贴板操作会立刻生效到电脑，电脑上的变化也会实时推回手机；电脑关机时手机操作会排队，开机连上后自动补发。'));
    head.append(headText);
    page.append(head);
  }

  if (!current) {
    const loading = el('section', 'mc-section sync-card');
    loading.append(el('div', 'mc-hint', '正在读取同步服务状态…'));
    page.append(loading);
    root.append(page);
    return;
  }

  const state = current;
  const running = state.running;
  const statusText = running ? '运行中' : state.enabled ? (state.error ? '启动失败' : '未运行') : '已停用';

  // ---- 服务状态 ----
  const statusCard = el('section', 'mc-section sync-card sync-status-card');
  const statusRow = el('div', 'sync-row');
  const statusLeft = el('div', 'sync-row-main');
  const statusTitle = el('div', 'sync-status-title');
  statusTitle.append(el('span', `sync-badge ${running ? 'is-on' : state.enabled ? 'is-warn' : 'is-off'}`, statusText));
  statusTitle.append(el('span', 'sync-status-label', '同步服务'));
  statusLeft.append(statusTitle);
  const endpoint = running && state.port
    ? state.hosts.length > 0
      ? `${state.hosts[0]}:${state.port}`
      : `未检测到局域网地址（端口 ${state.port}）`
    : state.enabled ? '等待启动…' : '停用后手机无法连接电脑';
  statusLeft.append(el('div', 'sync-endpoint', endpoint));
  if (running && state.hosts.length > 1) {
    statusLeft.append(el('div', 'mc-hint', `其他可用地址：${state.hosts.slice(1).join('、')}`));
  }
  const toggle = el('button', `mc-button sync-toggle ${state.enabled ? 'mc-button-quiet' : ''}`, state.enabled ? '停用同步' : '启用同步');
  toggle.type = 'button';
  toggle.disabled = busy;
  toggle.addEventListener('click', () => {
    if (!state.enabled) {
      void runAction(() => api!.sync.setEnabled(true), '同步服务已启用');
    } else {
      if (!window.confirm('停用后手机将无法连接电脑，确定停用吗？')) return;
      void runAction(() => api!.sync.setEnabled(false), '同步服务已停用');
    }
  });
  statusRow.append(statusLeft, toggle);
  statusCard.append(statusRow);

  const meta = el('div', 'sync-meta');
  meta.append(el('span', 'sync-meta-chip', `已连接手机：${state.connected} 台`));
  meta.append(el('span', 'sync-meta-chip', `已配对设备：${state.devices.length} 台`));
  if (state.port) meta.append(el('span', 'sync-meta-chip', `端口：${state.port}`));
  statusCard.append(meta);

  if (state.error) statusCard.append(el('div', 'sync-error', `错误：${state.error}`));
  if (actionHint) statusCard.append(el('div', `sync-action-hint ${actionTone === 'error' ? 'is-error' : ''}`, actionHint));
  page.append(statusCard);

  // ---- 扫码配对 ----
  const pairCard = el('section', 'mc-section sync-card sync-pair-card');
  const pairHead = el('div', 'sync-card-head');
  pairHead.append(el('div', 'mc-section-title', '扫码配对'));
  const regen = el('button', 'mc-button mc-button-quiet sync-small', '重新生成配对码');
  regen.type = 'button';
  regen.disabled = busy || !running;
  regen.addEventListener('click', () => {
    if (!window.confirm('重新生成后，配对码会立即失效，所有已配对手机都要重新扫码。确定吗？')) return;
    void runAction(() => api!.sync.regenerateToken(), '配对码已更新，请用手机重新扫码');
  });
  pairHead.append(regen);
  pairCard.append(pairHead);

  const qrBox = el('div', 'sync-qr-box');
  if (state.qr) {
    const img = el('img', 'sync-qr');
    img.src = state.qr;
    img.alt = '手机配对二维码';
    qrBox.append(img);
  } else {
    qrBox.append(el('div', 'sync-qr-empty', !state.enabled
      ? '同步服务已停用，先点「启用同步」'
      : state.error
        ? '同步服务启动失败，先排查端口占用或防火墙'
        : '没有检测到局域网地址，请先连上 Wi-Fi 或开热点'));
  }
  pairCard.append(qrBox);

  const textRow = el('div', 'sync-pair-text-row');
  const textBox = el('div', 'sync-pair-text', state.pairingText || '（尚未生成配对信息）');
  textBox.title = state.pairingText;
  const copy = el('button', 'mc-button mc-button-quiet sync-small', '复制配对信息');
  copy.type = 'button';
  copy.disabled = !state.pairingText;
  copy.addEventListener('click', () => { void copyText(state.pairingText, copy); });
  textRow.append(textBox, copy);
  pairCard.append(textRow);

  const steps = el('ol', 'sync-steps');
  steps.append(el('li', '', '手机和电脑连同一个 Wi-Fi / 热点（不要连访客网络或开了设备隔离的网络）。'));
  steps.append(el('li', '', '打开手机上的史蒂夫 App → 扫码配对；扫不了就点「复制配对信息」粘贴进 App。'));
  steps.append(el('li', '', 'Windows 防火墙弹窗时点「允许访问」；如手机连不上，确认允许的端口是上面显示的端口（默认 39527 起）。'));
  pairCard.append(steps);
  page.append(pairCard);

  // ---- 已配对设备 ----
  const deviceCard = el('section', 'mc-section sync-card');
  deviceCard.append(el('div', 'mc-section-title', '已配对设备'));
  if (state.devices.length === 0) {
    deviceCard.append(el('div', 'mc-hint', '还没有手机配对过。扫码配对后会出现在这里，可单独解绑。'));
  } else {
    const list = el('div', 'sync-device-list');
    for (const device of [...state.devices].sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt))) {
      list.append(renderDevice(device));
    }
    deviceCard.append(list);
  }
  page.append(deviceCard);

  root.append(page);
}

export async function refreshSyncPage(): Promise<void> {
  if (!api?.sync) return;
  draw();
  try {
    current = await api.sync.state();
  } catch (error) {
    actionHint = error instanceof Error ? error.message : '读取同步状态失败';
    actionTone = 'error';
  }
  draw();
}

export function mountSyncPage(): void {
  root = document.getElementById('sync-root');
  if (!root) return;
  if (!bound) {
    bound = true;
    api?.events.onSyncChanged((state) => {
      current = state;
      draw();
    });
  }
  draw();
}