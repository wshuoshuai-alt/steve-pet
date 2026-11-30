import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { WorldEngine } from '../../src/main/world';
import {
  CAT_VARIANTS, CAT_VARIANT_LABELS, DEFAULT_CAT_VARIANT, catVariantTexture, isCatVariant, randomCatVariant,
} from '../../src/shared/mc-catalog';

const bounds = { x: 0, y: 0, width: 1920, height: 1080 };

async function tempWorld(): Promise<{ engine: WorldEngine; file: string; dir: string }> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'desktop-pet-cat-'));
  const file = path.join(dir, 'world.json');
  return { engine: new WorldEngine(file, bounds), file, dir };
}

test('原版 11 种猫都有中文名与原版纹理路径', () => {
  assert.equal(CAT_VARIANTS.length, 11);
  for (const variant of CAT_VARIANTS) {
    assert.equal(isCatVariant(variant), true);
    assert.equal(typeof CAT_VARIANT_LABELS[variant], 'string');
    assert.equal(catVariantTexture(variant), `entity/cat/${variant}.png`);
  }
  assert.equal(catVariantTexture(undefined), 'entity/cat/red.png');
  assert.equal(DEFAULT_CAT_VARIANT, 'red');
});

test('随机猫品种覆盖全部 11 种，且生成猫会写入品种', async () => {
  const seen = new Set<string>();
  for (let i = 0; i < 11; i += 1) {
    seen.add(randomCatVariant(() => i / 11));
  }
  assert.deepEqual([...seen].sort(), [...CAT_VARIANTS].sort());

  const { engine, dir } = await tempWorld();
  try {
    const cat = engine.spawnPet('cat', { col: 2, row: 2 });
    assert.ok(cat);
    assert.equal(cat.pet?.species, 'cat');
    assert.equal(isCatVariant(cat.pet?.variant), true);

    const wolf = engine.spawnPet('wolf', { col: 4, row: 2 });
    assert.ok(wolf);
    assert.equal(wolf.pet?.species, 'wolf');
    assert.equal(wolf.pet?.variant, undefined);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('指定品种的猫收回背包再放下仍保留品种', async () => {
  const { engine, dir } = await tempWorld();
  try {
    const cat = engine.spawnPet('cat', { col: 2, row: 2 }, 'jellie');
    assert.ok(cat);
    let pet = cat.pet;
    for (let attempt = 0; attempt < 40 && !pet?.tame; attempt += 1) {
      engine.feedPet(cat.id, 'cod');
      pet = engine.snapshot().objects.find((object) => object.id === cat.id)?.pet;
    }
    assert.equal(pet?.tame, true);
    assert.equal(pet?.variant, 'jellie');

    assert.equal(engine.storePet(cat.id).ok, true);
    const stored = engine.snapshot().storedPets?.find((entry) => entry.id === cat.id);
    assert.equal(stored?.pet.variant, 'jellie');

    const released = engine.releasePet(cat.id);
    assert.equal(released.ok, true);
    assert.equal(released.object?.pet?.variant, 'jellie');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('旧存档猫没有品种时按橘猫恢复', async () => {
  const { engine, file, dir } = await tempWorld();
  try {
    const cat = engine.spawnPet('cat', { col: 2, row: 2 }, 'jellie');
    assert.ok(cat?.pet);
    const legacyPet = { ...cat.pet, tame: true } as Record<string, unknown>;
    delete legacyPet.variant;
    await writeFile(file, JSON.stringify({
      objects: [{ id: 'legacy-cat', kind: 'pet', col: 2, row: 2, pet: legacyPet }],
      storedPets: [{ id: 'legacy-stored', pet: legacyPet, layer: 'desktop' }],
    }), 'utf8');

    const restored = new WorldEngine(file, bounds);
    await restored.restore();
    const snapshot = restored.snapshot();
    assert.equal(snapshot.objects[0]?.pet?.variant, 'red');
    assert.equal(snapshot.storedPets?.[0]?.pet.variant, 'red');
    assert.equal(JSON.parse(await readFile(file, 'utf8')).objects[0].pet.variant, undefined);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
