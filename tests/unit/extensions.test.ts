import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  bundledModPath, bundledSkillDir, DOUBAO_MONITOR_PROMPT, DOUBAO_SKILL_ID, doubaoUserSkillDir,
  downloadMonitorMod, downloadMonitorPack, extensionStatus, installDoubaoSkill, integrationsRoot, MONITOR_MOD_FILE, MONITOR_MOD_VERSION,
  readMonitorPacks,
} from '../../src/main/extensions';

async function makeRoot(): Promise<string> {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'stevepet-extensions-'));
  const root = path.join(temp, 'integrations');
  await mkdir(path.join(root, DOUBAO_SKILL_ID, 'scripts'), { recursive: true });
  await mkdir(path.join(root, 'stevepet-monitor-mod'), { recursive: true });
  await writeFile(path.join(root, DOUBAO_SKILL_ID, 'SKILL.md'), '---\nname: stevepet-doubao-monitor\n---\n', 'utf8');
  await writeFile(path.join(root, DOUBAO_SKILL_ID, 'scripts', 'pet-signal.mjs'), '// signal cli\n', 'utf8');
  await writeFile(path.join(root, 'stevepet-monitor-mod', MONITOR_MOD_FILE), Buffer.from('jar-bytes'));
  await mkdir(path.join(root, 'stevepet-monitor-packs'), { recursive: true });
  await writeFile(path.join(root, 'stevepet-monitor-packs', 'manifest.json'), JSON.stringify({
    version: '2.0.0',
    packs: [{ id: 'demo', name: '示例包', badge: 'Skill 包', description: 'demo', fileName: 'demo.zip', size: 9, installPath: '~/.demo/skills/stevepet-monitor/', installPathNote: '', hookNote: '' }],
  }), 'utf8');
  await writeFile(path.join(root, 'stevepet-monitor-packs', 'demo.zip'), 'zip-bytes', 'utf8');
  return root;
}

test('integrationsRoot switches between packaged resources and repo root', () => {
  assert.equal(integrationsRoot(true, 'C:/App/resources', 'C:/App/resources/app.asar'), path.join('C:/App/resources', 'integrations'));
  assert.equal(integrationsRoot(false, 'C:/electron/resources', 'C:/repo'), path.join('C:/repo', 'integrations'));
});

test('doubaoUserSkillDir resolves the Doubao user skill folder', () => {
  const dir = doubaoUserSkillDir({ LOCALAPPDATA: 'C:/Users/tester/AppData/Local' }, 'win32', 'C:/Users/tester');
  assert.equal(
    dir,
    path.join('C:/Users/tester/AppData/Local', 'Doubao', 'User Data', 'Default', '.doubao', 'agent_mode', 'workspace', '.user_skills', 'stevepet-doubao-monitor'),
  );
});

test('extensionStatus reports uninstalled skill and bundled mod', async () => {
  const root = await makeRoot();
  const target = path.join(path.dirname(root), 'user_skills', DOUBAO_SKILL_ID);
  const status = await extensionStatus(root, target);
  assert.equal(status.skill.installed, false);
  assert.equal(status.skill.bundled, true);
  assert.equal(status.mod.available, true);
  assert.equal(status.mod.version, MONITOR_MOD_VERSION);
  assert.equal(status.mod.fileName, MONITOR_MOD_FILE);
  assert.equal(status.mod.size, Buffer.byteLength('jar-bytes'));
  assert.equal(status.prompt, DOUBAO_MONITOR_PROMPT);
  assert.equal(status.packs.length, 1);
  assert.equal(status.packs[0]?.id, 'demo');
  assert.equal(bundledSkillDir(root).endsWith(DOUBAO_SKILL_ID), true);
  assert.equal(bundledModPath(root).endsWith(MONITOR_MOD_FILE), true);
});

test('installDoubaoSkill copies skill files and status becomes installed', async () => {
  const root = await makeRoot();
  const target = path.join(path.dirname(root), 'user_skills', DOUBAO_SKILL_ID);
  const result = await installDoubaoSkill(root, target);
  assert.equal(result.ok, true);
  assert.equal(result.path, target);
  assert.match(await readFile(path.join(target, 'SKILL.md'), 'utf8'), /stevepet-doubao-monitor/);
  assert.equal(await readFile(path.join(target, 'scripts', 'pet-signal.mjs'), 'utf8'), '// signal cli\n');
  const status = await extensionStatus(root, target);
  assert.equal(status.skill.installed, true);
});

test('installDoubaoSkill fails clearly when bundled skill is missing', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'stevepet-extensions-missing-'));
  const result = await installDoubaoSkill(path.join(temp, 'integrations'), path.join(temp, 'target'));
  assert.equal(result.ok, false);
  assert.match(result.message, /技能文件缺失/);
});

test('downloadMonitorMod exports jar to Downloads/StevePet and fails when missing', async () => {
  const root = await makeRoot();
  const downloads = path.join(path.dirname(root), 'Downloads');
  const result = await downloadMonitorMod(root, downloads);
  assert.equal(result.ok, true);
  assert.equal(result.path, path.join(downloads, 'StevePet', MONITOR_MOD_FILE));
  assert.equal(await readFile(result.path!, 'utf8'), 'jar-bytes');
  const missingRoot = path.join(path.dirname(root), 'empty-integrations');
  await mkdir(missingRoot, { recursive: true });
  const missing = await downloadMonitorMod(missingRoot, downloads);
  assert.equal(missing.ok, false);
  assert.match(missing.message, /模组文件缺失/);
});

test('downloadMonitorPack copies a pack to Downloads/StevePet and rejects unknown ids', async () => {
  const root = await makeRoot();
  const downloads = path.join(path.dirname(root), 'Downloads');
  const result = await downloadMonitorPack(root, downloads, 'demo');
  assert.equal(result.ok, true);
  assert.equal(result.path, path.join(downloads, 'StevePet', 'demo.zip'));
  assert.equal(await readFile(result.path!, 'utf8'), 'zip-bytes');
  assert.match(result.message, /INSTALL\.md/);
  const missing = await downloadMonitorPack(root, downloads, 'not-exist');
  assert.equal(missing.ok, false);
  assert.match(missing.message, /没有找到/);
});

test('bundled repo integrations folder contains real skill, mod jar and cross-agent packs without personal paths', async () => {
  const root = path.resolve('integrations');
  const status = await extensionStatus(root, path.join(os.tmpdir(), 'never-installed-stevepet-skill'));
  assert.equal(status.skill.bundled, true);
  assert.equal(status.mod.available, true);
  assert.ok(status.mod.size > 50000);
  const packs = await readMonitorPacks(root);
  assert.ok(packs.length >= 6);
  const ids = new Set(packs.map((pack) => pack.id));
  for (const id of ['doubao-skill', 'doubao-plugin', 'claude-code', 'codex', 'workbuddy', 'dsh', 'generic']) {
    assert.ok(ids.has(id), `缺少技能包 ${id}`);
  }
  for (const pack of packs) {
    assert.ok(pack.size > 1000, `${pack.fileName} 太小`);
    assert.equal(pack.installPath.includes('wangshuoshua'), false);
    assert.equal(pack.installPathNote.includes('wangshuoshua'), false);
    assert.equal(pack.description.includes('wangshuoshua'), false);
    const data = await readFile(path.join(root, 'stevepet-monitor-packs', pack.fileName));
    assert.equal(data.subarray(0, 2).toString('utf8'), 'PK');
  }
});