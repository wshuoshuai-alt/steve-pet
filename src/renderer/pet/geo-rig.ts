// 原版 bedrock geo.json → Three.js 骨架。几何/UV/pivot 全部来自数据，禁止手捏盒子。
import * as THREE from 'three';
import { PET_GEOMETRY, type GeoBone, type GeoCube, type GeoModelData } from '../../shared/pet-geo';

export type PetSpecies = 'wolf' | 'cat';
type Vec3 = [number, number, number];
export interface Rect { x: number; y: number; w: number; h: number }

/** Java 版 box UV 展开。size = [w,h,d]，(u,v) 为贴图左上角像素坐标。 */
export function faceRects(size: Vec3, uv: [number, number]): Record<'right' | 'front' | 'left' | 'back' | 'top' | 'bottom', Rect> {
  const [w, h, d] = size;
  const [u, v] = uv;
  return {
    right: { x: u, y: v + d, w: d, h },
    front: { x: u + d, y: v + d, w, h },
    left: { x: u + d + w, y: v + d, w: d, h },
    back: { x: u + d + w + d, y: v + d, w, h },
    top: { x: u + d, y: v, w, h: d },
    bottom: { x: u + d + w, y: v, w, h: d },
  };
}

/** geo.json 的 cube.origin 是模型空间绝对坐标；mesh 挂在 pivot 节点下，
 *  所以局部中心 = 绝对中心 - pivot。世界坐标仍等于 origin + size/2。 */
export function cubeCenterInBone(cube: GeoCube, pivot: Vec3): Vec3 {
  return [
    cube.origin[0] + cube.size[0] / 2 - pivot[0],
    cube.origin[1] + cube.size[1] / 2 - pivot[1],
    cube.origin[2] + cube.size[2] / 2 - pivot[2],
  ];
}

/** 骨骼相对父级（或模型根）的位移；pivot 均为模型空间绝对坐标。
 *  根骨骼必须放在自己的 pivot 上，否则 cube 减完 pivot 后整体错位。 */
export function boneOffset(bone: GeoBone, parent: GeoBone | undefined): Vec3 {
  if (!parent) return [...bone.pivot];
  return [
    bone.pivot[0] - parent.pivot[0],
    bone.pivot[1] - parent.pivot[1],
    bone.pivot[2] - parent.pivot[2],
  ];
}

function cubeGeometry(size: Vec3, uv: [number, number], texWidth: number, texHeight: number): THREE.BufferGeometry {
  const [width, height, depth] = size;
  const hw = width / 2;
  const hh = height / 2;
  const hd = depth / 2;
  const rects = faceRects(size, uv);
  // 面序：+X(right), -X(left), +Y(top), -Y(bottom), +Z(back), -Z(front)。
  // 原版 -Z 是脸，+Z 必须用 back，否则看到后脑勺。
  const order: Rect[] = [rects.right, rects.left, rects.top, rects.bottom, rects.back, rects.front];
  const corners: Vec3[][] = [
    [[hw, hh, hd], [hw, hh, -hd], [hw, -hh, hd], [hw, -hh, -hd]],
    [[-hw, hh, -hd], [-hw, hh, hd], [-hw, -hh, -hd], [-hw, -hh, hd]],
    [[-hw, hh, hd], [hw, hh, hd], [-hw, hh, -hd], [hw, hh, -hd]],
    [[-hw, -hh, -hd], [hw, -hh, -hd], [-hw, -hh, hd], [hw, -hh, hd]],
    [[-hw, hh, hd], [hw, hh, hd], [-hw, -hh, hd], [hw, -hh, hd]],
    [[hw, hh, -hd], [-hw, hh, -hd], [hw, -hh, -hd], [-hw, -hh, -hd]],
  ];
  const shade = [0.9, 0.9, 1, 0.88, 1, 0.86];
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  let base = 0;
  order.forEach((rect, face) => {
    const u1 = rect.x / texWidth;
    const u2 = (rect.x + rect.w) / texWidth;
    const vTop = 1 - rect.y / texHeight;
    const vBottom = 1 - (rect.y + rect.h) / texHeight;
    const uvCorners: [number, number][] = [[u1, vTop], [u2, vTop], [u1, vBottom], [u2, vBottom]];
    const light = shade[face] ?? 1;
    corners[face]!.forEach((corner, index) => {
      positions.push(corner[0], corner[1], corner[2]);
      uvs.push(uvCorners[index]![0], uvCorners[index]![1]);
      colors.push(light, light, light);
    });
    if (face === 2 || face === 3) indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    else indices.push(base, base + 2, base + 1, base + 2, base + 3, base + 1);
    base += 4;
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export interface PetRig {
  root: THREE.Group;
  bones: Map<string, THREE.Group>;
}

/** 从原版数据搭骨架。贴图由调用方提供（base64 data URI），离线可用。 */
export function buildPetRig(species: PetSpecies, texture: THREE.Texture): PetRig {
  const data: GeoModelData = PET_GEOMETRY[species];
  const bones = new Map<string, THREE.Group>();
  const groups = new Map<string, THREE.Group>();
  const material = new THREE.MeshLambertMaterial({
    map: texture,
    transparent: true,
    alphaTest: 0.08,
    side: THREE.DoubleSide,
    vertexColors: true,
  });

  const root = new THREE.Group();
  root.name = `pet:${species}`;
  // 身体/四肢/头：骨骼平铺挂 root，cube 局部 = 绝对中心 - pivot。
  // 只有猫的两节尾巴用父子链（tail2 挂 tail1），因为尾巴必须弯曲：
  // tail1 旋转时 tail2 自动跟随，才能形成连续曲线（平铺+offset 永远对不齐）。
  for (const bone of data.bones) {
    const group = new THREE.Group();
    group.name = bone.name;
    group.userData.pivot = bone.pivot;
    groups.set(bone.name, group);
    bones.set(bone.name, group);
    bone.cubes.forEach((cube, index) => {
      const mesh = new THREE.Mesh(
        cubeGeometry(cube.size, cube.uv, data.textureWidth, data.textureHeight),
        material,
      );
      const center = cubeCenterInBone(cube, bone.pivot);
      mesh.position.set(center[0], center[1], center[2]);
      mesh.name = `${bone.name}:cube:${index}`;
      group.add(mesh);
    });
  }
  for (const bone of data.bones) {
    const group = groups.get(bone.name)!;
    const parentName = species === 'cat' && bone.name === 'tail2' ? 'tail1' : undefined;
    if (parentName) {
      const parent = groups.get(parentName)!;
      const parentPivot = parent.userData.pivot as Vec3;
      group.position.set(
        bone.pivot[0] - parentPivot[0],
        bone.pivot[1] - parentPivot[1],
        bone.pivot[2] - parentPivot[2],
      );
      parent.add(group);
    } else {
      group.position.set(bone.pivot[0], bone.pivot[1], bone.pivot[2]);
      root.add(group);
    }
  }
  return { root, bones };
}
