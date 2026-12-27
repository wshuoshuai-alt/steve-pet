import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { WorldEngine } from '../../src/main/world';
import {
  SIT_FEET_RATIO, SIT_HIP_RATIO, SIT_TOLERANCE, canAttemptWindowSit, fallTargetY, followBounds, pickSitTarget,
  sitFeetOffset, sitHipOffset, sitTopY, shouldDropSit,
} from '../../src/main/window-sit';
import type { ForeignWindow } from '../../src/main/windows-bridge';

const WORK = { x: 0, y: 0, width: 1920, height: 1040 };
const SIZE = 150;

function win(partial: Partial<ForeignWindow> & Pick<ForeignWindow, 'hwnd'>): ForeignWindow {
  return {
    x: 100, y: 200, w: 900, h: 600, fullscreen: false, maximized: false, z: 0, process: '', ...partial,
  };
}

test('坐窗口：上沿落在屁股到脚底这一段就吸附，最贴近屁股线的一条优先', () => {
  // hipLine = 60 + 93 = 153，落点带 = [127, 215]
  const petBounds = { x: 400, y: 60, width: SIZE, height: SIZE };
  const near = win({ hwnd: 'AA', y: 150, x: 100, w: 900, z: 2 });
  const far = win({ hwnd: 'BB', y: 190, x: 100, w: 900, z: 0 });
  const target = pickSitTarget(petBounds, SIZE, WORK, [far, near]);
  assert.equal(target?.hwnd, 'AA');
  assert.equal(target?.edgeY, 150);
  // 脚底踩在上沿（189）也算，离屁股线远一点但仍在带内
  const feetOnEdge = win({ hwnd: 'CC', y: 189, x: 100, w: 900, z: 0 });
  assert.equal(pickSitTarget(petBounds, SIZE, WORK, [feetOnEdge])?.hwnd, 'CC');
});

test('坐窗口：跑出落点带、跑出窗口左右、贴屏幕顶夹得太多都不吸附', () => {
  const petBounds = { x: 400, y: 60, width: SIZE, height: SIZE };
  const tooFar = win({ hwnd: 'A', y: 250 });
  assert.equal(pickSitTarget(petBounds, SIZE, WORK, [tooFar]), undefined);
  assert.equal(SIT_TOLERANCE, 26);

  // 身子在窗口左边外面
  const offset = win({ hwnd: 'B', y: 150, x: 700, w: 400 });
  assert.equal(pickSitTarget(petBounds, SIZE, WORK, [offset]), undefined);

  // 窗口上沿贴着屏幕最顶部：屁股被工作区上边夹到 54，压不到 0 附近
  const highPet = { x: 400, y: -110, width: SIZE, height: SIZE };
  const tooHigh = win({ hwnd: 'C', y: 0, w: 900, h: 600 });
  assert.equal(pickSitTarget(highPet, SIZE, WORK, [tooHigh]), undefined);
});

test('坐窗口：屁股/脚底按窗口高度换算，靠顶的时候夹在工作区上边', () => {
  assert.equal(SIT_HIP_RATIO, 0.62);
  assert.equal(SIT_FEET_RATIO, 0.86);
  assert.equal(sitHipOffset(SIZE), 93);
  assert.equal(sitFeetOffset(SIZE), 129);
  assert.equal(sitHipOffset(220), 136);
  assert.equal(sitTopY(210, SIZE, WORK), 117);
  // 上沿 20：桌宠窗口只往上探出头顶那块空白，其余靠压边上沿
  assert.equal(sitTopY(20, SIZE, WORK), -39);
});

test('坐窗口：最大化/全屏窗口一律不吸附', () => {
  const petBounds = { x: 400, y: 700, width: SIZE, height: SIZE };
  const maximized = win({ hwnd: 'M', x: 0, y: 0, w: 1920, h: 1040, maximized: true });
  const fullscreen = win({ hwnd: 'F', x: 0, y: 0, w: 1920, h: 1040, fullscreen: true });
  const normal = win({ hwnd: 'N', x: 0, y: 850, w: 1920, h: 190, maximized: false, z: 1 });
  const target = pickSitTarget(petBounds, SIZE, WORK, [maximized, fullscreen, normal]);
  assert.equal(target?.hwnd, 'N');
});

test('坐窗口：窗口挪动/缩放时跟着走，但不会滑出窗口', () => {
  const session = { hwnd: 'A', edgeY: 210, offsetX: 40 };
  assert.deepEqual(followBounds(session, win({ hwnd: 'A', x: 100, y: 210 }), SIZE, WORK), { x: 140, y: 117 });
  // 窗口右移 120：整体跟着右移
  assert.deepEqual(followBounds(session, win({ hwnd: 'A', x: 220, y: 210 }), SIZE, WORK), { x: 260, y: 117 });
  // 窗口缩得比人还窄：不吸附，跟随时也只能居中挂住
  const narrowPet = { x: 140, y: 60, width: SIZE, height: SIZE };
  assert.equal(pickSitTarget(narrowPet, SIZE, WORK, [win({ hwnd: 'N', x: 100, y: 150, w: 120 })]), undefined);
  const narrow = followBounds(session, win({ hwnd: 'A', x: 100, y: 210, w: 120 }), SIZE, WORK);
  assert.equal(narrow.x, 85);
  // 目标窗口被拖出工作区：史蒂夫横向仍被夹在工作区里，不跟着滑出屏幕
  assert.equal(followBounds(session, win({ hwnd: 'A', x: 1830, y: 210, w: 900 }), SIZE, WORK).x, WORK.width - SIZE);
  assert.equal(followBounds(session, win({ hwnd: 'A', x: -800, y: 210, w: 900 }), SIZE, WORK).x, WORK.x);
});

test('坐窗口：办公模式只剩头，不尝试吸附', () => {
  const gate = { officeMode: false, bridgeReady: true, alwaysOnTop: true, dragging: false, dropping: false };
  assert.equal(canAttemptWindowSit(gate), true);
  assert.equal(canAttemptWindowSit({ ...gate, officeMode: true }), false);
  assert.equal(canAttemptWindowSit({ ...gate, bridgeReady: false }), false);
  assert.equal(canAttemptWindowSit({ ...gate, alwaysOnTop: false }), false);
  assert.equal(canAttemptWindowSit({ ...gate, dragging: true }), false);
  assert.equal(canAttemptWindowSit({ ...gate, dropping: true }), false);
});

test('坐窗口：关掉、最大化、被顶出屏幕上下都要跳下来', () => {
  assert.equal(shouldDropSit(undefined, WORK), true);
  assert.equal(shouldDropSit(win({ hwnd: 'A', maximized: true }), WORK), true);
  assert.equal(shouldDropSit(win({ hwnd: 'A', fullscreen: true }), WORK), true);
  assert.equal(shouldDropSit(win({ hwnd: 'A', y: -5 }), WORK), true);
  assert.equal(shouldDropSit(win({ hwnd: 'A', y: 1010 }), WORK), true);
  assert.equal(shouldDropSit(win({ hwnd: 'A', y: 210 }), WORK), false);
  // 贴着屏幕顶但没出去（y=88 这种豆包窗口）仍然可以坐着
  assert.equal(shouldDropSit(win({ hwnd: 'A', y: 88 }), WORK), false);
});

test('跳下落地：脚踩工作区下沿，整只都在屏幕里', () => {
  assert.equal(fallTargetY(WORK, SIZE), 890);
  assert.equal(fallTargetY({ x: 0, y: 40, width: 1920, height: 1000 }, SIZE), 890);
});
function sampleWorld(): string {
  return JSON.stringify({
    objects: [
      { id: 'block-1', kind: 'block', col: 2, row: 3, block: 'stone' },
      {
        id: 'pet-1', kind: 'pet', col: 4, row: 4,
        pet: { species: 'cat', tame: true, sitting: false, mood: 'neutral', health: 10, hunger: 20 },
      },
      { id: 'water-source', kind: 'fluid', col: 6, row: 5, fluid: 'water', source: true, level: 0 },
      { id: 'water-flow', kind: 'fluid', col: 7, row: 5, fluid: 'water', originId: 'water-source', distance: 1, level: 1 },
    ],
  });
}

async function makeEngine(): Promise<{ engine: WorldEngine; file: string }> {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'steve-world-layer-'));
  const file = path.join(dir, 'world.json');
  writeFileSync(file, sampleWorld(), 'utf8');
  const engine = new WorldEngine(file, { x: 0, y: 0, width: 1920, height: 1040 });
  await engine.restore();
  return { engine, file };
}

test('层级：默认全是桌面层，setLayer 单独切换并写盘', async () => {
  const { engine, file } = await makeEngine();
  const before = engine.snapshot().objects;
  assert.deepEqual(before.map((object) => object.layer), ['desktop', 'desktop', 'desktop', 'desktop']);

  assert.equal(engine.setLayer('block-1', 'top'), 1);
  const after = engine.snapshot().objects.find((object) => object.id === 'block-1');
  assert.equal(after?.layer, 'top');

  await new Promise((resolve) => setTimeout(resolve, 420));
  const persisted = JSON.parse(readFileSync(file, 'utf8')) as { objects: Array<{ id: string; layer?: string }> };
  assert.equal(persisted.objects.find((object) => object.id === 'block-1')?.layer, 'top');
});

test('层级：流体整片一起走，猫狗可以单独置顶', async () => {
  const { engine } = await makeEngine();
  assert.equal(engine.setLayer('water-flow', 'top'), 2);
  const fluids = engine.snapshot().objects.filter((object) => object.kind === 'fluid');
  assert.deepEqual(fluids.map((object) => object.layer), ['top', 'top']);

  assert.equal(engine.setLayer('water-source', 'desktop'), 2);
  const back = engine.snapshot().objects.filter((object) => object.kind === 'fluid');
  assert.deepEqual(back.map((object) => object.layer), ['desktop', 'desktop']);

  assert.equal(engine.setLayer('pet-1', 'top'), 1);
  assert.equal(engine.snapshot().objects.find((object) => object.id === 'pet-1')?.layer, 'top');
  // 重复切换同一层级不再产生变更
  assert.equal(engine.setLayer('pet-1', 'top'), 0);
});