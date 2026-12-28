// 生成全部可放置方块的 Minecraft 原版风格等轴测背包图标。
// 依据 Minecraft 1.20.1 原版模型 JSON：
//   - 方块 / 台阶：block/block.json + block/cube.json、block/slab.json（GUI 展示旋转 [30,225,0]）
//   - 楼梯：block/stairs.json、栅栏：block/fence_inventory.json（GUI 展示旋转 [30,135,0]）
//   - 铁砧：block/template_anvil.json；附魔台：block/enchanting_table.json；TNT：block/tnt.json
// 面 UV 方向（north 镜像、east 镜像、top 沿 +x/+z）、面旋转与明暗系数均按原版规则，
// 在 128×128 透明画布上按固定 16×16×16 体素比例做带深度缓冲的光栅化，输出可直接内嵌的 data URI。
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { BLOCK_BY_ID, type BlockDef } from '../src/shared/mc-catalog';
import { MC_BLOCK_TEXTURES } from '../src/shared/mc-assets';

type FaceName = 'north' | 'south' | 'east' | 'west' | 'up' | 'down';
type UvRect = [number, number, number, number];
type FaceRotation = 0 | 90 | 180 | 270;

interface FaceSpec {
  tex: string;
  uv?: UvRect;
  rotation?: FaceRotation;
  tint?: string;
}
interface Box {
  x0: number; y0: number; z0: number; x1: number; y1: number; z1: number;
  faces: Partial<Record<FaceName, FaceSpec>>;
}
interface Model {
  /** 225 = 方块/台阶（正面朝右），135 = 楼梯/栅栏（相对方块绕 Y 旋转 -90°） */
  yaw: 225 | 135;
  boxes: Box[];
  /** 玻璃类：同时绘制背面并做半透明混合 */
  translucent?: boolean;
}
interface RawTex { width: number; height: number; data: Buffer; }

const SIZE = 128;
const TEX = 16;
const COS30 = Math.cos(Math.PI / 6);
const SIN30 = 0.5;
/** 固定比例：16 单位方块（投影后高 32 单位）落在 120px 内，居中于 128×128 画布 */
const SCALE = 3.75;
const CENTER = SIZE / 2;
const FULL_UV: UvRect = [0, 0, 16, 16];
const CAMERA = { x: 1, y: 1, z: -1 };

// sharp 是异步 API：一次性解压所有需要的贴图到缓存。
const textureCache = new Map<string, RawTex>();
function applyTint(data: Buffer, tint: string): void {
  const rgb = [1, 3, 5].map((start) => parseInt(tint.replace('#', '').slice(start - 1, start + 1), 16) / 255);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = Math.round(data[i]! * rgb[0]!);
    data[i + 1] = Math.round(data[i + 1]! * rgb[1]!);
    data[i + 2] = Math.round(data[i + 2]! * rgb[2]!);
  }
}
async function loadTexture(key: string, tint?: string): Promise<RawTex> {
  const normalized = key.replace(/\.png$/, '');
  const cacheKey = tint ? `${normalized}|${tint}` : normalized;
  const cached = textureCache.get(cacheKey);
  if (cached) return cached;
  const uri = MC_BLOCK_TEXTURES[`${normalized}.png`];
  if (!uri) throw new Error(`缺少方块贴图: ${normalized}`);
  const raw = await sharp(Buffer.from(uri.split(',')[1] ?? '', 'base64'))
    .ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  if (tint) applyTint(raw.data, tint);
  const tex: RawTex = { width: raw.info.width, height: raw.info.height, data: raw.data };
  textureCache.set(cacheKey, tex);
  return tex;
}

function F(tex: string, uv: UvRect = FULL_UV, rotation: FaceRotation = 0, tint?: string): FaceSpec {
  return { tex, uv, rotation, tint };
}

function cubeBox(faces: Record<FaceName, FaceSpec>, box: Partial<Pick<Box, 'x0' | 'y0' | 'z0' | 'x1' | 'y1' | 'z1'>> = {}): Box {
  return { x0: 0, y0: 0, z0: 0, x1: 16, y1: 16, z1: 16, ...box, faces };
}

function cubeModel(id: string, def: BlockDef): Model {
  const top = def.top;
  const side = def.side;
  const bottom = def.bottom;
  const faces: Record<FaceName, FaceSpec> = {
    up: F(top),
    down: F(bottom),
    north: F(side),
    south: F(side),
    east: F(side),
    west: F(side),
  };
  if (id === 'grass_block') {
    // 原版草方块顶面是灰阶贴图，由群系草色乘以染色；这里使用平原默认草色。
    faces.up = F('block/grass_block_top', FULL_UV, 0, '#79c05a');
  } else if (id === 'crafting_table') {
    // block/crafting_table.json：north/west 用 front，east/south 用 side，底面是 oak_planks。
    faces.up = F('block/crafting_table_top');
    faces.down = F('block/oak_planks');
    faces.north = F('block/crafting_table_front');
    faces.west = F('block/crafting_table_front');
    faces.east = F('block/crafting_table_side');
    faces.south = F('block/crafting_table_side');
  } else if (id === 'furnace') {
    // block/orientable.json：north 是炉口 front，east/west/south 是 side，底面同 top。
    faces.up = F('block/furnace_top');
    faces.down = F('block/furnace_top');
    faces.north = F('block/furnace_front');
  } else if (id === 'loom') {
    // block/loom.json：north 是 front，其余侧面是 side，底面是 loom_bottom。
    faces.up = F('block/loom_top');
    faces.down = F('block/loom_bottom');
    faces.north = F('block/loom_front');
  }
  return {
    yaw: 225,
    boxes: [cubeBox(faces)],
    translucent: id === 'glass' || id.endsWith('_stained_glass'),
  };
}

function tntModel(): Model {
  return {
    yaw: 225,
    boxes: [cubeBox({
      up: F('block/tnt_top'),
      down: F('block/tnt_bottom'),
      north: F('block/tnt_side'),
      south: F('block/tnt_side'),
      east: F('block/tnt_side'),
      west: F('block/tnt_side'),
    })],
  };
}

function slabModel(def: BlockDef): Model {
  return {
    yaw: 225,
    boxes: [{
      x0: 0, y0: 0, z0: 0, x1: 16, y1: 8, z1: 16,
      faces: {
        down: F(def.bottom),
        up: F(def.top),
        north: F(def.side, [0, 8, 16, 16]),
        south: F(def.side, [0, 8, 16, 16]),
        east: F(def.side, [0, 8, 16, 16]),
        west: F(def.side, [0, 8, 16, 16]),
      },
    }],
  };
}

function stairsModel(def: BlockDef): Model {
  // block/stairs.json：下层 16×8×16 满宽底板 + 上层 x=8..16 的 8×8×16 台阶，GUI y 旋转 135°。
  return {
    yaw: 135,
    boxes: [
      {
        x0: 0, y0: 0, z0: 0, x1: 16, y1: 8, z1: 16,
        faces: {
          down: F(def.bottom),
          up: F(def.top),
          north: F(def.side, [0, 8, 16, 16]),
          south: F(def.side, [0, 8, 16, 16]),
          east: F(def.side, [0, 8, 16, 16]),
          west: F(def.side, [0, 8, 16, 16]),
        },
      },
      {
        x0: 8, y0: 8, z0: 0, x1: 16, y1: 16, z1: 16,
        faces: {
          up: F(def.top, [8, 0, 16, 16]),
          north: F(def.side, [0, 0, 8, 8]),
          south: F(def.side, [8, 0, 16, 8]),
          west: F(def.side, [0, 0, 16, 8]),
          east: F(def.side, [0, 0, 16, 8]),
        },
      },
    ],
  };
}

function fenceModel(def: BlockDef): Model {
  // block/fence_inventory.json 的 8 个元素与逐面 UV 完全一致（含两侧外伸横栏端头），GUI y 旋转 135°。
  const S = def.side;
  return {
    yaw: 135,
    boxes: [
      // 两根立柱
      { x0: 6, y0: 0, z0: 0, x1: 10, y1: 16, z1: 4, faces: {
        down: F(S, [6, 0, 10, 4]), up: F(S, [6, 0, 10, 4]),
        north: F(S, [6, 0, 10, 16]), south: F(S, [6, 0, 10, 16]),
        west: F(S, [0, 0, 4, 16]), east: F(S, [0, 0, 4, 16]),
      } },
      { x0: 6, y0: 0, z0: 12, x1: 10, y1: 16, z1: 16, faces: {
        down: F(S, [6, 12, 10, 16]), up: F(S, [6, 12, 10, 16]),
        north: F(S, [6, 0, 10, 16]), south: F(S, [6, 0, 10, 16]),
        west: F(S, [12, 0, 16, 16]), east: F(S, [12, 0, 16, 16]),
      } },
      // 上横栏（中段 + 左右端头）
      { x0: 7, y0: 12, z0: 0, x1: 9, y1: 15, z1: 16, faces: {
        down: F(S, [7, 0, 9, 16]), up: F(S, [7, 0, 9, 16]),
        west: F(S, [0, 1, 16, 4]), east: F(S, [0, 1, 16, 4]),
      } },
      { x0: 7, y0: 12, z0: -2, x1: 9, y1: 15, z1: 0, faces: {
        down: F(S, [7, 0, 9, 2]), up: F(S, [7, 14, 9, 16]),
        north: F(S, [7, 1, 9, 4]), west: F(S, [14, 1, 16, 4]), east: F(S, [0, 1, 2, 4]),
      } },
      { x0: 7, y0: 12, z0: 16, x1: 9, y1: 15, z1: 18, faces: {
        down: F(S, [7, 14, 9, 16]), up: F(S, [7, 0, 9, 2]),
        south: F(S, [7, 1, 9, 4]), west: F(S, [0, 1, 2, 4]), east: F(S, [14, 1, 16, 4]),
      } },
      // 下横栏（中段 + 左右端头）
      { x0: 7, y0: 6, z0: 0, x1: 9, y1: 9, z1: 16, faces: {
        down: F(S, [7, 0, 9, 16]), up: F(S, [7, 0, 9, 16]),
        west: F(S, [0, 7, 16, 10]), east: F(S, [0, 7, 16, 10]),
      } },
      { x0: 7, y0: 6, z0: -2, x1: 9, y1: 9, z1: 0, faces: {
        down: F(S, [7, 0, 9, 2]), up: F(S, [7, 14, 9, 16]),
        north: F(S, [7, 7, 9, 10]), west: F(S, [14, 7, 16, 10]), east: F(S, [0, 7, 2, 10]),
      } },
      { x0: 7, y0: 6, z0: 16, x1: 9, y1: 9, z1: 18, faces: {
        down: F(S, [7, 14, 9, 16]), up: F(S, [7, 0, 9, 2]),
        south: F(S, [7, 7, 9, 10]), west: F(S, [0, 7, 2, 10]), east: F(S, [14, 7, 16, 10]),
      } },
    ],
  };
}

function anvilModel(def: BlockDef): Model {
  // block/template_anvil.json 的 4 个元素与逐面 UV/旋转。
  const body = def.side;
  const top = def.top;
  return {
    yaw: 225,
    boxes: [
      { x0: 2, y0: 0, z0: 2, x1: 14, y1: 4, z1: 14, faces: {
        down: F(body, [2, 2, 14, 14], 180), up: F(body, [2, 2, 14, 14], 180),
        north: F(body, [2, 12, 14, 16]), south: F(body, [2, 12, 14, 16]),
        west: F(body, [0, 2, 4, 14], 90), east: F(body, [4, 2, 0, 14], 270),
      } },
      { x0: 4, y0: 4, z0: 3, x1: 12, y1: 5, z1: 13, faces: {
        up: F(body, [4, 3, 12, 13], 180),
        north: F(body, [4, 11, 12, 12]), south: F(body, [4, 11, 12, 12]),
        west: F(body, [4, 3, 5, 13], 90), east: F(body, [5, 3, 4, 13], 270),
      } },
      { x0: 6, y0: 5, z0: 4, x1: 10, y1: 10, z1: 12, faces: {
        north: F(body, [6, 6, 10, 11]), south: F(body, [6, 6, 10, 11]),
        west: F(body, [5, 4, 10, 12], 90), east: F(body, [10, 4, 5, 12], 270),
      } },
      { x0: 3, y0: 10, z0: 0, x1: 13, y1: 16, z1: 16, faces: {
        down: F(body, [3, 0, 13, 16], 180), up: F(top, [3, 0, 13, 16], 180),
        north: F(body, [3, 0, 13, 16]), south: F(body, [3, 0, 13, 6]),
        west: F(body, [10, 0, 16, 16], 90), east: F(body, [16, 0, 10, 16], 270),
      } },
    ],
  };
}

function enchantingTableModel(def: BlockDef): Model {
  // block/enchanting_table.json：0..12 高的完整方块，侧面只取贴图 y=4..16。
  return {
    yaw: 225,
    boxes: [{
      x0: 0, y0: 0, z0: 0, x1: 16, y1: 12, z1: 16,
      faces: {
        down: F(def.bottom),
        up: F(def.top),
        north: F(def.side, [0, 4, 16, 16]),
        south: F(def.side, [0, 4, 16, 16]),
        east: F(def.side, [0, 4, 16, 16]),
        west: F(def.side, [0, 4, 16, 16]),
      },
    }],
  };
}

function buildModel(id: string): Model {
  if (id === 'tnt') return tntModel();
  const def = BLOCK_BY_ID[id];
  if (!def) throw new Error(`未知方块: ${id}`);
  if (id === 'anvil') return anvilModel(def);
  if (id === 'enchanting_table') return enchantingTableModel(def);
  if (def.shape === 'stairs') return stairsModel(def);
  if (def.shape === 'slab') return slabModel(def);
  if (def.shape === 'fence') return fenceModel(def);
  return cubeModel(id, def);
}

const FACE_NORMALS: Record<FaceName, [number, number, number]> = {
  up: [0, 1, 0], down: [0, -1, 0], north: [0, 0, -1], south: [0, 0, 1], east: [1, 0, 0], west: [-1, 0, 0],
};
const FACE_NAMES: FaceName[] = ['up', 'down', 'north', 'south', 'east', 'west'];

interface FaceVertex { x: number; y: number; z: number; u: number; v: number; }
function faceQuad(name: FaceName, box: Box): FaceVertex[] {
  const { x0, y0, z0, x1, y1, z1 } = box;
  // 每个顶点 (u,v) 为该面局部 0..1 坐标；u 向右、v 向下（从方块外侧看该面）。
  switch (name) {
    case 'up':
      return [
        { x: x0, y: y1, z: z0, u: 0, v: 0 }, { x: x1, y: y1, z: z0, u: 1, v: 0 },
        { x: x1, y: y1, z: z1, u: 1, v: 1 }, { x: x0, y: y1, z: z1, u: 0, v: 1 },
      ];
    case 'down':
      return [
        { x: x0, y: y0, z: z1, u: 0, v: 0 }, { x: x1, y: y0, z: z1, u: 1, v: 0 },
        { x: x1, y: y0, z: z0, u: 1, v: 1 }, { x: x0, y: y0, z: z0, u: 0, v: 1 },
      ];
    case 'north':
      return [
        { x: x1, y: y1, z: z0, u: 0, v: 0 }, { x: x0, y: y1, z: z0, u: 1, v: 0 },
        { x: x0, y: y0, z: z0, u: 1, v: 1 }, { x: x1, y: y0, z: z0, u: 0, v: 1 },
      ];
    case 'south':
      return [
        { x: x0, y: y1, z: z1, u: 0, v: 0 }, { x: x1, y: y1, z: z1, u: 1, v: 0 },
        { x: x1, y: y0, z: z1, u: 1, v: 1 }, { x: x0, y: y0, z: z1, u: 0, v: 1 },
      ];
    case 'east':
      return [
        { x: x1, y: y1, z: z1, u: 0, v: 0 }, { x: x1, y: y1, z: z0, u: 1, v: 0 },
        { x: x1, y: y0, z: z0, u: 1, v: 1 }, { x: x1, y: y0, z: z1, u: 0, v: 1 },
      ];
    case 'west':
      return [
        { x: x0, y: y1, z: z0, u: 0, v: 0 }, { x: x0, y: y1, z: z1, u: 1, v: 0 },
        { x: x0, y: y0, z: z1, u: 1, v: 1 }, { x: x0, y: y0, z: z0, u: 0, v: 1 },
      ];
  }
}

/** 把模型坐标（0..16）绕 Y 轴旋转 yaw=135 相对 225 的 -90°，再投影到等轴测屏幕。 */
function transformPoint(x: number, y: number, z: number, yaw: 225 | 135): { x: number; y: number; z: number } {
  if (yaw === 135) return { x: 16 - z, y, z: x };
  return { x, y, z };
}
function transformNormal(nx: number, ny: number, nz: number, yaw: 225 | 135): { x: number; y: number; z: number } {
  if (yaw === 135) return { x: -nz, y: ny, z: nx };
  return { x: nx, y: ny, z: nz };
}
function project(p: { x: number; y: number; z: number }): { sx: number; sy: number; depth: number } {
  const u = p.x - 8;
  const v = p.y - 8;
  const w = p.z - 8;
  return {
    sx: CENTER + (-(u + w) * COS30) * SCALE,
    sy: CENTER + ((u - w) * SIN30 - v) * SCALE,
    depth: (u + v - w) / Math.sqrt(3),
  };
}
function shadeFor(n: { x: number; y: number; z: number }): number {
  // 原版 Direction.getShade：上 1.0、下 0.5、南北 0.8、东西 0.6。
  if (n.y > 0.5) return 1.0;
  if (n.y < -0.5) return 0.5;
  if (Math.abs(n.z) > 0.5) return 0.8;
  return 0.6;
}

interface ProjectedFace {
  screen: Array<{ sx: number; sy: number; depth: number; u: number; v: number }>;
  tex: RawTex;
  uv: UvRect;
  rotation: FaceRotation;
  shade: number;
  depthAvg: number;
}

function sample(tex: RawTex, tx: number, ty: number): [number, number, number, number] {
  const x = Math.max(0, Math.min(tex.width - 1, tx));
  const y = Math.max(0, Math.min(tex.height - 1, ty));
  const i = (y * tex.width + x) * 4;
  return [tex.data[i] ?? 0, tex.data[i + 1] ?? 0, tex.data[i + 2] ?? 0, tex.data[i + 3] ?? 0];
}

function sampleFaceTexel(face: ProjectedFace, u: number, v: number): [number, number, number, number] {
  const rot = face.rotation;
  let tu = u;
  let tv = v;
  if (rot === 90) { tu = v; tv = 1 - u; }
  else if (rot === 180) { tu = 1 - u; tv = 1 - v; }
  else if (rot === 270) { tu = 1 - v; tv = u; }
  const [u0, v0, u1, v1] = face.uv;
  const px = (u0 + tu * (u1 - u0)) * (face.tex.width / TEX);
  const py = (v0 + tv * (v1 - v0)) * (face.tex.height / TEX);
  return sample(face.tex, Math.floor(px), Math.floor(py));
}

function rasterTriangles(
  face: ProjectedFace,
  visit: (index: number, depth: number, u: number, v: number) => void,
): void {
  const [p0, p1, p2, p3] = face.screen;
  for (const tri of [[p0!, p1!, p2!], [p0!, p2!, p3!]]) {
    const [a, b, c] = tri;
    const area = (b.sx - a.sx) * (c.sy - a.sy) - (c.sx - a.sx) * (b.sy - a.sy);
    if (Math.abs(area) < 1e-6) continue;
    const bx0 = Math.max(0, Math.floor(Math.min(a.sx, b.sx, c.sx)));
    const bx1 = Math.min(SIZE - 1, Math.ceil(Math.max(a.sx, b.sx, c.sx)));
    const by0 = Math.max(0, Math.floor(Math.min(a.sy, b.sy, c.sy)));
    const by1 = Math.min(SIZE - 1, Math.ceil(Math.max(a.sy, b.sy, c.sy)));
    for (let py = by0; py <= by1; py += 1) {
      for (let px = bx0; px <= bx1; px += 1) {
        // 所有三角形共享同一套顶点顺序（可能因旋转变成顺时针），用面积归一化的重心坐标即可。
        const x = px + 0.5;
        const y = py + 0.5;
        const w0 = ((b.sx - x) * (c.sy - y) - (c.sx - x) * (b.sy - y)) / area;
        const w1 = ((c.sx - x) * (a.sy - y) - (a.sx - x) * (c.sy - y)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < -1e-4 || w1 < -1e-4 || w2 < -1e-4) continue;
        visit(py * SIZE + px,
          w0 * a.depth + w1 * b.depth + w2 * c.depth,
          w0 * a.u + w1 * b.u + w2 * c.u,
          w0 * a.v + w1 * b.v + w2 * c.v);
      }
    }
  }
}

async function renderIcon(model: Model): Promise<Buffer> {
  const prepared: ProjectedFace[] = [];
  for (const box of model.boxes) {
    for (const name of FACE_NAMES) {
      const spec = box.faces[name];
      if (!spec) continue;
      const n0 = FACE_NORMALS[name];
      const n = transformNormal(n0[0], n0[1], n0[2], model.yaw);
      const facing = n.x * CAMERA.x + n.y * CAMERA.y + n.z * CAMERA.z;
      if (!model.translucent && facing <= 0.0001) continue;
      const screen = faceQuad(name, box).map((vertex) => {
        const p = transformPoint(vertex.x, vertex.y, vertex.z, model.yaw);
        const proj = project(p);
        return { sx: proj.sx, sy: proj.sy, depth: proj.depth, u: vertex.u, v: vertex.v };
      });
      const tex = await loadTexture(spec.tex, spec.tint);
      prepared.push({
        screen,
        tex,
        uv: spec.uv ?? FULL_UV,
        rotation: spec.rotation ?? 0,
        shade: shadeFor(n),
        depthAvg: screen.reduce((sum, vertex) => sum + vertex.depth, 0) / screen.length,
      });
    }
  }

  const pixels = Buffer.alloc(SIZE * SIZE * 4, 0);
  if (model.translucent) {
    // 玻璃类：从远到近做 alpha 混合，保留透光与背面框线。
    prepared.sort((a, b) => a.depthAvg - b.depthAvg);
    for (const face of prepared) {
      rasterTriangles(face, (index, _depth, u, v) => {
        const [r, g, b, a] = sampleFaceTexel(face, u, v);
        if (a < 8) return;
        const sa = a / 255;
        const di = index * 4;
        const da = pixels[di + 3]! / 255;
        const outA = sa + da * (1 - sa);
        if (outA <= 0.001) return;
        pixels[di] = Math.round((r * face.shade * sa + pixels[di]! * da * (1 - sa)) / outA);
        pixels[di + 1] = Math.round((g * face.shade * sa + pixels[di + 1]! * da * (1 - sa)) / outA);
        pixels[di + 2] = Math.round((b * face.shade * sa + pixels[di + 2]! * da * (1 - sa)) / outA);
        pixels[di + 3] = Math.round(outA * 255);
      });
    }
  } else {
    // 不透明方块：逐像素深度缓冲，保证楼梯/栅栏/铁砧重叠元素的前后遮挡正确。
    const zBuffer = new Float32Array(SIZE * SIZE).fill(-Infinity);
    for (const face of prepared) {
      rasterTriangles(face, (index, depth, u, v) => {
        const [r, g, b, a] = sampleFaceTexel(face, u, v);
        if (a < 128) return; // 镂空贴图（树叶）与透明像素
        if (depth <= zBuffer[index]!) return;
        zBuffer[index] = depth;
        const di = index * 4;
        pixels[di] = Math.max(0, Math.min(255, Math.round(r * face.shade)));
        pixels[di + 1] = Math.max(0, Math.min(255, Math.round(g * face.shade)));
        pixels[di + 2] = Math.max(0, Math.min(255, Math.round(b * face.shade)));
        pixels[di + 3] = 255;
      });
    }
  }
  return sharp(pixels, { raw: { width: SIZE, height: SIZE, channels: 4 } }).png({ compressionLevel: 9, palette: true }).toBuffer();
}

async function main(): Promise<void> {
  // 原版里酿造台、营火、门使用 2D 物品贴图（item/generated），不生成方块立体图标。
  const VANILLA_ITEM_SPRITES = new Set(['brewing_stand', 'campfire']);
  const ids: string[] = [];
  for (const def of Object.values(BLOCK_BY_ID)) {
    if (def.hiddenFromCreative) continue;
    if (def.shape === 'door') continue;
    if (VANILLA_ITEM_SPRITES.has(def.id)) continue;
    ids.push(def.id);
  }
  if (!ids.includes('tnt')) ids.push('tnt');

  const entries: Record<string, string> = {};
  const previews: Array<{ id: string; png: Buffer }> = [];
  for (const id of ids) {
    const png = await renderIcon(buildModel(id));
    entries[id] = `data:image/png;base64,${png.toString('base64')}`;
    previews.push({ id, png });
  }
  const out = path.resolve('src/shared/mc-block-icons.ts');
  const lines = [
    '// 由 tools/generate-block-icons.ts 生成，请勿手改。',
    '// 数据来源：Minecraft 1.20.1 原版方块模型与 GUI 展示旋转（方块/台阶 y=225°，楼梯/栅栏 y=135°），',
    '// 实体面 UV 贴图 + 深度缓冲等轴测 128×128 光栅化，作为背包/快捷栏/光标物品图标。',
    'export const MC_BLOCK_ICON_DATA: Record<string, string> = {',
    ...Object.entries(entries).map(([id, uri]) => `  ${JSON.stringify(id)}: ${JSON.stringify(uri)},`),
    '};',
    '',
  ];
  fs.writeFileSync(out, lines.join('\n'), 'utf8');

  // 全量预览拼图 + 关键方块 2× 放大预览，便于肉眼核对旋转/纹理/透明效果。
  const cols = 16;
  const rows = Math.ceil(previews.length / cols);
  const sheetPath = path.join(process.env.TEMP ?? '.', 'stevepet-block-icons-preview.png');
  await sharp({ create: { width: cols * 72, height: rows * 72, channels: 4, background: { r: 60, g: 52, b: 42, alpha: 1 } } })
    .composite(await Promise.all(previews.map(async ({ png }, index) => ({
      input: await sharp(png).resize(64, 64, { kernel: 'nearest' }).toBuffer(),
      left: (index % cols) * 72 + 4, top: Math.floor(index / cols) * 72 + 4,
    })))).png().toFile(sheetPath);

  const keyIds = [
    'oak_planks', 'grass_block', 'stone', 'furnace', 'crafting_table', 'bookshelf',
    'loom', 'enchanting_table', 'anvil', 'tnt', 'glass', 'red_stained_glass',
    'oak_leaves', 'white_wool', 'oak_stairs', 'cobblestone_stairs', 'oak_slab', 'oak_fence',
  ].filter((id) => entries[id]);
  const keyCols = 6;
  const keyRows = Math.ceil(keyIds.length / keyCols);
  const keyCell = 128;
  const keyPath = path.join(process.env.TEMP ?? '.', 'stevepet-block-icons-key.png');
  await sharp({ create: { width: keyCols * keyCell, height: keyRows * keyCell, channels: 4, background: { r: 60, g: 52, b: 42, alpha: 1 } } })
    .composite(await Promise.all(keyIds.map(async (id, index) => ({
      input: await sharp(Buffer.from(entries[id]!.split(',')[1]!, 'base64'))
        .resize(keyCell - 12, keyCell - 12, { kernel: 'nearest' }).toBuffer(),
      left: (index % keyCols) * keyCell + 6,
      top: Math.floor(index / keyCols) * keyCell + 6,
    })))).png().toFile(keyPath);

  console.log(`generated ${Object.keys(entries).length} icons -> ${out}`);
  console.log(`preview -> ${sheetPath}`);
  console.log(`key preview (${keyIds.join(', ')}) -> ${keyPath}`);
}
main().catch((error) => { console.error(error); process.exit(1); });