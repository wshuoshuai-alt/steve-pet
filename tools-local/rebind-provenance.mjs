// 受保护工程文件的"显式改动登记"：本项目模板把 main.ts / contracts.ts / pet/index.ts 的哈希钉死，
// 允许带理由地改动，但必须同时记一条 customizations（from → to + 原因），不能只刷哈希。
// 用法：node tools-local/rebind-provenance.mjs "<本次改动的原因>" src/main.ts src/shared/contracts.ts ...
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const provenancePath = path.join(root, '.doubao-pet-builder.json');
const reason = process.argv[2];
const files = process.argv.slice(3);
if (!reason || files.length === 0) {
  console.error('usage: rebind-provenance.mjs <reason> <file...>');
  process.exit(2);
}

const provenance = JSON.parse(fs.readFileSync(provenancePath, 'utf8'));
const backupDir = path.join(root, '.backup', 'provenance');
fs.mkdirSync(backupDir, { recursive: true });
const backupPath = path.join(backupDir, `.doubao-pet-builder.pre-${Date.now()}.json`);
fs.writeFileSync(backupPath, `${JSON.stringify(provenance, null, 2)}\n`, 'utf8');

provenance.customizations = provenance.customizations || [];
const now = new Date().toISOString();
for (const relative of files) {
  const absolute = path.join(root, relative);
  const next = crypto.createHash('sha256').update(fs.readFileSync(absolute)).digest('hex');
  const previous = provenance.criticalFileHashes[relative];
  if (!previous) {
    console.error(`not a protected file: ${relative}`);
    process.exit(3);
  }
  if (previous === next) continue;
  provenance.criticalFileHashes[relative] = next;
  provenance.customizations.push({
    file: relative,
    fromSha256: previous,
    toSha256: next,
    reason,
    recordedAt: now,
  });
}

provenance.contractExtensions = provenance.contractExtensions || [];
provenance.contractExtensions.push({
  reason,
  changedFiles: files,
  originalHashesBackup: path.basename(backupPath),
  rebasedAt: now,
  addedModules: [
    'src/renderer/pet/chain-ik.ts',
    'src/renderer/pet/pet-anchors.ts',
    'src/renderer/pet/pet-contact.ts',
    'src/renderer/pet/steve-interaction.ts',
  ],
  renderedWorldWindow: true,
});

fs.writeFileSync(provenancePath, `${JSON.stringify(provenance, null, 2)}\n`, 'utf8');
console.log(`rebound ${files.join(', ')} → ${path.basename(backupPath)}`);
