/**
 * 悬浮球布局预设：坐标以史蒂夫身体正中（实际渲染舞台中心，已扣掉脚底 HUD 留白）为原点。
 * 由 tools/orb-layout-editor.html 导出 JSON 后，整段替换 ORB_LAYOUT_PRESET 即可写回程序。
 */
export type OrbLayoutAnchor = 'body' | 'head';

export type OrbLayoutAction =
  | 'safe-boost'
  | 'system-boost'
  | 'search'
  | 'screenshot'
  | 'clipboard'
  | 'dashboard';

export interface OrbLayoutPoint {
  action: OrbLayoutAction;
  offsetX: number;
  offsetY: number;
}

export interface OrbLayoutSymmetrySpec {
  axis: number[];
  pairs: [number, number][];
}

export interface OrbLayoutPreset {
  version: 2;
  coordinateSpace: 'offsetFromSteveBodyCenterPx';
  origin: 'steve-body-center';
  reference: {
    workArea: { x: number; y: number; width: number; height: number };
    body: { pet: { x: number; y: number; width: number; height: number }; origin: { x: number; y: number } };
    head: { pet: { x: number; y: number; width: number; height: number }; origin: { x: number; y: number } };
  };
  symmetry: Record<OrbLayoutAnchor, Record<string, OrbLayoutSymmetrySpec>>;
  layouts: Record<OrbLayoutAnchor, Record<string, OrbLayoutPoint[]>>;
}

/** 与渲染层 syncHudScale 保持一致：窗口底部为脚底 HUD 预留的高度。 */
export function petStageCenter(pet: { x: number; y: number; width: number; height: number }): { x: number; y: number } {
  const scale = pet.width / 176;
  const hudHeight = Math.round(12 * scale);
  const stageHeight = Math.max(0, Math.round(pet.height - (hudHeight + 2)));
  return {
    x: Math.round(pet.x + pet.width / 2),
    y: Math.round(pet.y + stageHeight / 2),
  };
}

export const ORB_LAYOUT_PRESET: OrbLayoutPreset = {
  version: 2,
  coordinateSpace: 'offsetFromSteveBodyCenterPx',
  origin: 'steve-body-center',
  reference: {
    workArea: { x: 0, y: 0, width: 1920, height: 1080 },
    body: { pet: { x: 850, y: 400, width: 220, height: 220 }, origin: { x: 960, y: 502 } },
    head: { pet: { x: 938, y: 488, width: 44, height: 44 }, origin: { x: 960, y: 508 } },
  },
  symmetry: {
    body: {
      '1': { axis: [0], pairs: [] },
      '2': { axis: [], pairs: [[0, 1]] },
      '3': { axis: [1], pairs: [[0, 2]] },
      '4': { axis: [], pairs: [[0, 3], [1, 2]] },
      '5': { axis: [2], pairs: [[0, 4], [1, 3]] },
      '6': { axis: [], pairs: [[0, 5], [1, 4], [2, 3]] },
    },
    head: {
      '1': { axis: [0], pairs: [] },
      '2': { axis: [], pairs: [[0, 1]] },
      '3': { axis: [1], pairs: [[0, 2]] },
      '4': { axis: [0, 2], pairs: [[1, 3]] },
      '5': { axis: [0], pairs: [[1, 4], [2, 3]] },
      '6': { axis: [0, 3], pairs: [[1, 5], [2, 4]] },
    },
  },
  layouts: {
    body: {
      '1': [{ action: 'safe-boost', offsetX: 0, offsetY: -70 }],
      '2': [
        { action: 'safe-boost', offsetX: -31, offsetY: -70 },
        { action: 'system-boost', offsetX: 31, offsetY: -70 },
      ],
      '3': [
        { action: 'safe-boost', offsetX: -52, offsetY: -27 },
        { action: 'system-boost', offsetX: 0, offsetY: -70 },
        { action: 'search', offsetX: 52, offsetY: -27 },
      ],
      '4': [
        { action: 'safe-boost', offsetX: -53, offsetY: -25 },
        { action: 'system-boost', offsetX: -25, offsetY: -70 },
        { action: 'search', offsetX: 25, offsetY: -70 },
        { action: 'screenshot', offsetX: 53, offsetY: -25 },
      ],
      '5': [
        { action: 'safe-boost', offsetX: -62, offsetY: 13 },
        { action: 'system-boost', offsetX: -45, offsetY: -39 },
        { action: 'search', offsetX: 0, offsetY: -70 },
        { action: 'screenshot', offsetX: 45, offsetY: -39 },
        { action: 'clipboard', offsetX: 62, offsetY: 13 },
      ],
      '6': [
        { action: 'safe-boost', offsetX: -62, offsetY: 23 },
        { action: 'system-boost', offsetX: -57, offsetY: -22 },
        { action: 'search', offsetX: -28, offsetY: -70 },
        { action: 'screenshot', offsetX: 28, offsetY: -70 },
        { action: 'clipboard', offsetX: 57, offsetY: -22 },
        { action: 'dashboard', offsetX: 62, offsetY: 23 },
      ],
    },
    head: {
      '1': [{ action: 'safe-boost', offsetX: 0, offsetY: -48 }],
      '2': [
        { action: 'safe-boost', offsetX: -27, offsetY: -48 },
        { action: 'system-boost', offsetX: 27, offsetY: -48 },
      ],
      '3': [
        { action: 'safe-boost', offsetX: -54, offsetY: -48 },
        { action: 'system-boost', offsetX: 0, offsetY: -78 },
        { action: 'search', offsetX: 54, offsetY: -48 },
      ],
      '4': [
        { action: 'safe-boost', offsetX: 0, offsetY: -61 },
        { action: 'system-boost', offsetX: 61, offsetY: 0 },
        { action: 'search', offsetX: 0, offsetY: 61 },
        { action: 'screenshot', offsetX: -61, offsetY: 0 },
      ],
      '5': [
        { action: 'safe-boost', offsetX: 0, offsetY: -61 },
        { action: 'system-boost', offsetX: 58, offsetY: -19 },
        { action: 'search', offsetX: 36, offsetY: 49 },
        { action: 'screenshot', offsetX: -36, offsetY: 49 },
        { action: 'clipboard', offsetX: -58, offsetY: -19 },
      ],
      '6': [
        { action: 'safe-boost', offsetX: 0, offsetY: -61 },
        { action: 'system-boost', offsetX: 53, offsetY: -31 },
        { action: 'search', offsetX: 53, offsetY: 31 },
        { action: 'screenshot', offsetX: 0, offsetY: 61 },
        { action: 'clipboard', offsetX: -53, offsetY: 31 },
        { action: 'dashboard', offsetX: -53, offsetY: -31 },
      ],
    },
  },
};