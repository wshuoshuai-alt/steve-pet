// 「扩展与工具」区（设置 → 连接与扩展）：跨 AI Agent 监控技能包下载（交给对应 Agent 自行安装）+ MC 存档监控模组下载。
// 这里不显示任何带真实用户名的本机路径，只展示通用安装目录模板。
import type { ExtensionActionResult, ExtensionsStatus, MonitorPackInfo } from '../../shared/contracts';
import './extensions.css';

const api = window.petAPI;

function byId<T extends HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

let packsBadge: HTMLElement | null = null;
let packsContainer: HTMLElement | null = null;
let packsHint: HTMLElement | null = null;
let copyButton: HTMLButtonElement | null = null;
let modVersion: HTMLElement | null = null;
let modHint: HTMLElement | null = null;
let downloadButton: HTMLButtonElement | null = null;
let busy = false;

function setHint(node: HTMLElement | null, text: string, tone: 'none' | 'ok' | 'error' = 'none'): void {
  if (!node) return;
  node.textContent = text;
  node.classList.toggle('is-ok', tone === 'ok');
  node.classList.toggle('is-error', tone === 'error');
}

function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function syncBusy(): void {
  if (copyButton) copyButton.disabled = busy;
  if (downloadButton) downloadButton.disabled = busy;
  for (const button of packsContainer?.querySelectorAll<HTMLButtonElement>('button[data-pack-id]') ?? []) {
    button.disabled = busy;
  }
}

function packCard(pack: MonitorPackInfo): HTMLElement {
  const card = document.createElement('div');
  card.className = 'extension-pack';
  const head = document.createElement('div');
  head.className = 'extension-pack-head';
  const title = document.createElement('div');
  title.className = 'extension-pack-title';
  title.textContent = pack.name;
  const badge = document.createElement('span');
  badge.className = 'extension-badge is-ok';
  badge.textContent = pack.badge || '技能包';
  const size = document.createElement('span');
  size.className = 'extension-pack-size';
  size.textContent = formatSize(pack.size);
  head.append(title, badge, size);

  const desc = document.createElement('div');
  desc.className = 'mc-hint';
  desc.textContent = pack.description;

  const pathRow = document.createElement('div');
  pathRow.className = 'extension-pack-path';
  const label = document.createElement('span');
  label.textContent = '通用安装位置';
  const code = document.createElement('code');
  code.textContent = pack.installPath;
  pathRow.append(label, code);

  const note = document.createElement('div');
  note.className = 'extension-pack-note';
  note.textContent = [pack.installPathNote, pack.hookNote].filter(Boolean).join(' · ');

  const actions = document.createElement('div');
  actions.className = 'extension-pack-actions';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'mc-button mc-button-quiet eff-small';
  button.dataset.packId = pack.id;
  button.textContent = `下载技能包（${pack.fileName}）`;
  button.title = '下载后把这个 zip 交给对应 AI Agent，并告诉它「按包里的 INSTALL.md 帮我安装」';
  actions.append(button);

  card.append(head, desc, pathRow, note, actions);
  return card;
}

function renderPacks(status: ExtensionsStatus): void {
  const packs = status.packs ?? [];
  if (packsBadge) {
    packsBadge.textContent = packs.length ? `${packs.length} 个可下载包` : '缺少技能包';
    packsBadge.classList.toggle('is-ok', packs.length > 0);
    packsBadge.classList.toggle('is-off', packs.length === 0);
  }
  if (packsContainer) {
    packsContainer.textContent = '';
    if (!packs.length) {
      const empty = document.createElement('div');
      empty.className = 'extension-hint is-error';
      empty.textContent = '桌宠内置的监控技能包缺失，请重新安装桌宠。';
      packsContainer.append(empty);
    } else {
      for (const pack of packs) packsContainer.append(packCard(pack));
    }
  }
  if (packsHint) {
    if (!packs.length) setHint(packsHint, '没有找到技能包清单（integrations/stevepet-monitor-packs/manifest.json）', 'error');
    else setHint(packsHint, '下载后把 zip 交给对应 AI Agent，并告诉它「按包里的 INSTALL.md 帮我安装」。包内只写通用目录，由 Agent 自行解析到本机。');
  }
  if (modVersion) modVersion.textContent = `v${status.mod.version}`;
  if (modHint) {
    if (!status.mod.available) setHint(modHint, '桌宠内置的模组文件缺失，请重新安装桌宠', 'error');
    else {
      const size = formatSize(status.mod.size);
      setHint(modHint, `${size ? `${size} · ` : ''}Minecraft 1.20.1 Forge · 下载后把 ${status.mod.fileName} 放进整合包 mods 文件夹`, 'none');
    }
  }
}

async function refreshStatus(): Promise<void> {
  if (!api?.extensions) return;
  try {
    const status = await api.extensions.status();
    if (status) renderPacks(status);
  } catch (error) {
    setHint(packsHint, `读取扩展状态失败：${error instanceof Error ? error.message : String(error)}`, 'error');
    setHint(modHint, '读取扩展状态失败', 'error');
  }
}

async function runAction(
  button: HTMLButtonElement | null,
  hint: HTMLElement | null,
  action: () => Promise<ExtensionActionResult>,
  after?: () => Promise<void>,
): Promise<void> {
  if (busy) return;
  busy = true;
  syncBusy();
  try {
    const result = await action();
    setHint(hint, result.message, result.ok ? 'ok' : 'error');
    if (after) await after();
  } catch (error) {
    setHint(hint, error instanceof Error ? error.message : String(error), 'error');
  } finally {
    busy = false;
    syncBusy();
  }
}

export function mountExtensionsSection(): void {
  packsBadge = byId('extension-skill-badge');
  packsContainer = byId('extension-packs');
  packsHint = byId('extension-skill-hint');
  copyButton = byId<HTMLButtonElement>('extension-copy-prompt');
  modVersion = byId('extension-mod-version');
  modHint = byId('extension-mod-hint');
  downloadButton = byId<HTMLButtonElement>('extension-download-mod');
  if (!packsContainer || packsContainer.dataset.bound === '1') return;
  packsContainer.dataset.bound = '1';

  packsContainer.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-pack-id]');
    if (!button?.dataset.packId) return;
    void runAction(button, packsHint, async () => {
      if (!api?.extensions) throw new Error('扩展接口不可用');
      return api.extensions.downloadPack(button.dataset.packId!);
    });
  });
  copyButton?.addEventListener('click', () => {
    void runAction(copyButton, packsHint, async () => {
      if (!api?.extensions) throw new Error('扩展接口不可用');
      const result = await api.extensions.copyMonitorPrompt();
      return { ...result, message: `${result.message}，到 AI Agent 对话里粘贴发送即可（纯技能兜底时使用）` };
    });
  });
  downloadButton?.addEventListener('click', () => {
    void runAction(downloadButton, modHint, async () => {
      if (!api?.extensions) throw new Error('扩展接口不可用');
      return api.extensions.downloadMod();
    });
  });
  void refreshStatus();
}