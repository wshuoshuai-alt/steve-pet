import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CROP_DEFS,
  cropLabel,
  growCrop,
  harvestCrop,
  isMature,
  newCrop,
  seedCrop,
  stageDelay,
} from '../../src/shared/farming';

test('crops follow vanilla stage counts and seed mapping', () => {
  assert.equal(CROP_DEFS.wheat.maxStage, 7);
  assert.equal(CROP_DEFS.carrots.maxStage, 3);
  assert.equal(CROP_DEFS.potatoes.maxStage, 3);
  assert.equal(CROP_DEFS.beetroots.maxStage, 3);
  assert.equal(seedCrop('wheat_seeds'), 'wheat');
  assert.equal(seedCrop('beetroot_seeds'), 'beetroots');
  assert.equal(seedCrop('carrot'), 'carrots');
  assert.equal(seedCrop('potato'), 'potatoes');
  assert.equal(seedCrop('pumpkin_seeds'), undefined);
  assert.equal(cropLabel('wheat'), '小麦');
  assert.equal(cropLabel('beetroots'), '甜菜');
});

test('wet farmland shortens stage delay by 25 percent', () => {
  const dry = stageDelay('wheat', false, () => 0.5);
  const wet = stageDelay('wheat', true, () => 0.5);
  assert.equal(dry, Math.round(150_000 + 0.5 * (360_000 - 150_000)));
  assert.equal(wet, Math.round(dry * 0.75));
});

test('growCrop advances one stage only when the timer is due', () => {
  const crop = newCrop('wheat', 0, false);
  crop.nextGrowthAt = 1_000;
  assert.equal(growCrop(crop, 999, false), false);
  assert.equal(crop.stage, 0);
  assert.equal(growCrop(crop, 1_001, false), false);
  assert.equal(crop.stage, 1);
  assert.ok(crop.nextGrowthAt > 1_001);
  crop.stage = crop.maxStage - 1;
  crop.nextGrowthAt = 2_000;
  assert.equal(growCrop(crop, 2_001, true), true);
  assert.equal(crop.stage, 7);
  assert.equal(isMature(crop), true);
  assert.equal(growCrop(crop, 999_999, true), true);
  assert.equal(crop.stage, 7);
});

test('harvest only yields when mature and follows vanilla drops', () => {
  const immature = newCrop('carrots', 0, false);
  assert.deepEqual(harvestCrop(immature, () => 0.5), []);
  immature.stage = immature.maxStage;
  assert.deepEqual(harvestCrop(immature, () => 0.5), [{ id: 'carrot', count: 3 }]);

  const wheat = newCrop('wheat', 0, false);
  wheat.stage = 7;
  assert.deepEqual(harvestCrop(wheat, () => 0.5), [
    { id: 'wheat', count: 1 },
    { id: 'wheat_seeds', count: 2 },
  ]);

  const potato = newCrop('potatoes', 0, false);
  potato.stage = 3;
  let calls = 0;
  const potatoRandom = () => (calls++ === 0 ? 0.5 : 0.02);
  assert.deepEqual(harvestCrop(potato, potatoRandom), [
    { id: 'potato', count: 3 },
    { id: 'poisonous_potato', count: 1 },
  ]);

  const beetroot = newCrop('beetroots', 0, false);
  beetroot.stage = 3;
  assert.deepEqual(harvestCrop(beetroot, () => 0.5), [
    { id: 'beetroot', count: 3 },
    { id: 'beetroot_seeds', count: 2 },
  ]);
});
