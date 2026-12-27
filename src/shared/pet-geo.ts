// 狼/猫来自官方 bedrock geo.json；牛/羊/鸡/猪按 1.20.1 Java 模型（CowModel/PigModel/SheepModel/ChickenModel）
// 的 PartPose 与 CubeListBuilder 精确换算（yUp = 24 - Java y，脚底 y=0，-Z 为正面），羊毛外层取自 SheepFurModel。
export interface GeoCube {
  origin: [number, number, number];
  size: [number, number, number];
  uv: [number, number];
  /** 原版 CubeDeformation 只膨胀几何尺寸，贴图仍按膨胀前的盒子展开；缺省等于 size。 */
  uvSize?: [number, number, number];
}
export interface GeoBone { name: string; parent?: string; pivot: [number, number, number]; rotation?: [number, number, number]; cubes: GeoCube[]; }
export interface GeoOverlay { textureKey: string; bones: GeoBone[]; }
export interface GeoModelData { identifier: string; textureWidth: number; textureHeight: number; bones: GeoBone[]; overlay?: GeoOverlay; }
export type PetGeometrySpecies = 'wolf' | 'cat' | 'cow' | 'sheep' | 'chicken' | 'pig';
const BASE_PET_GEOMETRY: Record<'wolf' | 'cat', GeoModelData> = {
  "wolf": {
    "identifier": "geometry.wolf",
    "textureWidth": 64,
    "textureHeight": 32,
    "bones": [
      {
        "name": "head",
        "pivot": [
          -1,
          10.5,
          -7
        ],
        "cubes": [
          {
            "origin": [
              -3,
              7.5,
              -9
            ],
            "size": [
              6,
              6,
              4
            ],
            "uv": [
              0,
              0
            ]
          },
          {
            "origin": [
              -3,
              13.5,
              -7
            ],
            "size": [
              2,
              2,
              1
            ],
            "uv": [
              16,
              14
            ]
          },
          {
            "origin": [
              1,
              13.5,
              -7
            ],
            "size": [
              2,
              2,
              1
            ],
            "uv": [
              16,
              14
            ]
          },
          {
            "origin": [
              -1.5,
              7.51563,
              -12
            ],
            "size": [
              3,
              3,
              4
            ],
            "uv": [
              0,
              10
            ]
          }
        ]
      },
      {
        "name": "body",
        "pivot": [
          0,
          10,
          2
        ],
        "cubes": [
          {
            "origin": [
              -3,
              3,
              -1
            ],
            "size": [
              6,
              9,
              6
            ],
            "uv": [
              18,
              14
            ]
          }
        ]
      },
      {
        "name": "upperBody",
        "pivot": [
          -1,
          10,
          2
        ],
        "cubes": [
          {
            "origin": [
              -4,
              7,
              -1
            ],
            "size": [
              8,
              6,
              7
            ],
            "uv": [
              21,
              0
            ]
          }
        ]
      },
      {
        "name": "leg0",
        "pivot": [
          -2.5,
          8,
          7
        ],
        "cubes": [
          {
            "origin": [
              -2.5,
              0,
              6
            ],
            "size": [
              2,
              8,
              2
            ],
            "uv": [
              0,
              18
            ]
          }
        ]
      },
      {
        "name": "leg1",
        "pivot": [
          0.5,
          8,
          7
        ],
        "cubes": [
          {
            "origin": [
              0.5,
              0,
              6
            ],
            "size": [
              2,
              8,
              2
            ],
            "uv": [
              0,
              18
            ]
          }
        ]
      },
      {
        "name": "leg2",
        "pivot": [
          -2.5,
          8,
          -4
        ],
        "cubes": [
          {
            "origin": [
              -2.5,
              0,
              -5
            ],
            "size": [
              2,
              8,
              2
            ],
            "uv": [
              0,
              18
            ]
          }
        ]
      },
      {
        "name": "leg3",
        "pivot": [
          0.5,
          8,
          -4
        ],
        "cubes": [
          {
            "origin": [
              0.5,
              0,
              -5
            ],
            "size": [
              2,
              8,
              2
            ],
            "uv": [
              0,
              18
            ]
          }
        ]
      },
      {
        "name": "tail",
        "pivot": [
          -1,
          12,
          8
        ],
        "cubes": [
          {
            "origin": [
              -1,
              4,
              7
            ],
            "size": [
              2,
              8,
              2
            ],
            "uv": [
              9,
              18
            ]
          }
        ]
      }
    ]
  },
  "cat": {
    "identifier": "geometry.cat",
    "textureWidth": 64,
    "textureHeight": 32,
    "bones": [
      {
        "name": "body",
        "pivot": [
          0,
          7,
          1
        ],
        "cubes": [
          {
            "origin": [
              -2,
              -1,
              -2
            ],
            "size": [
              4,
              16,
              6
            ],
            "uv": [
              20,
              0
            ]
          }
        ]
      },
      {
        "name": "head",
        "parent": "body",
        "pivot": [
          0,
          9,
          -9
        ],
        "cubes": [
          {
            "origin": [
              -2.5,
              7,
              -12
            ],
            "size": [
              5,
              4,
              5
            ],
            "uv": [
              0,
              0
            ]
          },
          {
            "origin": [
              -1.5,
              7.01562,
              -13
            ],
            "size": [
              3,
              2,
              2
            ],
            "uv": [
              0,
              24
            ]
          },
          {
            "origin": [
              -2,
              11,
              -9
            ],
            "size": [
              1,
              1,
              2
            ],
            "uv": [
              0,
              10
            ]
          },
          {
            "origin": [
              1,
              11,
              -9
            ],
            "size": [
              1,
              1,
              2
            ],
            "uv": [
              6,
              10
            ]
          }
        ]
      },
      {
        "name": "tail1",
        "parent": "body",
        "pivot": [
          0,
          9,
          8
        ],
        "cubes": [
          {
            "origin": [
              -0.5,
              1,
              8
            ],
            "size": [
              1,
              8,
              1
            ],
            "uv": [
              0,
              15
            ]
          }
        ]
      },
      {
        "name": "tail2",
        "parent": "tail1",
        "pivot": [
          0,
          9,
          16
        ],
        "cubes": [
          {
            "origin": [
              -0.5,
              1,
              16
            ],
            "size": [
              1,
              8,
              1
            ],
            "uv": [
              4,
              15
            ]
          }
        ]
      },
      {
        "name": "backLegL",
        "parent": "body",
        "pivot": [
          1.1,
          6,
          7
        ],
        "cubes": [
          {
            "origin": [
              0.1,
              0,
              6
            ],
            "size": [
              2,
              6,
              2
            ],
            "uv": [
              8,
              13
            ]
          }
        ]
      },
      {
        "name": "backLegR",
        "parent": "body",
        "pivot": [
          -1.1,
          6,
          7
        ],
        "cubes": [
          {
            "origin": [
              -2.1,
              0,
              6
            ],
            "size": [
              2,
              6,
              2
            ],
            "uv": [
              8,
              13
            ]
          }
        ]
      },
      {
        "name": "frontLegL",
        "parent": "body",
        "pivot": [
          1.2,
          10,
          -4
        ],
        "cubes": [
          {
            "origin": [
              0.2,
              0.2,
              -5
            ],
            "size": [
              2,
              10,
              2
            ],
            "uv": [
              40,
              0
            ]
          }
        ]
      },
      {
        "name": "frontLegR",
        "parent": "body",
        "pivot": [
          -1.2,
          10,
          -4
        ],
        "cubes": [
          {
            "origin": [
              -2.2,
              0.2,
              -5
            ],
            "size": [
              2,
              10,
              2
            ],
            "uv": [
              40,
              0
            ]
          }
        ]
      }
    ]
  }
};

const LEG_NAMES = ['right_hind_leg', 'left_hind_leg', 'right_front_leg', 'left_front_leg'] as const;

const COW: GeoModelData = {
  identifier: 'geometry.cow',
  textureWidth: 64,
  textureHeight: 32,
  bones: [
    {
      name: 'head', pivot: [0, 20, -8],
      cubes: [
        { origin: [-4, 16, -14], size: [8, 8, 6], uv: [0, 0] },
        { origin: [-5, 22, -12], size: [1, 3, 1], uv: [22, 0] },
        { origin: [4, 22, -12], size: [1, 3, 1], uv: [22, 0] },
      ],
    },
    {
      // Java CowModel：body 在 PartPose 中绕 X 轴 +90°，贴图 UV 必须先按未旋转的
      // 12×18×10 盒子展开，再整体旋转；直接把旋转后的 AABB 当普通盒子会错位。
      name: 'body', pivot: [0, 19, 2], rotation: [-90, 0, 0],
      cubes: [
        { origin: [-6, 11, -5], size: [12, 18, 10], uv: [18, 4] },
        { origin: [-2, 11, -6], size: [4, 6, 1], uv: [52, 0] },
      ],
    },
    { name: LEG_NAMES[0], pivot: [-4, 12, 7], cubes: [{ origin: [-6, 0, 5], size: [4, 12, 4], uv: [0, 16] }] },
    { name: LEG_NAMES[1], pivot: [4, 12, 7], cubes: [{ origin: [2, 0, 5], size: [4, 12, 4], uv: [0, 16] }] },
    { name: LEG_NAMES[2], pivot: [-4, 12, -6], cubes: [{ origin: [-6, 0, -8], size: [4, 12, 4], uv: [0, 16] }] },
    { name: LEG_NAMES[3], pivot: [4, 12, -6], cubes: [{ origin: [2, 0, -8], size: [4, 12, 4], uv: [0, 16] }] },
  ],
};

const SHEEP: GeoModelData = {
  identifier: 'geometry.sheep',
  textureWidth: 64,
  textureHeight: 32,
  bones: [
    { name: 'head', pivot: [0, 18, -8], cubes: [{ origin: [-3, 16, -14], size: [6, 6, 8], uv: [0, 0] }] },
    {
      // Java ModelSheep：body 盒子 8×16×6 绕 X 轴 +90°。
      name: 'body', pivot: [0, 19, 2], rotation: [-90, 0, 0],
      cubes: [{ origin: [-4, 13, -5], size: [8, 16, 6], uv: [28, 8] }],
    },
    { name: LEG_NAMES[0], pivot: [-3, 12, 7], cubes: [{ origin: [-5, 0, 5], size: [4, 12, 4], uv: [0, 16] }] },
    { name: LEG_NAMES[1], pivot: [3, 12, 7], cubes: [{ origin: [1, 0, 5], size: [4, 12, 4], uv: [0, 16] }] },
    { name: LEG_NAMES[2], pivot: [-3, 12, -5], cubes: [{ origin: [-5, 0, -7], size: [4, 12, 4], uv: [0, 16] }] },
    { name: LEG_NAMES[3], pivot: [3, 12, -5], cubes: [{ origin: [1, 0, -7], size: [4, 12, 4], uv: [0, 16] }] },
  ],
  overlay: {
    textureKey: 'entity/sheep/sheep_fur.png',
    bones: [
      { name: 'head', pivot: [0, 18, -8], cubes: [{ origin: [-3.6, 15.4, -12.6], size: [7.2, 7.2, 7.2], uv: [0, 0], uvSize: [6, 6, 6] }] },
      {
        // SheepFurModel：8×16×6 盒子膨胀 1.75，再绕 X 轴 +90°；UV 仍按 8×16×6 展开。
        name: 'body', pivot: [0, 19, 2], rotation: [-90, 0, 0],
        cubes: [{ origin: [-5.75, 11.25, -6.75], size: [11.5, 19.5, 9.5], uv: [28, 8], uvSize: [8, 16, 6] }],
      },
      { name: LEG_NAMES[0], pivot: [-3, 12, 7], cubes: [{ origin: [-5.5, 5.5, 4.5], size: [5, 7, 5], uv: [0, 16], uvSize: [4, 6, 4] }] },
      { name: LEG_NAMES[1], pivot: [3, 12, 7], cubes: [{ origin: [0.5, 5.5, 4.5], size: [5, 7, 5], uv: [0, 16], uvSize: [4, 6, 4] }] },
      { name: LEG_NAMES[2], pivot: [-3, 12, -5], cubes: [{ origin: [-5.5, 5.5, -7.5], size: [5, 7, 5], uv: [0, 16], uvSize: [4, 6, 4] }] },
      { name: LEG_NAMES[3], pivot: [3, 12, -5], cubes: [{ origin: [0.5, 5.5, -7.5], size: [5, 7, 5], uv: [0, 16], uvSize: [4, 6, 4] }] },
    ],
  },
};

const PIG: GeoModelData = {
  identifier: 'geometry.pig',
  textureWidth: 64,
  textureHeight: 32,
  bones: [
    {
      name: 'head', pivot: [0, 12, -6],
      cubes: [
        { origin: [-4, 8, -14], size: [8, 8, 8], uv: [0, 0] },
        { origin: [-2, 9, -15], size: [4, 3, 1], uv: [16, 16] },
      ],
    },
    {
      // QuadrupedModel 通用躯干：10×16×8，PartPose 绕 X 轴 +90°。
      name: 'body', pivot: [0, 13, 2], rotation: [-90, 0, 0],
      cubes: [{ origin: [-5, 7, -5], size: [10, 16, 8], uv: [28, 8] }],
    },
    { name: LEG_NAMES[0], pivot: [-3, 6, 7], cubes: [{ origin: [-5, 0, 5], size: [4, 6, 4], uv: [0, 16] }] },
    { name: LEG_NAMES[1], pivot: [3, 6, 7], cubes: [{ origin: [1, 0, 5], size: [4, 6, 4], uv: [0, 16] }] },
    { name: LEG_NAMES[2], pivot: [-3, 6, -5], cubes: [{ origin: [-5, 0, -7], size: [4, 6, 4], uv: [0, 16] }] },
    { name: LEG_NAMES[3], pivot: [3, 6, -5], cubes: [{ origin: [1, 0, -7], size: [4, 6, 4], uv: [0, 16] }] },
  ],
};

const CHICKEN: GeoModelData = {
  identifier: 'geometry.chicken',
  textureWidth: 64,
  textureHeight: 32,
  bones: [
    { name: 'head', pivot: [0, 9, -4], cubes: [{ origin: [-2, 9, -6], size: [4, 6, 3], uv: [0, 0] }] },
    { name: 'beak', pivot: [0, 9, -4], cubes: [{ origin: [-2, 11, -8], size: [4, 2, 2], uv: [14, 0] }] },
    { name: 'red_thing', pivot: [0, 9, -4], cubes: [{ origin: [-1, 9, -7], size: [2, 2, 2], uv: [14, 4] }] },
    {
      // ChickenModel：body 盒子 6×8×6 绕 X 轴 +90°。
      name: 'body', pivot: [0, 8, 0], rotation: [-90, 0, 0],
      cubes: [{ origin: [-3, 4, -3], size: [6, 8, 6], uv: [0, 9] }],
    },
    { name: 'right_leg', pivot: [-2, 5, 1], cubes: [{ origin: [-3, 0, -2], size: [3, 5, 3], uv: [26, 0] }] },
    { name: 'left_leg', pivot: [1, 5, 1], cubes: [{ origin: [0, 0, -2], size: [3, 5, 3], uv: [26, 0] }] },
    { name: 'right_wing', pivot: [-4, 11, 0], cubes: [{ origin: [-4, 7, -3], size: [1, 4, 6], uv: [24, 13] }] },
    { name: 'left_wing', pivot: [4, 11, 0], cubes: [{ origin: [3, 7, -3], size: [1, 4, 6], uv: [24, 13] }] },
  ],
};

export const PET_GEOMETRY: Record<PetGeometrySpecies, GeoModelData> = {
  ...BASE_PET_GEOMETRY,
  cow: COW,
  sheep: SHEEP,
  chicken: CHICKEN,
  pig: PIG,
};
export const LIVESTOCK_LEG_NAMES = LEG_NAMES;
