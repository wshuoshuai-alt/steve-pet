import { copyFile, mkdir, readFile, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ExtensionActionResult, ExtensionsStatus, MonitorPackInfo } from '../shared/contracts';

export const DOUBAO_SKILL_ID = 'stevepet-doubao-monitor';
export const DOUBAO_MONITOR_PROMPT = '开启桌宠监控';
export const MONITOR_MOD_VERSION = '1.1.1';
export const MONITOR_MOD_FILE = 'stevepet_monitor-1.20.1-1.1.1.jar';

/** 打包后资源在 resources/integrations；开发时直接在仓库 integrations 下。 */
export function integrationsRoot(isPackaged: boolean, resourcesPath: string, appPath: string): string {
  return isPackaged ? path.join(resourcesPath, 'integrations') : path.join(appPath, 'integrations');
}

export function bundledSkillDir(root: string): string {
  return path.join(root, DOUBAO_SKILL_ID);
}

export function bundledModPath(root: string): string {
  return path.join(root, 'stevepet-monitor-mod', MONITOR_MOD_FILE);
}

/** 豆包工作模式的用户技能目录（本机默认配置）。 */
export function doubaoUserSkillDir(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  home: string = os.homedir(),
): string {
  const userDataRoot = platform === 'win32'
    ? path.join(env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'Doubao', 'User Data', 'Default')
    : path.join(home, 'Library', 'Application Support', 'Doubao', 'User Data', 'Default');
  return path.join(userDataRoot, '.doubao', 'agent_mode', 'workspace', '.user_skills', DOUBAO_SKILL_ID);
}

/** 跨 AI Agent 监控技能包目录（随 integrations 一起打包）。 */
export function monitorPacksDir(root: string): string {
  return path.join(root, 'stevepet-monitor-packs');
}

/** 读取技能包清单；清单缺失或损坏时返回空数组，不影响其它扩展功能。 */
export async function readMonitorPacks(root: string): Promise<MonitorPackInfo[]> {
  try {
    const raw = JSON.parse(await readFile(path.join(monitorPacksDir(root), 'manifest.json'), 'utf8')) as { packs?: unknown };
    if (!Array.isArray(raw.packs)) return [];
    return raw.packs.filter((entry): entry is MonitorPackInfo => {
      if (!entry || typeof entry !== 'object') return false;
      const pack = entry as Record<string, unknown>;
      return typeof pack.id === 'string' && typeof pack.name === 'string' && typeof pack.fileName === 'string'
        && path.basename(pack.fileName) === pack.fileName;
    });
  } catch {
    return [];
  }
}

async function exists(file: string): Promise<boolean> {
  try {
    await stat(file);
    return true;
  } catch {
    return false;
  }
}

export async function extensionStatus(
  root: string,
  skillTarget: string,
): Promise<ExtensionsStatus> {
  const skillInstalled = await exists(path.join(skillTarget, 'SKILL.md'));
  const skillBundled = await exists(path.join(bundledSkillDir(root), 'SKILL.md'));
  const modPath = bundledModPath(root);
  let modAvailable = false;
  let modSize = 0;
  try {
    const info = await stat(modPath);
    if (info.isFile()) {
      modAvailable = true;
      modSize = info.size;
    }
  } catch {
    modAvailable = false;
  }
  const packs = await readMonitorPacks(root);
  return {
    skill: {
      id: DOUBAO_SKILL_ID,
      installed: skillInstalled,
      bundled: skillBundled,
      path: skillTarget,
    },
    packs,
    mod: {
      version: MONITOR_MOD_VERSION,
      fileName: MONITOR_MOD_FILE,
      available: modAvailable,
      size: modSize,
      path: modPath,
    },
    prompt: DOUBAO_MONITOR_PROMPT,
  };
}

export async function installDoubaoSkill(
  root: string,
  skillTarget: string,
): Promise<ExtensionActionResult> {
  const sourceSkill = bundledSkillDir(root);
  const files = ['SKILL.md', path.join('scripts', 'pet-signal.mjs')];
  for (const relative of files) {
    if (!(await exists(path.join(sourceSkill, relative)))) {
      return { ok: false, message: `桌宠内置技能文件缺失：${relative}` };
    }
  }
  try {
    await mkdir(path.join(skillTarget, 'scripts'), { recursive: true });
    for (const relative of files) {
      await copyFile(path.join(sourceSkill, relative), path.join(skillTarget, relative));
    }
    return { ok: true, message: '豆包工作监控技能已安装 / 更新完成，在豆包对话里说「开启桌宠监控」即可生效', path: skillTarget };
  } catch (error) {
    return { ok: false, message: `安装技能失败：${error instanceof Error ? error.message : String(error)}` };
  }
}

/** 下载指定 Agent 的监控技能包到 Downloads/StevePet，由用户交给对应 Agent 自行安装。 */
export async function downloadMonitorPack(
  root: string,
  downloadsDirectory: string,
  packId: string,
): Promise<ExtensionActionResult> {
  const packs = await readMonitorPacks(root);
  const pack = packs.find((entry) => entry.id === packId);
  if (!pack) return { ok: false, message: '没有找到这个监控技能包，请重新安装桌宠' };
  const source = path.join(monitorPacksDir(root), path.basename(pack.fileName));
  if (!(await exists(source))) return { ok: false, message: `桌宠内置的技能包缺失：${pack.fileName}` };
  try {
    const destinationDirectory = path.join(downloadsDirectory, 'StevePet');
    await mkdir(destinationDirectory, { recursive: true });
    const destination = path.join(destinationDirectory, path.basename(pack.fileName));
    await copyFile(source, destination);
    return {
      ok: true,
      message: `已下载 ${pack.name}：${pack.fileName}。把这个 zip 交给对应 AI Agent，并告诉它「按包里的 INSTALL.md 帮我安装」`,
      path: destination,
    };
  } catch (error) {
    return { ok: false, message: `下载技能包失败：${error instanceof Error ? error.message : String(error)}` };
  }
}

export async function downloadMonitorMod(
  root: string,
  downloadsDirectory: string,
): Promise<ExtensionActionResult> {
  const source = bundledModPath(root);
  if (!(await exists(source))) {
    return { ok: false, message: '桌宠内置的存档监控模组文件缺失，请重新安装桌宠' };
  }
  try {
    const destinationDirectory = path.join(downloadsDirectory, 'StevePet');
    await mkdir(destinationDirectory, { recursive: true });
    const destination = path.join(destinationDirectory, MONITOR_MOD_FILE);
    await copyFile(source, destination);
    return { ok: true, message: `已下载 ${MONITOR_MOD_FILE}`, path: destination };
  } catch (error) {
    return { ok: false, message: `下载模组失败：${error instanceof Error ? error.message : String(error)}` };
  }
}