// 通用 3D 方块模型工作台 · 核心：数据规范化、geo.json 解析、Three.js 骨架与 UV 几何、姿态应用。
import * as THREE from './three.module.js';

const D = Math.PI / 180;
const V = (a) => [+(a?.[0] ?? 0), +(a?.[1] ?? 0), +(a?.[2] ?? 0)];

/** 把任意来源的对象规范成工程内部形状；缺字段补默认、多余姿态对齐到当前模型骨骼。 */
export function normalizeProject(raw) {
  const p = {
    name: raw?.name || '未命名工程',
    textureWidth: +(raw?.textureWidth || raw?.model?.textureWidth || 64),
    textureHeight: +(raw?.textureHeight || raw?.model?.textureHeight || 32),
    textureDataUrl: raw?.textureDataUrl || null,
    model: {
      identifier: raw?.model?.identifier || 'geometry.custom',
      textureWidth: +(raw?.model?.textureWidth || raw?.textureWidth || 64),
      textureHeight: +(raw?.model?.textureHeight || raw?.textureHeight || 32),
      bones: (raw?.model?.bones || []).map((b) => ({
        name: String(b.name || 'bone'),
        parent: b.parent || null,
        pivot: V(b.pivot),
        cubes: (b.cubes || []).map((c) => ({
          origin: V(c.origin), size: V(c.size), uv: V(c.uv).slice(0, 2), mirror: !!c.mirror,
        })),
      })),
    },
    slots: {},
    animations: Array.isArray(raw?.animations) ? raw.animations : [],
    animationLoop: raw?.animationLoop || null,
    poseMode: raw?.poseMode === 'absolute' ? 'absolute' : 'hierarchy',
  };
  for (const [slotName, slot] of Object.entries(raw?.slots || {})) {
    const bones = {};
    for (const b of p.model.bones) {
      // 兼容两种槽写法：导入用的扁平 {body:{...}} 与内部/存档用的 {bones:{body:{...}}}。
      // 少了这层兜底，工程存盘后再读、或示例载入后 switchProject 二次归一化，都会把姿态洗成默认值。
      const src = slot?.bones?.[b.name] ?? slot?.[b.name] ?? {};
      bones[b.name] = {
        p: V(src.p ?? b.pivot),
        r: V(src.r),
        hidden: !!src.hidden,
        cubes: b.cubes.map((_c, i) => {
          const s = src.cubes?.[i] || {};
          return { off: V(s.off), rot: V(s.rot), scale: s.scale ? V(s.scale) : [1, 1, 1], hidden: !!s.hidden };
        }),
      };
    }
    p.slots[slotName] = { bones };
  }
  if (!Object.keys(p.slots).length) p.slots.stand = { bones: defaultPose(p.model).bones };
  return p;
}

export function defaultPose(model) {
  const bones = {};
  for (const b of model.bones) {
    bones[b.name] = {
      p: [...b.pivot], r: [0, 0, 0], hidden: false,
      cubes: b.cubes.map(() => ({ off: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], hidden: false })),
    };
  }
  return { bones };
}

/** 解析用户粘贴的 geo.json：兼容 Bedrock 外层 {minecraft:geometry:[...]} 与裸 {bones:[...]}。 */
export function parseGeoJson(text) {
  const obj = JSON.parse(text);
  let geo = obj;
  if (obj?.['minecraft:geometry']) geo = obj['minecraft:geometry'][0];
  if (!geo?.bones && geo?.['minecraft:geometry']) geo = geo['minecraft:geometry'][0];
  if (!Array.isArray(geo?.bones)) throw new Error('找不到 bones 数组');
  const model = {
    identifier: geo.description?.identifier || geo.identifier || 'geometry.custom',
    textureWidth: +(geo.description?.texture_width || geo.textureWidth || 64),
    textureHeight: +(geo.description?.texture_height || geo.textureHeight || 32),
    bones: geo.bones.map((b) => ({
      name: String(b.name || 'bone'), parent: b.parent || null, pivot: V(b.pivot),
      cubes: (b.cubes || []).map((c) => ({ origin: V(c.origin), size: V(c.size), uv: V(c.uv).slice(0, 2), mirror: !!c.mirror })),
    })),
  };
  return model;
}

/** Java 版 box UV：按面展开像素矩形。 */
export function faceRects(size, uv, tw, th) {
  const [w, h, d] = size, [u, v] = uv;
  return {
    right: { x: u, y: v + d, w: d, h },
    front: { x: u + d, y: v + d, w, h },
    left: { x: u + d + w, y: v + d, w: d, h },
    back: { x: u + d + w + d, y: v + d, w, h },
    top: { x: u + d, y: v, w, h: d },
    bottom: { x: u + d + w, y: v, w, h: d },
  };
}

const FACE_ORDER = ['right', 'left', 'top', 'bottom', 'back', 'front'];
const CORNERS = [
  [[1,1,1],[1,1,-1],[1,-1,1],[1,-1,-1]],
  [[-1,1,-1],[-1,1,1],[-1,-1,-1],[-1,-1,1]],
  [[1,1,1],[-1,1,1],[1,1,-1],[-1,1,-1]],
  [[1,-1,-1],[-1,-1,-1],[1,-1,1],[-1,-1,1]],
  [[1,1,1],[-1,1,1],[1,-1,1],[-1,-1,1]],
  [[1,1,-1],[-1,1,-1],[1,-1,-1],[-1,-1,-1]],
];
const SHADE = [0.92, 0.92, 1, 0.86, 1, 0.88];

/** 单个 cube 的几何：有贴图用展开 UV，无贴图用顶点色（方便纯色看骨架）。 */
function cubeGeometry(cube, tw, th, textured) {
  const [w, h, d] = cube.size;
  const hw = w / 2, hh = h / 2, hd = d / 2;
  const rects = faceRects(cube.size, cube.uv, tw, th);
  const pos = [], uvs = [], colors = [], idx = [];
  let base = 0;
  FACE_ORDER.forEach((faceName, face) => {
    const r = rects[faceName];
    const light = SHADE[face];
    CORNERS[face].forEach((c, i) => {
      pos.push(c[0] * hw, c[1] * hh, c[2] * hd);
      const u1 = r.x / tw, u2 = (r.x + r.w) / tw;
      const vt = 1 - r.y / th, vb = 1 - (r.y + r.h) / th;
      const uvCorner = [[u1, vt], [u2, vt], [u1, vb], [u2, vb]][i];
      uvs.push(cube.mirror ? u2 - (uvCorner[0] - u1) : uvCorner[0], uvCorner[1]);
      colors.push(light, light, light);
    });
    if (face === 2 || face === 3) idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    else idx.push(base, base + 2, base + 1, base + 2, base + 3, base + 1);
    base += 4;
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  void textured;
  return g;
}

export function makeTexture(dataUrl) {
  if (!dataUrl) return null;
  const t = new THREE.TextureLoader().load(dataUrl);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** 骨架：与编辑器语义一致——所有骨骼平铺挂 root（姿态位置用绝对坐标），cube 局部中心=origin+size/2-pivot。 */
export function buildRig(project, texture) {
  const root = new THREE.Group();
  const bones = new Map();
  const textured = !!texture;
  const material = textured
    ? new THREE.MeshLambertMaterial({ map: texture, vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.05, transparent: true })
    : null;
  const colorMats = new Map();
  const boneColors = [0xff9f7f, 0x6fa8ff, 0x9b7bff, 0x6fdc9a, 0xffd166, 0xff6fd8, 0x5fd6c8, 0xf08fb0, 0xc0e055, 0xe08a5f];
  project.model.bones.forEach((b, bi) => {
    const g = new THREE.Group();
    g.name = b.name;
    g.userData.pivot = V(b.pivot);
    bones.set(b.name, g);
    root.add(g);
    b.cubes.forEach((c, ci) => {
      const mat = textured ? material : (colorMats.get(bi) || (() => {
        const m = new THREE.MeshLambertMaterial({ color: boneColors[bi % boneColors.length], vertexColors: true, side: THREE.DoubleSide });
        colorMats.set(bi, m); return m;
      })());
      const mesh = new THREE.Mesh(cubeGeometry(c, project.model.textureWidth, project.model.textureHeight, textured), mat);
      mesh.userData.base = [
        c.origin[0] + c.size[0] / 2 - b.pivot[0],
        c.origin[1] + c.size[1] / 2 - b.pivot[1],
        c.origin[2] + c.size[2] / 2 - b.pivot[2],
      ];
      mesh.name = `${b.name}:cube:${ci}`;
      mesh.userData.isCube = true;
      g.add(mesh);
    });
  });
  return { root, bones, material, colorMats: [...colorMats.values()] };
}

/** 计算各骨骼的世界矩阵（含 parent 层级继承）。
 *  语义：bs.p/bs.r 仍是编辑者看到的"模型空间绝对姿态"。当骨骼有 parent 时，
 *  父骨骼相对静止姿态的变换（rest→world）会叠加到子上：
 *    groupBone = restToWorld(parent) × T(bs.p) × R(bs.r)
 *    restToWorld(parent) = groupParent × T(-parent.pivot)
 *  静止状态下 restToWorld 为单位阵，因此无 parent 或父未动时行为与平铺模式完全一致。
 *  循环 parent 引用会被断开（退化为无 parent），避免死循环。
 *  project.poseMode='absolute' 时彻底关掉继承：骨骼位置/旋转就是世界值，
 *  与桌宠运行时 applyTunedPose 的口径一致（那边每个骨骼的 r 都是绝对角度）。 */
export function boneWorldMatrices(project, pose, delta = null) {
  const absolute = project?.poseMode === 'absolute' || pose?.absolute === true;
  const byName = new Map(project.model.bones.map((b) => [b.name, b]));
  const groupMat = new Map();
  const computing = new Set();
  const I = new THREE.Matrix4();
  const cubeBaseOf = (bone, i = 0) => {
    const c = bone.cubes[i] || { origin: [0, 0, 0], size: [0, 0, 0], uv: [0, 0] };
    return [
      c.origin[0] + c.size[0] / 2 - bone.pivot[0],
      c.origin[1] + c.size[1] / 2 - bone.pivot[1],
      c.origin[2] + c.size[2] / 2 - bone.pivot[2],
    ];
  };
  const rotXv = (v, a) => [v[0], v[1] * Math.cos(a) - v[2] * Math.sin(a), v[1] * Math.sin(a) + v[2] * Math.cos(a)];
  /** 猫尾：第二节的节点位置由第一节尾梢反推（工作台和游戏同一套算法）。 */
  const chainJoint = (first, fbs, fcubes, second, sbs) => {
    const g1 = byName.get(first), g2 = byName.get(second);
    if (!g1 || !g2 || !g1.cubes[0] || !g2.cubes[0]) return null;
    const half1 = g1.cubes[0].size[1] / 2, half2 = g2.cubes[0].size[1] / 2;
    const b1 = cubeBaseOf(g1, 0), b2 = cubeBaseOf(g2, 0);
    const c1 = (fcubes?.[0]?.rot?.[0] || 0) * D, c2 = (sbs.cubes?.[0]?.rot?.[0] || 0) * D;
    const tip1l = rotXv([b1[0], b1[1] + rotXv([0, -half1, 0], c1)[1], b1[2] + rotXv([0, -half1, 0], c1)[2]], fbs.r[0] * D);
    const joint = [fbs.p[0] + tip1l[0], fbs.p[1] + tip1l[1], fbs.p[2] + tip1l[2]];
    const top2l = rotXv([b2[0], b2[1] + rotXv([0, half2, 0], c2)[1], b2[2] + rotXv([0, half2, 0], c2)[2]], sbs.r[0] * D);
    return [joint[0] - top2l[0], joint[1] - top2l[1], joint[2] - top2l[2]];
  };

  const ownMatrix = (b) => {
    const bs = pose?.bones?.[b.name] || { p: b.pivot, r: [0, 0, 0] };
    const d = delta?.bones?.[b.name]?.dr || [0, 0, 0];
    const e = new THREE.Euler(
      (bs.r[0] || 0) * D + (d[0] || 0),
      (bs.r[1] || 0) * D + (d[1] || 0),
      (bs.r[2] || 0) * D + (d[2] || 0),
      'XYZ',
    );
    let p = bs.p;
    if (absolute && b.name === 'tail2' && b.parent === 'tail1') {
      const firstPose = pose?.bones?.['tail1'];
      const joint = firstPose ? chainJoint('tail1', firstPose, firstPose.cubes, 'tail2', bs) : null;
      if (joint) p = joint;
    }
    return new THREE.Matrix4().makeTranslation(p[0], p[1], p[2])
      .multiply(new THREE.Matrix4().makeRotationFromEuler(e));
  };

  const compute = (b) => {
    if (groupMat.has(b.name) || computing.has(b.name)) return;
    computing.add(b.name);
    const parent = absolute ? null : (b.parent ? byName.get(b.parent) : null);
    let restToWorld = I.clone();
    if (parent && parent.name !== b.name) {
      if (!groupMat.has(parent.name) && !computing.has(parent.name)) compute(parent);
      if (groupMat.has(parent.name)) {
        restToWorld = groupMat.get(parent.name).clone()
          .multiply(new THREE.Matrix4().makeTranslation(-parent.pivot[0], -parent.pivot[1], -parent.pivot[2]));
      }
    }
    groupMat.set(b.name, restToWorld.multiply(ownMatrix(b)));
    computing.delete(b.name);
  };

  for (const b of project.model.bones) compute(b);
  return groupMat;
}

/** 把姿态（可含动画增量）应用到骨架。delta 为 null 时纯静态。 */
export function applyPose(rig, project, pose, delta = null, mode = {}) {
  const matrices = boneWorldMatrices(project, pose, delta);
  const pos = new THREE.Vector3(), quat = new THREE.Quaternion(), scl = new THREE.Vector3();
  for (const b of project.model.bones) {
    const g = rig.bones.get(b.name);
    const bs = pose?.bones?.[b.name];
    if (!g || !bs) continue;
    const m = matrices.get(b.name);
    if (m) {
      m.decompose(pos, quat, scl);
      g.position.copy(pos);
      g.quaternion.copy(quat);
    }
    g.visible = !bs.hidden;
    let ci = 0;
    g.children.forEach((mesh) => {
      if (!mesh.userData.isCube) return; // 跳过选中高亮描边
      const cs = bs.cubes[ci++];
      if (!cs) { mesh.visible = false; return; }
      const base = mesh.userData.base;
      mesh.position.set(base[0] + cs.off[0], base[1] + cs.off[1], base[2] + cs.off[2]);
      mesh.rotation.set(cs.rot[0] * D, cs.rot[1] * D, cs.rot[2] * D);
      mesh.scale.set(cs.scale[0], cs.scale[1], cs.scale[2]);
      mesh.visible = !bs.hidden && !cs.hidden;
      mesh.material.wireframe = !!mode.wireframe;
    });
  }
}

/** 姿态线性插值（动画补间用）。 */
export function lerpPose(a, b, t) {
  const mix = (x, y) => x + (y - x) * t;
  const out = { bones: {} };
  const names = new Set([...Object.keys(a?.bones || {}), ...Object.keys(b?.bones || {})]);
  for (const n of names) {
    const A = a?.bones?.[n], B = b?.bones?.[n];
    if (!A || !B) { out.bones[n] = B || A; continue; }
    const cubes = (A.cubes || []).map((ca, i) => {
      const cb = B.cubes[i] || ca;
      return {
        off: ca.off.map((v, k) => mix(v, cb.off[k])),
        rot: ca.rot.map((v, k) => mix(v, cb.rot[k])),
        scale: ca.scale.map((v, k) => mix(v, cb.scale[k])),
        hidden: t < 0.5 ? ca.hidden : cb.hidden,
      };
    });
    out.bones[n] = {
      p: A.p.map((v, k) => mix(v, B.p[k])),
      r: A.r.map((v, k) => mix(v, B.r[k])),
      hidden: t < 0.5 ? A.hidden : B.hidden,
      cubes,
    };
  }
  return out;
}

/** 缓动函数集合：名称 → (t∈[0,1])=>eased∈[0,1]。 */
export const EASINGS = {
  linear: (t) => t,
  smooth: (t) => t * t * (3 - 2 * t),
  easeIn: (t) => t * t * t,
  easeOut: (t) => 1 - Math.pow(1 - t, 3),
  easeInOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
};
export const ease = (name, t) => (EASINGS[name] || EASINGS.smooth)(clamp(t, 0, 1));

/** 把基础姿态与关键帧覆盖合并成一份完整姿态（只覆盖指定骨骼）。 */
export function mergePose(base, override) {
  if (!override?.bones) return base;
  const bones = {};
  for (const [name, bs] of Object.entries(base?.bones || {})) {
    const ov = override.bones[name];
    if (!ov) { bones[name] = bs; continue; }
    bones[name] = {
      p: ov.p ? V(ov.p) : bs.p,
      r: ov.r ? V(ov.r) : bs.r,
      hidden: ov.hidden === undefined ? bs.hidden : !!ov.hidden,
      cubes: bs.cubes.map((cs, i) => {
        const oc = ov.cubes?.[i];
        if (!oc) return cs;
        return {
          off: oc.off ? V(oc.off) : cs.off,
          rot: oc.rot ? V(oc.rot) : cs.rot,
          scale: oc.scale ? V(oc.scale) : cs.scale,
          hidden: oc.hidden === undefined ? cs.hidden : !!oc.hidden,
        };
      }),
    };
  }
  return { bones };
}

/** 逐骨骼插值：只对 offset 中出现的骨骼做 lerp，其余沿用 base。 */
export function lerpPosePartial(base, target, t, boneNames = null) {
  const names = boneNames ? boneNames : new Set([...Object.keys(base?.bones || {}), ...Object.keys(target?.bones || {})]);
  const mixed = lerpPose(base, target, t);
  if (!boneNames) return mixed;
  const bones = {};
  for (const [name, bs] of Object.entries(base?.bones || {})) bones[name] = mixed.bones[name] || bs;
  for (const name of boneNames) if (target?.bones?.[name] && mixed.bones[name]) bones[name] = mixed.bones[name];
  return { bones };
}

export const smooth = (t) => t * t * (3 - 2 * t);
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export { D };
