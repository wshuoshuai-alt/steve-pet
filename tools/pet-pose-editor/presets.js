// 用户调好的四套姿态，作为编辑器初始预设（旧格式：每骨骼 {p,r,meshRot,hidden}）。
// 键：species.slot。编辑器启动 / 恢复预设时读取。
export const PRESETS = {
  wolf: {
    stand: {
      head:      { p: [-1.5, 10.5, -7],  r: 0, meshRot: 0,    hidden: false },
      body:      { p: [-0.5, 12.5, -0.5], r: 0, meshRot: 90,   hidden: false },
      upperBody: { p: [-1.5, 10, 2],     r: 0, meshRot: 0,    hidden: false },
      leg0:      { p: [-2.5, 8, 7],      r: 0, meshRot: 0,    hidden: false },
      leg1:      { p: [0.5, 8, 7],       r: 0, meshRot: 0,    hidden: false },
      leg2:      { p: [-2.5, 8, -4],     r: 0, meshRot: 0,    hidden: false },
      leg3:      { p: [0.5, 8, -4],      r: 0, meshRot: 0,    hidden: false },
      tail:      { p: [-1, 13, 7],       r: -24.5, meshRot: -22.5, hidden: false },
    },
    sit: {
      head:      { p: [-1.5, 10.5, -7],  r: 0, meshRot: 0,    hidden: false },
      body:      { p: [-0.5, 10.5, -3],  r: 0, meshRot: 123.5, hidden: false },
      upperBody: { p: [-1.5, 4.5, 2],    r: 0, meshRot: 31.5, hidden: false },
      leg0:      { p: [-3, 5, 0],        r: 3, meshRot: 87,   hidden: false },
      leg1:      { p: [0, 5, 0],         r: 0, meshRot: 87,   hidden: false },
      leg2:      { p: [-3, 8, -6],       r: 0, meshRot: 0,    hidden: false },
      leg3:      { p: [0, 8, -6],        r: 0, meshRot: 0,    hidden: false },
      tail:      { p: [-1.5, 7, 9.5],    r: 0, meshRot: 96,   hidden: false },
    },
  },
  cat: {
    stand: {
      body:       { p: [0, 7, 1],        r: 0, meshRot: 90,   hidden: false },
      head:       { p: [0, 9, -9],       r: 0, meshRot: 0,    hidden: false },
      tail1:      { p: [0, 10.5, 11],    r: 0, meshRot: -50.5, hidden: false },
      tail2:      { p: [0, 11, 16.5],    r: 0, meshRot: 48.5, hidden: false },
      backLegL:   { p: [1.1, 6, 7],      r: 0, meshRot: 0,    hidden: false },
      backLegR:   { p: [-1.1, 6, 7],     r: 0, meshRot: 0,    hidden: false },
      frontLegL:  { p: [1.2, 10, -4],    r: 0, meshRot: 0,    hidden: false },
      frontLegR:  { p: [-1.2, 10, -4],   r: 0, meshRot: 0,    hidden: false },
    },
    sit: {
      // v2 格式（逐字来自用户 20:23 导出的 猫_坐姿.txt），含 body 的 off/scale 与尾节 rot。
      body: {
        p: [0, 6, 0.5], r: [40, 0, 0], hidden: false,
        cubes: [{ off: [0, 0, -1], rot: [90, 0, 0], scale: [1, 0.9, 1], hidden: false }],
      },
      head: {
        p: [0, 12, -7], r: [0, 0, 0], hidden: false,
        cubes: [
          { off: [0,0,0], rot: [0,0,0], scale: [1,1,1], hidden: false },
          { off: [0,0,0], rot: [0,0,0], scale: [1,1,1], hidden: false },
          { off: [0,0,0], rot: [0,0,0], scale: [1,1,1], hidden: false },
          { off: [0,0,0], rot: [0,0,0], scale: [1,1,1], hidden: false },
        ],
      },
      tail1: { p: [0, -1, 8], r: [-135, 0, 0], hidden: false, cubes: [{ off:[0,0,0], rot:[69,0,0], scale:[1,1,1], hidden:false }] },
      tail2: { p: [0, 7, 13], r: [-35, 0, 0], hidden: false, cubes: [{ off:[0,0,0], rot:[62.5,0,0], scale:[1,1,1], hidden:false }] },
      backLegL:  { p: [1.1, 1, 4],  r: [90, 0, 0], hidden: false, cubes: [{ off:[0,0,0], rot:[0,0,0], scale:[1,1,1], hidden:false }] },
      backLegR:  { p: [-1.1, 1, 4], r: [90, 0, 0], hidden: false, cubes: [{ off:[0,0,0], rot:[0,0,0], scale:[1,1,1], hidden:false }] },
      frontLegL: { p: [2, 10, -4],  r: [0, 0, 0],  hidden: false, cubes: [{ off:[0,0,0], rot:[0,0,0], scale:[1,1,1], hidden:false }] },
      frontLegR: { p: [-2, 10, -4], r: [0, 0, 0],  hidden: false, cubes: [{ off:[0,0,0], rot:[0,0,0], scale:[1,1,1], hidden:false }] },
    },
  },
};
