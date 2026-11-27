// 读骨架几何：站立/坐姿的包围盒、脚底高度、锚点位置，用来核对前景层落点是否贴地。
import * as THREE from 'three';
import { buildPetRig } from '../src/renderer/pet/geo-rig';
import { applyTunedPose, tunedPose } from '../src/renderer/pet/tuned-poses';
import { computePetAnchors } from '../src/renderer/pet/pet-anchors';
import { contactDelta } from '../src/renderer/pet/pet-contact';
import { solveChain } from '../src/renderer/pet/chain-ik';

const texture = new THREE.Texture();
for (const species of ['wolf', 'cat'] as const) {
  for (const slot of ['stand', 'sit'] as const) {
    const rig = buildPetRig(species, texture);
    applyTunedPose(rig, species, tunedPose(species, slot), contactDelta({
      species, mode: 'pet', progress: 0.5, phase: 0, press: 0.5, bite: 0, held: 0, side: 1,
    }));
    rig.root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(rig.root);
    const anchors = computePetAnchors(rig, species);
    console.log(species, slot, 'bbox', box.min.toArray().map((n) => n.toFixed(2)), box.max.toArray().map((n) => n.toFixed(2)),
      'headTop', anchors.headTop.toArray().map((n) => n.toFixed(2)),
      'mouth', anchors.mouth.toArray().map((n) => n.toFixed(2)),
      'belly', anchors.belly.toArray().map((n) => n.toFixed(2)));
  }
}

// 两段链自检：手从肩（-5.5,24,0）伸到 (-12,13,6)，看误差
const root = new THREE.Object3D();
root.position.set(-5.5, 24, 0);
const mid = new THREE.Object3D();
mid.position.set(0, -6, 0);
root.add(mid);
const target = new THREE.Vector3(-12, 13, 6);
const solved = solveChain(root, mid, target, new THREE.Vector3(0, -1, 0.2));
console.log('ik distance', solved.rawDistance.toFixed(2), 'used', solved.usedDistance.toFixed(2), 'error', solved.error.toFixed(3),
  'end', solved.end.toArray().map((n) => n.toFixed(2)));
