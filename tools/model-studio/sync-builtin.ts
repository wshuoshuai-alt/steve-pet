// 把 app 里"真实在用的"宠物模型和姿态同步进建模工作台的示例工程（builtin.js），
// 保证工作台里看到的猫/狼 = 桌面上渲染的那一只，任何改动都在同一套数据上做。
// 用法：npx tsx tools/model-studio/sync-builtin.ts
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PET_GEOMETRY } from '../../src/shared/pet-geo';
import { tunedPose } from '../../src/renderer/pet/tuned-poses';

const dir = path.dirname(fileURLToPath(import.meta.url));
const assetRoot = path.join(dir, '..', '..', 'src', 'assets', 'mc', 'entity');

/** 贴图直接内嵌成 data URL：工作台一打开就是带贴图的真实模型，不用再手动"载入贴图"。 */
function textureDataUrl(species: 'wolf' | 'cat'): string {
  const rel = species === 'wolf' ? 'wolf/wolf_tame.png' : 'cat/red.png';
  const file = path.join(assetRoot, rel);
  return `data:image/png;base64,${readFileSync(file).toString('base64')}`;
}

function block(species: 'wolf' | 'cat', name: string): string {
  const geo = PET_GEOMETRY[species];
  const stand = tunedPose(species, 'stand');
  const sit = tunedPose(species, 'sit');
  return [
    `export const BUILTIN_${species.toUpperCase()} = {`,
    `  name: ${JSON.stringify(name)},`,
    `  textureWidth: ${geo.textureWidth}, textureHeight: ${geo.textureHeight},`,
    `  textureDataUrl: ${JSON.stringify(textureDataUrl(species))},`,
    // 桌宠运行时的姿态是"每根骨骼绝对位置+绝对角度"，工作台必须同口径，
    // 否则带父骨骼的猫（身体→头、尾）在编辑器里会被二次叠加成一团。
    `  poseMode: 'absolute',`,
    '  model: ' + JSON.stringify(geo, null, 2).replace(/\n/g, '\n  ') + ',',
    '  slots: {',
    '    stand: ' + JSON.stringify(stand, null, 2).replace(/\n/g, '\n    ') + ',',
    '    sit: ' + JSON.stringify(sit, null, 2).replace(/\n/g, '\n    ') + ',',
    '  },',
    '};',
  ].join('\n');
}

const body = [
  '// 由 tools/model-studio/sync-builtin.ts 从 src/shared/pet-geo.ts + src/renderer/pet/tuned-poses.ts 自动生成。',
  '// 不要手改这个文件：改了 app 的模型或姿态后重新跑一次同步脚本。',
  '// model = Bedrock geo.json 语义（identifier / textureWidth / textureHeight / bones[{name,parent,pivot,cubes[{origin,size,uv,mirror}]}]）',
  '// slots = 用户姿态（每骨骼 {p,r[3],hidden,cubes:[{off,rot,scale,hidden}]}）',
  '',
  block('wolf', '狼 / 狗'),
  '',
  block('cat', '猫'),
  '',
  'export const BUILTIN_LIST = { wolf: BUILTIN_WOLF, cat: BUILTIN_CAT };',
  '',
].join('\n');

const target = path.join(dir, 'builtin.js');
writeFileSync(target, body);
console.log(`已同步 ${target}（${Buffer.byteLength(body)} 字节）`);
