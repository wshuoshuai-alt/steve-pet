// 由 docs/mc-model-refs 的官方 bedrock geo.json 生成，勿手改。
export interface GeoCube { origin: [number, number, number]; size: [number, number, number]; uv: [number, number]; }
export interface GeoBone { name: string; parent?: string; pivot: [number, number, number]; cubes: GeoCube[]; }
export interface GeoModelData { identifier: string; textureWidth: number; textureHeight: number; bones: GeoBone[]; }
export const PET_GEOMETRY: Record<"wolf" | "cat", GeoModelData> = {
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
