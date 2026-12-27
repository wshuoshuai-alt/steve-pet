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

export interface OrbLayoutPreset {
  version: 2;
  coordinateSpace: 'offsetFromSteveBodyCenterPx';
  origin: 'steve-body-center';
  reference: {
    workArea: { x: number; y: number; width: number; height: number };
    body: { pet: { x: number; y: number; width: number; height: number }; origin: { x: number; y: number } };
    head: { pet: { x: number; y: number; width: number; height: number }; origin: { x: number; y: number } };
  };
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
  layouts: {
    body: {
      '1': [{ action: 'safe-boost', offsetX: 0, offsetY: -92 }],
      '2': [
        { action: 'safe-boost', offsetX: -27, offsetY: -92 },
        { action: 'system-boost', offsetX: 27, offsetY: -92 },
      ],
      '3': [
        { action: 'safe-boost', offsetX: -54, offsetY: -92 },
        { action: 'system-boost', offsetX: 0, offsetY: -122 },
        { action: 'search', offsetX: 54, offsetY: -92 },
      ],
      '4': [
        { action: 'safe-boost', offsetX: -77, offsetY: -73 },
        { action: 'system-boost', offsetX: -22, offsetY: -107 },
        { action: 'search', offsetX: 41, offsetY: -106 },
        { action: 'screenshot', offsetX: 94, offsetY: -75 },
      ],
      '5': [
        { action: 'safe-boost', offsetX: -84, offsetY: -66 },
        { action: 'system-boost', offsetX: -50, offsetY: -103 },
        { action: 'search', offsetX: 3, offsetY: -109 },
        { action: 'screenshot', offsetX: 56, offsetY: -94 },
        { action: 'clipboard', offsetX: 89, offsetY: -52 },
      ],
      '6': [
        { action: 'safe-boost', offsetX: -89, offsetY: -29 },
        { action: 'system-boost', offsetX: -78, offsetY: -88 },
        { action: 'search', offsetX: -27, offsetY: -118 },
        { action: 'screenshot', offsetX: 31, offsetY: -112 },
        { action: 'clipboard', offsetX: 79, offsetY: -77 },
        { action: 'dashboard', offsetX: 88, offsetY: -24 },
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