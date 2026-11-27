import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { buildPetRig } from '../../src/renderer/pet/geo-rig';
import { poseFor, type PetActivity } from '../../src/renderer/pet/pet-pose';

function camera(x: number): THREE.OrthographicCamera {
  const cam = new THREE.OrthographicCamera(-12, 12, 12, -12, 0.1, 200);
  cam.position.set(x, 12, -44);
  cam.lookAt(0, 8, 0);
  cam.updateMatrixWorld(true);
  cam.updateProjectionMatrix();
  return cam;
}

function headScreenX(species: 'wolf' | 'cat', facing: 1 | -1, activity: PetActivity): number {
  const rig = buildPetRig(species, new THREE.Texture());
  const pose = poseFor(species, activity, 0);
  for (const group of rig.bones.values()) {
    for (const child of group.children) {
      const rot = pose[group.name] ?? { x: 0, y: 0, z: 0 };
      child.rotation.set(rot.x, rot.y, rot.z);
    }
  }
  rig.root.updateMatrixWorld(true);
  const head = rig.bones.get('head')!.children[0] as THREE.Mesh;
  const center = new THREE.Box3().setFromObject(head).getCenter(new THREE.Vector3());
  return center.project(facing === 1 ? camera(44) : camera(-44)).x;
}

test('朝右移动（facing=1）脸在屏幕右，朝左（facing=-1）脸在屏幕左', () => {
  for (const species of ['wolf', 'cat'] as const) {
    const right = headScreenX(species, 1, 'walk');
    const left = headScreenX(species, -1, 'walk');
    assert.ok(right > 0, `${species} facing=1 头应在屏幕右，实际 ${right}`);
    assert.ok(left < 0, `${species} facing=-1 头应在屏幕左，实际 ${left}`);
  }
});

test('坐姿、待机朝向同样正确', () => {
  for (const species of ['wolf', 'cat'] as const) {
    for (const activity of ['idle', 'sit', 'happy'] as const) {
      assert.ok(headScreenX(species, 1, activity) > 0, `${species}/${activity} 朝右时头应在右`);
      assert.ok(headScreenX(species, -1, activity) < 0, `${species}/${activity} 朝左时头应在左`);
    }
  }
});
