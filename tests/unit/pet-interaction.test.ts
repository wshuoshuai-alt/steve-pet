// 互动接触几何的自检：宠物锚点、接触增量、宠物侧落点，史蒂夫的跪姿/手部 IK 是否真的够得着。
// 全部走运行时真实模块（chain-ik / pet-anchors / pet-contact / steve-interaction），不复制公式。
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { buildPetRig } from '../../src/renderer/pet/geo-rig';
import { applyTunedPose, tunedPose, type TunedSlot, type TunedSpecies } from '../../src/renderer/pet/tuned-poses';
import type { RigPose } from '../../src/renderer/pet/pet-pose';
import { computePetAnchors, type PetAnchors } from '../../src/renderer/pet/pet-anchors';
import { contactDelta, type ContactInput } from '../../src/renderer/pet/pet-contact';
import { solveChain } from '../../src/renderer/pet/chain-ik';
import {
  stanceKneel,
  lookAtPet,
  armTargets,
  solveArms,
  type SteveRigRefs,
} from '../../src/renderer/pet/steve-interaction';

const D = Math.PI / 180;
const near = (a: number, b: number, eps = 1e-3) => assert.ok(Math.abs(a - b) < eps, `期望 ${b}，实际 ${a}`);
const world = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());

/** 最小史蒂夫骨架（严格按原版 ModelBiped 尺寸）：body 是腰 pivot（世界 y=12），
 *  肩枢轴在身体局部 y=10（世界 y=22）、肘在肩下 4px、腕底在肘下 6px、腿枢轴 ±1.9、腿长 6+6。
 *  命名与原版 HumanoidModel 一致：legLeft 在 +X（角色左侧/画面右），legRight 在 -X。 */
function steveRig(): SteveRigRefs {
  const body = new THREE.Group();
  body.position.set(0, 12, 0);
  const mk = (parent: THREE.Object3D, x: number, y: number, z = 0) => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    parent.add(g);
    return g;
  };
  const head = mk(body, 0, 12, 0);
  const armLeft = mk(body, 5, 10, 0);
  const elbowLeft = mk(armLeft, 0, -4, 0);
  const armRight = mk(body, -5, 10, 0);
  const elbowRight = mk(armRight, 0, -4, 0);
  const legLeft = mk(body, 1.9, 0, 0);
  const kneeLeft = mk(legLeft, 0, -6, 0);
  const legRight = mk(body, -1.9, 0, 0);
  const kneeRight = mk(legRight, 0, -6, 0);
  return { body, head, armLeft, elbowLeft, armRight, elbowRight, legLeft, kneeLeft, legRight, kneeRight };
}

function footOf(refs: SteveRigRefs, which: 'left' | 'right') {
  return (which === 'left' ? refs.kneeLeft : refs.kneeRight).localToWorld(new THREE.Vector3(0, -6, 0));
}

function petAnchors(species: TunedSpecies, slot: TunedSlot, delta: RigPose = {}): PetAnchors {
  const rig = buildPetRig(species, new THREE.Texture());
  applyTunedPose(rig, species, tunedPose(species, slot), delta);
  rig.root.updateMatrixWorld(true);
  return computePetAnchors(rig, species);
}

// ---------- 宠物锚点：必须来自真实几何，且符合物种比例 ----------
for (const species of ['wolf', 'cat'] as const) {
  test(`${species}：锚点取自真实几何（头顶高于嘴、脚底贴地）`, () => {
    const a = petAnchors(species, 'stand');
    assert.ok(a.headTop.y > a.mouth.y, '头顶应当在嘴上方');
    assert.ok(a.mouth.z < a.headCenter.z, '嘴应当长在脸前面（模型正面朝 -Z）');
    assert.ok(a.belly.y > 0 && a.belly.y < a.headTop.y, '腹下应当介于地面与头顶之间');
    const rig = buildPetRig(species, new THREE.Texture());
    applyTunedPose(rig, species, tunedPose(species, 'stand'), {});
    rig.root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(rig.root);
    near(box.min.y, 0, 0.35); // 站姿脚底贴地，不能浮空或插地
  });
}

// ---------- 接触增量：必须把宠物推向手/食物，而不是自成一套动画 ----------
test('contactDelta：摸头让头下沉、喂食让嘴前伸、被抱时猫尾第二节收起', () => {
  const base: ContactInput = { species: 'wolf', mode: 'pet', progress: 0.6, phase: 0.3, press: 0.5, bite: 0, held: 0, side: 1 };
  const pet = contactDelta(base);
  assert.ok((pet.head?.dy ?? 0) < 1.5, '按压时头应当被手掌压下去');
  assert.ok(Math.abs(pet.head?.z ?? 0) > 0, '摸头要歪头贴向人手');

  const feed = contactDelta({ ...base, mode: 'feed', press: 0, bite: 0.5 });
  assert.ok((feed.head?.dz ?? 0) < 0, '喂食时嘴要往前伸');
  assert.ok((feed.head?.dy ?? 0) > 0, '喂食时头要抬起来');

  const held = contactDelta({ ...base, species: 'cat', mode: 'carry', held: 1 });
  assert.equal(held.tail2?.hidden, true, '猫尾第二节在互动里必须收起（否则会飘到史蒂夫身上）');
  assert.ok((held.head?.y ?? 0) !== 0, '抱持时头要扭向身体外侧');
});

// ---------- 猫的头绝不能平移，否则头会从脖子上脱开 ----------
test('contactDelta：猫在摸头/喂食/抱持三种模式下头部位移恒为 0', () => {
  const cases: Array<[string, ContactInput]> = [
    ['pet', { species: 'cat', mode: 'pet', progress: 0.6, phase: 0.3, press: 0.9, bite: 0, held: 0, side: 1 }],
    ['feed', { species: 'cat', mode: 'feed', progress: 0.6, phase: 0.3, press: 0, bite: 1, held: 0, side: -1 }],
    ['carry', { species: 'cat', mode: 'carry', progress: 0.8, phase: 0.5, press: 0, bite: 0, held: 1, side: 1 }],
  ];
  for (const [label, input] of cases) {
    const pose = contactDelta(input);
    assert.ok(Math.abs(pose.head?.dy ?? 0) < 1e-9, `${label} 时猫头不许上抬（会断脖）`);
    assert.ok(Math.abs(pose.head?.dz ?? 0) < 1e-9, `${label} 时猫头不许前伸（会断脖）`);
    assert.ok(Math.abs((pose.head?.x ?? 0) + (pose.head?.y ?? 0)) > 0, `${label} 时猫头应当靠旋转做表情`);
  }
});

// ---------- 两段链 IK：够得着就贴住，够不着就停在臂展末端 ----------
test('solveChain：可达目标误差≈0，超距目标停在臂展末端并报出剩余误差', () => {
  const rig = steveRig();
  rig.body.updateMatrixWorld(true);
  const reachable = solveChain(rig.armLeft, rig.elbowLeft, new THREE.Vector3(10.2, 16.5, 4.2), new THREE.Vector3(0, -1, 0.2), 4, 6);
  assert.ok(reachable.error < 0.25, `可达目标误差应当极小，实际 ${reachable.error}`);

  const far = new THREE.Vector3(40, 30, 30);
  const clamped = solveChain(rig.armRight, rig.elbowRight, far, new THREE.Vector3(0, -1, 0.2), 4, 6);
  assert.ok(clamped.error > 5, '超距目标不可能贴住，误差必须暴露出来');
  near(clamped.usedDistance, 9.8, 0.01);
  const shoulder = world(rig.armRight);
  near(clamped.end.distanceTo(shoulder), 9.8, 0.4);
});

// ---------- 单膝跪地：直角关节，膝盖落地、前脚踩地 ----------
test('stanceKneel：跪腿膝盖落地、前腿竖直踩地，身体压低并侧转', () => {
  const rig = steveRig();
  const before = rig.body.position.y;
  stanceKneel(rig, 1, 6.2);
  rig.body.updateMatrixWorld(true);
  near(rig.body.position.y, before - 6.2, 1e-3);
  near(rig.body.rotation.y, 22 * D, 1e-6);
  // 跪腿（屏幕左）：膝盖落在地面，小腿平放（膝盖与脚同高）。
  const kneelKnee = world(rig.kneeLeft);
  const kneelFoot = footOf(rig, 'left');
  assert.ok(kneelKnee.y < 1.4, `跪腿膝盖应当落地，实际 y=${kneelKnee.y}`);
  assert.ok(Math.abs(kneelKnee.y - kneelFoot.y) < 1.2, '跪腿小腿应当平放贴地');
  // 前腿（屏幕右）：大腿平伸、小腿竖直，脚踩到地面。
  const frontFoot = footOf(rig, 'right');
  // 原版腿枢轴 ±1.9、身体前倾 11° 时前脚会略低于地面约 1.3px（不可见），留 1.4 容差。
  assert.ok(Math.abs(frontFoot.y) < 1.4, `前脚应当踩到地面，实际 y=${frontFoot.y}`);
  const frontKnee = world(rig.kneeRight);
  assert.ok(frontKnee.y > frontFoot.y + 4.5, '前腿小腿应当竖直撑住身体');
});

// ---------- 头看宠物：偏航受夹且朝向目标 ----------
test('lookAtPet：头朝向宠物，角度受夹不扭脖子', () => {
  const rig = steveRig();
  stanceKneel(rig, 1, 6.2);
  const target = new THREE.Vector3(9.2, 9, 6.2);
  lookAtPet(rig, target);
  assert.ok(Math.abs(rig.head.rotation.y) <= 58 * D + 1e-6, '偏航必须被夹在 ±58° 内');
  assert.ok(Math.abs(rig.head.rotation.x) <= 38 * D + 1e-6, '俯仰必须被夹在 ±38° 内');
  const dir = new THREE.Vector3(0, 0, 1).applyQuaternion(rig.head.getWorldQuaternion(new THREE.Quaternion()));
  const want = target.clone().sub(world(rig.head)).normalize();
  assert.ok(dir.dot(want) > 0.8, `头应当大致看向宠物，dot=${dir.dot(want)}`);
});

// ---------- 端到端（几何层）：摸头手贴头顶、抱起双手在腹下、喂食手停在嘴前 ----------
for (const species of ['wolf', 'cat'] as const) {
  test(`${species}：手部 IK 真的落在摸头/抱持/喂食的锚点上`, () => {
    const a = petAnchors(species, 'stand');
    const b = petAnchors(species, 'sit');
    // 用与编排层同样的落点约定：宠物头/嘴被摆到手边，这里直接把锚点放到可达位置。
    const rig = steveRig();
    stanceKneel(rig, 1, 6.2);
    rig.body.updateMatrixWorld(true);

    const headTop = new THREE.Vector3(8.6, 10.2, 5.6);
    const patTargets = armTargets('pet', { ...a, headTop }, 1);
    const patErr = solveArms(rig, patTargets);
    assert.ok((patErr.left ?? 99) < 0.35, `摸头手到头顶误差过大：${patErr.left}`);

    const mouth = new THREE.Vector3(-4.2, 10.4, 8.4);
    const feedTargets = armTargets('feed', { ...a, mouth }, 1);
    const feedErr = solveArms(rig, feedTargets);
    assert.ok((feedErr.right ?? 99) < 0.35, `喂食手到嘴边误差过大：${feedErr.right}`);

    const belly = new THREE.Vector3(0, 15.6, 7);
    const carry = armTargets('carry', { ...b, belly, rear: b.rear }, 1);
    const carryErr = solveArms(rig, carry);
    // 托臀：两只手都落在宠物腹部以下；臂展有限，允许停在末端，但不能一高一低或一前一后。
    for (const sideName of ['left', 'right'] as const) {
      const hand = sideName === 'left' ? rig.elbowLeft : rig.elbowRight;
      const tip = hand.localToWorld(new THREE.Vector3(0, -6, 0));
      assert.ok(tip.y < belly.y - 1.5, `${sideName} 手应当托在腹下，实际 y=${tip.y}`);
    }
    assert.ok((carryErr.left ?? 99) < 1.6 && (carryErr.right ?? 99) < 1.6, `抱起双手误差过大：${JSON.stringify(carryErr)}`);
    const leftTip = rig.elbowLeft.localToWorld(new THREE.Vector3(0, -6, 0));
    const rightTip = rig.elbowRight.localToWorld(new THREE.Vector3(0, -6, 0));
    assert.ok(Math.abs(leftTip.y - rightTip.y) < 0.4, '双手必须齐平，不能一高一低');
  });
}


