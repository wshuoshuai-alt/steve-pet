import test from 'node:test';
import assert from 'node:assert/strict';
import { clampBoundsToWorkArea, draggedBounds, exceedsDragThreshold, snapBounds } from '../../src/shared/drag';

test('drag begins only at the four-pixel movement threshold', () => {
  assert.equal(exceedsDragThreshold({ x: 10, y: 10 }, { x: 13, y: 10 }), false);
  assert.equal(exceedsDragThreshold({ x: 10, y: 10 }, { x: 14, y: 10 }), true);
  assert.equal(exceedsDragThreshold({ x: 0, y: 0 }, { x: 3, y: 3 }), true);
});

test('dragged bounds preserve size and apply rounded cursor delta', () => {
  assert.deepEqual(
    draggedBounds({ x: 100, y: 200, width: 256, height: 256 }, { x: 10, y: 10 }, { x: 27.6, y: 4.4 }),
    { x: 118, y: 194, width: 256, height: 256 },
  );
});

test('snap bounds attach near work-area edges', () => {
  assert.deepEqual(
    snapBounds({ x: 12, y: 742, width: 256, height: 256 }, { x: 0, y: 0, width: 1440, height: 1000 }),
    { x: 0, y: 744, width: 256, height: 256 },
  );
});

test('clamp bounds keep the whole window inside work area', () => {
  const area = { x: 0, y: 0, width: 1440, height: 1000 };
  assert.deepEqual(
    clampBoundsToWorkArea({ x: -80, y: -20, width: 256, height: 256 }, area),
    { x: 0, y: 0, width: 256, height: 256 },
  );
  assert.deepEqual(
    clampBoundsToWorkArea({ x: 1300, y: 900, width: 256, height: 256 }, area),
    { x: 1184, y: 744, width: 256, height: 256 },
  );
  // 窗口比工作区还大时优先保证左上角可见
  assert.deepEqual(
    clampBoundsToWorkArea({ x: 500, y: 500, width: 2000, height: 1200 }, area),
    { x: 0, y: 0, width: 2000, height: 1200 },
  );
  // 负坐标的左侧副屏同样按工作区夹住
  assert.deepEqual(
    clampBoundsToWorkArea({ x: -2500, y: 900, width: 256, height: 256 }, { x: -1920, y: -200, width: 1920, height: 1040 }),
    { x: -1920, y: 584, width: 256, height: 256 },
  );
});

test('snap bounds clamp fully off-screen positions back into view', () => {
  assert.deepEqual(
    snapBounds({ x: 1800, y: 1200, width: 256, height: 256 }, { x: 0, y: 0, width: 1440, height: 1000 }),
    { x: 1184, y: 744, width: 256, height: 256 },
  );
});
