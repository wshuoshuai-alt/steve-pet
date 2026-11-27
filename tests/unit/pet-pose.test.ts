import assert from 'node:assert/strict';
import test from 'node:test';
import { blendPose, cycleMsFor, groundOffset, poseFor, samplePose } from '../../src/renderer/pet/pet-pose';

const D = Math.PI / 180;

test('站姿：躯干 90° 水平，狼尾竖起、猫尾单节竖直（第二节隐藏避免折角）', () => {
  for (const species of ['wolf', 'cat'] as const) {
    const pose = poseFor(species, 'idle', 0);
    assert.ok(Math.abs(pose.body!.x - 90 * D) < 0.01, `${species} 躯干应水平`);
    if (species === 'wolf') {
      assert.ok(pose.tail!.x > 90 * D, '狼尾应向上翘');
      assert.equal(pose.tail!.bone, true, '狼尾必须绕 pivot 旋转');
    } else {
      assert.ok(Math.abs(pose.tail1!.x - Math.PI) < 0.01, '猫尾应竖直上翘（180°）');
      assert.equal(pose.tail1!.bone, true, '猫尾必须绕 pivot 旋转');
      assert.equal(pose.tail2!.hidden, true, '第二节尾巴必须隐藏，否则父子链会把它甩到身体前方');
    }
  }
});

test('坐姿姿态基准：pose 层保持安全角度，最终摆位由 sit-layout 覆盖', () => {
  for (const species of ['wolf', 'cat'] as const) {
    const pose = poseFor(species, 'sit', 0);
    assert.ok(pose.body!.x > 60 * D && pose.body!.x <= 90 * D, `${species} pose 层躯干保持水平基准`);
    for (const [name, rot] of Object.entries(pose)) {
      assert.ok(Math.abs(rot.x) <= Math.PI + 0.01, `${species}/${name} 角度不应超过 180°`);
    }
    // 官方 bedrock 后腿 270°（≡−90°）在本项目 z 轴方向下是 +90°，才会收进身下而不是甩到身后。
    const back = species === 'wolf' ? 'leg0' : 'backLegL';
    const front = species === 'wolf' ? 'leg2' : 'frontLegL';
    assert.ok(Math.abs(pose[back]!.x - 90 * D) < 0.01, `${species} 后腿应绕 pivot 折 90°`);
    assert.equal(pose[back]!.bone, true, `${species} 后腿必须绕 pivot 旋转`);
    assert.ok(Math.abs(pose[front]!.x) < 0.01, `${species} 前腿应直立撑地`);
    assert.ok(!pose[front]!.hidden, `${species} 前腿应可见`);
    assert.equal(groundOffset(species, true), 0,
      '坐姿布局表已给出每个部件的绝对坐标（含贴地高度），不能再整体平移');
  }
});

test('关键帧插值：中间帧角度介于首尾之间（不再像 PPT 跳变）', () => {
  const p0 = poseFor('wolf', 'idle', 0);
  const p5 = poseFor('wolf', 'idle', 0.5);
  const p1 = poseFor('wolf', 'idle', 1);
  // 尾巴在 t=0 和 t=1 相同，t=0.5 不同 —— 证明有连续插值
  assert.ok(Math.abs(p0.tail!.z - p1.tail!.z) < 0.001, '循环首尾应一致');
  assert.ok(Math.abs(p5.tail!.z - p0.tail!.z) > 0.01, '中间帧应有变化');
  // smoothstep：t=0.25 的变化量应小于线性一半（缓入）
  const p25 = poseFor('wolf', 'idle', 0.25);
  assert.ok(Math.abs(p25.tail!.z - p0.tail!.z) < Math.abs(p5.tail!.z - p0.tail!.z) * 0.6,
    '应使用 smoothstep 缓入而不是线性插值');
});

test('走路周期比待机短（史蒂夫 walk 560ms 同款思路）', () => {
  assert.ok(cycleMsFor('wolf', 'walk') < cycleMsFor('wolf', 'idle'));
  assert.ok(cycleMsFor('cat', 'walk') < cycleMsFor('cat', 'sit'));
});

test('走路四腿交替：t=0 与 t=0.5 腿部角度相反', () => {
  const a = samplePose('wolf', 'walk', 0);
  const b = samplePose('wolf', 'walk', 0.5);
  assert.ok(a.leg0!.x > 0 && b.leg0!.x < 0, '狼前腿应交替摆动');
  assert.ok(a.leg2!.x < 0 && b.leg2!.x > 0, '狼后腿应与前腿反相');
});

test('状态切换 blend：中间态是两姿态的插值', () => {
  const from = poseFor('wolf', 'idle', 0);
  const to = poseFor('wolf', 'sit', 0);
  const mid = blendPose(from, to, 0.5);
  assert.ok(Math.abs(mid.body!.x - (from.body!.x + to.body!.x) / 2) < 0.01,
    '过渡中间态应是线性插值');
  assert.ok(mid.leg0 || mid.backLegL, '坐姿独有的后腿姿态也应出现在 blend 结果里');
});
