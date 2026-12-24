import { copyFile, mkdir, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ExtensionActionResult, ExtensionsStatus } from '../shared/contracts';

export const DOUBAO_SKILL_ID = 'stevepet-doubao-monitor';
export const DOUBAO_MONITOR_PROMPT = '开启桌宠监控';
export const MONITOR_MOD_VERSION = '1.1.0';
export const MONITOR_MOD_FILE = 'stevepet_monitor-1.20.1-1.1.0.jar';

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
  return {
    skill: {
      id: DOUBAO_SKILL_ID,
      installed: skillInstalled,
      bundled: skillBundled,
      path: skillTarget,
    },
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