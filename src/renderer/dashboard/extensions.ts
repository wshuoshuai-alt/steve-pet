// 「扩展与工具」区（状态页底部）：豆包工作监控技能安装 / 口令复制，以及 Minecraft 存档监控模组下载入口。
import type { ExtensionActionResult, ExtensionsStatus } from '../../shared/contracts';
import './extensions.css';

const api = window.petAPI;

function byId<T extends HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

let skillBadge: HTMLElement | null = null;
let skillHint: HTMLElement | null = null;
let installButton: HTMLButtonElement | null = null;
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
  if (installButton) installButton.disabled = busy;
  if (copyButton) copyButton.disabled = busy;
  if (downloadButton) downloadButton.disabled = busy;
}

function renderStatus(status: ExtensionsStatus): void {
  if (skillBadge) {
    skillBadge.textContent = status.skill.installed ? '已安装' : '未安装';
    skillBadge.classList.toggle('is-ok', status.skill.installed);
    skillBadge.classList.toggle('is-off', !status.skill.installed);
  }
  if (skillHint) {
    if (!status.skill.bundled) setHint(skillHint, '桌宠内置技能文件缺失，请重新安装桌宠', 'error');
    else if (status.skill.installed) setHint(skillHint, `已安装到本机豆包用户技能目录 · ${status.skill.path}`, 'ok');
    else setHint(skillHint, `尚未安装到豆包，点击上方按钮安装到：${status.skill.path}`);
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
    if (status) renderStatus(status);
  } catch (error) {
    setHint(skillHint, `读取扩展状态失败：${error instanceof Error ? error.message : String(error)}`, 'error');
    setHint(modHint, '读取扩展状态失败', 'error');
  }
}

function showResult(target: HTMLElement | null, result: ExtensionActionResult): void {
  setHint(target, result.message, result.ok ? 'ok' : 'error');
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
    showResult(hint, result);
    if (after) await after();
  } catch (error) {
    setHint(hint, error instanceof Error ? error.message : String(error), 'error');
  } finally {
    busy = false;
    syncBusy();
  }
}

export function mountExtensionsSection(): void {
  skillBadge = byId('extension-skill-badge');
  skillHint = byId('extension-skill-hint');
  installButton = byId<HTMLButtonElement>('extension-install-skill');
  copyButton = byId<HTMLButtonElement>('extension-copy-prompt');
  modVersion = byId('extension-mod-version');
  modHint = byId('extension-mod-hint');
  downloadButton = byId<HTMLButtonElement>('extension-download-mod');
  if (!installButton || installButton.dataset.bound === '1') return;
  installButton.dataset.bound = '1';

  installButton.addEventListener('click', () => {
    void runAction(installButton, skillHint, async () => {
      if (!api?.extensions) throw new Error('扩展接口不可用');
      return api.extensions.installSkill();
    }, refreshStatus);
  });
  copyButton?.addEventListener('click', () => {
    void runAction(copyButton, skillHint, async () => {
      if (!api?.extensions) throw new Error('扩展接口不可用');
      const result = await api.extensions.copyMonitorPrompt();
      return { ...result, message: `${result.message}，到豆包工作模式对话里粘贴发送即可` };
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