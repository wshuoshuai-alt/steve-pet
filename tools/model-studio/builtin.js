// 由 tools/model-studio/sync-builtin.ts 从 src/shared/pet-geo.ts + src/renderer/pet/tuned-poses.ts 自动生成。
// 不要手改这个文件：改了 app 的模型或姿态后重新跑一次同步脚本。
// model = Bedrock geo.json 语义（identifier / textureWidth / textureHeight / bones[{name,parent,pivot,cubes[{origin,size,uv,mirror}]}]）
// slots = 用户姿态（每骨骼 {p,r[3],hidden,cubes:[{off,rot,scale,hidden}]}）

export const BUILTIN_WOLF = {
  name: "狼 / 狗",
  textureWidth: 64, textureHeight: 32,
  textureDataUrl: "data:image/png;base64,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",
  poseMode: 'absolute',
  model: {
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
  slots: {
    stand: {
      "head": {
        "p": [
          -1.5,
          10.5,
          -7
        ],
        "r": [
          0,
          0,
          0
        ],
        "hidden": false,
        "cubes": [
          {
            "off": [
              0,
              0,
              0
            ],
            "rot": [
              0,
              0,
              0
            ],
            "scale": [
              1,
              1,
              1
            ],
            "hidden": false
          },
          {
            "off": [
              0,
              0,
              0
            ],
            "rot": [
              0,
              0,
              0
            ],
            "scale": [
              1,
              1,
              1
            ],
            "hidden": false
          },
          {
            "off": [
              0,
              0,
              0
            ],
            "rot": [
              0,
              0,
              0
            ],
            "scale": [
              1,
              1,
              1
            ],
            "hidden": false
          },
          {
            "off": [
              0,
              0,
              0
            ],
            "rot": [
              0,
              0,
              0
            ],
            "scale": [
              1,
              1,
              1
            ],
            "hidden": false
          }
        ]
      },
      "body": {
        "p": [
          -0.5,
          12.5,
          -0.5
        ],
        "r": [
          0,
          0,
          0
        ],
        "hidden": false,
        "cubes": [
          {
            "off": [
              0,
              0,
              0
            ],
            "rot": [
              90,
              0,
              0
            ],
            "scale": [
              1,
              1,
              1
            ],
            "hidden": false
          }
        ]
      },
      "upperBody": {
        "p": [
          -1.5,
          10,
          2
        ],
        "r": [
          0,
          0,
          0
        ],
        "hidden": false,
        "cubes": [
          {
            "off": [
              0,
              0,
              0
            ],
            "rot": [
              0,
              0,
              0
            ],
            "scale": [
              1,
              1,
              1
            ],
            "hidden": false
          }
        ]
      },
      "leg0": {
        "p": [
          -2.5,
          8,
          7
        ],
        "r": [
          0,
          0,
          0
        ],
        "hidden": false,
        "cubes": [
          {
            "off": [
              0,
              0,
              0
            ],
            "rot": [
              0,
              0,
              0
            ],
            "scale": [
              1,
              1,
              1
            ],
            "hidden": false
          }
        ]
      },
      "leg1": {
        "p": [
          0.5,
          8,
          7
        ],
        "r": [
          0,
          0,
          0
        ],
        "hidden": false,
        "cubes": [
          {
            "off": [
              0,
              0,
              0
            ],
            "rot": [
              0,
              0,
              0
            ],
            "scale": [
              1,
              1,
              1
            ],
            "hidden": false
          }
        ]
      },
      "leg2": {
        "p": [
          -2.5,
          8,
          -4
        ],
        "r": [
          0,
          0,
          0
        ],
        "hidden": false,
        "cubes": [
          {
            "off": [
              0,
              0,
              0
            ],
            "rot": [
              0,
              0,
              0
            ],
            "scale": [
              1,
              1,
              1
            ],
            "hidden": false
          }
        ]
      },
      "leg3": {
        "p": [
          0.5,
          8,
          -4
        ],
        "r": [
          0,
          0,
          0
        ],
        "hidden": false,
        "cubes": [
          {
            "off": [
              0,
              0,
              0
            ],
            "rot": [
              0,
              0,
              0
            ],
            "scale": [
              1,
              1,
              1
            ],
            "hidden": false
          }
        ]
      },
      "tail": {
        "p": [
          -1,
          13,
          7
        ],
        "r": [
          -24.5,
          0,
          0
        ],
        "hidden": false,
        "cubes": [
          {
            "off": [
              0,
              0,
              0
            ],
            "rot": [
              -22.5,
              0,
              0
            ],
            "scale": [
              1,
              1,
              1
            ],
            "hidden": false
          }
        ]
      }
    },
    sit: {
      "head": {
        "p": [
          -1.5,
          10.5,
          -7
        ],
        "r": [
          0,
          0,
          0
        ],
        "hidden": false,
        "cubes": [
          {
            "off": [
              0,
              0,
              0
            ],
            "rot": [
              0,
              0,
              0
            ],
            "scale": [
              1,
              1,
              1
            ],
            "hidden": false
          },
          {
            "off": [
              0,
              0,
              0
            ],
            "rot": [
              0,
              0,
              0
            ],
            "scale": [
              1,
              1,
              1
            ],
            "hidden": false
          },
          {
            "off": [
              0,
              0,
              0
            ],
            "rot": [
              0,
              0,
              0
            ],
            "scale": [
              1,
              1,
              1
            ],
            "hidden": false
          },
          {
            "off": [
              0,
              0,
              0
            ],
            "rot": [
              0,
              0,
              0
            ],
            "scale": [
              1,
              1,
              1
            ],
            "hidden": false
          }
        ]
      },
      "body": {
        "p": [
          -0.5,
          10.5,
          -3
        ],
        "r": [
          0,
          0,
          0
        ],
        "hidden": false,
        "cubes": [
          {
            "off": [
              0,
              0,
              0
            ],
            "rot": [
              123.5,
              0,
              0
            ],
            "scale": [
              1,
              1,
              1
            ],
            "hidden": false
          }
        ]
      },
      "upperBody": {
        "p": [
          -1.5,
          4.5,
          2
        ],
        "r": [
          0,
          0,
          0
        ],
        "hidden": false,
        "cubes": [
          {
            "off": [
              0,
              0,
              0
            ],
            "rot": [
              31.5,
              0,
              0
            ],
            "scale": [
              1,
              1,
              1
            ],
            "hidden": false
          }
        ]
      },
      "leg0": {
        "p": [
          -3,
          5,
          0
        ],
        "r": [
          3,
          0,
          0
        ],
        "hidden": false,
        "cubes": [
          {
            "off": [
              0,
              0,
              0
            ],
            "rot": [
              87,
              0,
              0
            ],
            "scale": [
              1,
              1,
              1
            ],
            "hidden": false
          }
        ]
      },
      "leg1": {
        "p": [
          0,
          5,
          0
        ],
        "r": [
          0,
          0,
          0
        ],
        "hidden": false,
        "cubes": [
          {
            "off": [
              0,
              0,
              0
            ],
            "rot": [
              87,
              0,
              0
            ],
            "scale": [
              1,
              1,
              1
            ],
            "hidden": false
          }
        ]
      },
      "leg2": {
        "p": [
          -3,
          8,
          -6
        ],
        "r": [
          0,
          0,
          0
        ],
        "hidden": false,
        "cubes": [
          {
            "off": [
              0,
              0,
              0
            ],
            "rot": [
              0,
              0,
              0
            ],
            "scale": [
              1,
              1,
              1
            ],
            "hidden": false
          }
        ]
      },
      "leg3": {
        "p": [
          0,
          8,
          -6
        ],
        "r": [
          0,
          0,
          0
        ],
        "hidden": false,
        "cubes": [
          {
            "off": [
              0,
              0,
              0
            ],
            "rot": [
              0,
              0,
              0
            ],
            "scale": [
              1,
              1,
              1
            ],
            "hidden": false
          }
        ]
      },
      "tail": {
        "p": [
          -1.5,
          7,
          9.5
        ],
        "r": [
          0,
          0,
          0
        ],
        "hidden": false,
        "cubes": [
          {
            "off": [
              0,
              0,
              0
            ],
            "rot": [
              96,
              0,
              0
            ],
            "scale": [
              1,
              1,
              1
            ],
            "hidden": false
          }
        ]
      }
    },
  },
};

export const BUILTIN_CAT = {
  name: "猫",
  textureWidth: 64, textureHeight: 32,
  textureDataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAECklEQVRo3u1YPWsVQRTdPyBipY1iHQSfiEgC2ggWBisbbURUsLKKCGIrgqC8KmAjWKQRRfED7KKliKQyAbFQ8MWPPGNUok2Kde/1nfXs3TszG7KK0QQOs/uyOzP33HM/ZrOl6VOZxdyN4Xzxwf6cR8Xc3C8U9ydGt2cLi/NRbFi/SaHvP79dvtu72lH0rw/nr68M5al57F5SzzdF5hHw8tzWvHexk38Y352/ubwtl3sZ2QAQAKQI0M3T+2I4DBIimhAAyHutE4A/uZYFPk3sVby7tktRbkCMMF6IkVBRgBhfvC/zi9GYR66ZTJ5L1hbyQZY4o00lZAc6G3/K/uaoQq5lQYEoAJCF2Qt28RAJHgFQAMs6tEFxguxFRhCA99pQQjYytLkGK7daLgiw75FQEgD5EwmxuUIK0FBsMRRU7uJhj2lA7mUj8hyP1gjOC5aYSgIlAlIK6E+M6L6wHhPQSghgUjFcDNMNFZs8eGmdLqAjJT54hA1g4Jkyd7DnDQmcXzBaxYEArNe6AqzEPKnbjc12O7ph71nkDGzUJYGMR67x8g4cMn9rj8LbUysE1DJ9hIDQ81CAJabybMD7eE8wO74z73V3KLz12+4HGhNgDbKS9cjgd2wI8Hr8vBdSKJ21BFpct9YHYFK5vnN2Swn8Lj2CvmBGC26gmhLA8sco82gCRvjIaCtJMbZOABvPBDSdECFQUYaXCCPhU1GAl0DbJMDbUA30TGrCkIRdIxzJ25BCGeVRHPbtydHs6+MjOgq4kcNvuI4ScP70cRexw0gs+9pMHiSAYpmlz1VEQsAjYOHhIYUQICMbz12tYEUEcLzbMhlrXWueDEk40EswPALUqAEJALzOgALQjXqoyJZlPDU1lfP/Qj1BoxCIEGCfxwEMh7HY5rXFLrzMJMi9fSbZCaYaH68Ghw4jLGXI2KsCPJ/XAOFIHgoBa6j8Jh6Xa3geIZEkINRkNOkOYwqolEGTB7w+wE2IlNg4thkhImKoKSCUhUsJ80jfBUIE2OYpRgA3WPwNQpAyJAQoQAj6/vSYAoqQa5CQhbxf3lPNtTXYq8NoamoHHdPEyG/S39smCCdQkb8AnocKvjw6XPuCBdmzCrxcAOM1b8RygJvBA7XcU4Dn2dhZgNdl7+v/B6WMQyDmbSbClkQvDDIv0THQGtu4i327s0bECLDnCouYxL2Sx/XfEmD3r2Ww5nX03AMslwBApMZfiZpg6cX9rK2Pncv6IBJsWgoC8JkMZwN7D4Jii8zMPMv6n9+3tunl1Pn0YWjA+se3F3KASUkR8Ls9lCpjKz8NDgiwNf9vIeCPhIBgsrsvnxwb05GbnP+CgFf3Tiqm754pr9Hk/PMEpI7Dqb9VT8BqN2CNgDUCVoYfbqaXRfotqdUAAAAASUVORK5CYII=",
  poseMode: 'absolute',
  model: {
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
  },
  slots: {
    stand: {
      "body": {
        "p": [
          0,
          7,
          1
        ],
        "r": [
          0,
          0,
          0
        ],
        "hidden": false,
        "cubes": [
          {
            "off": [
              0,
              0,
              0
            ],
            "rot": [
              90,
              0,
              0
            ],
            "scale": [
              1,
              1,
              1
            ],
            "hidden": false
          }
        ]
      },
      "head": {
        "p": [
          0,
          9,
          -9
        ],
        "r": [
          0,
          0,
          0
        ],
        "hidden": false,
        "cubes": [
          {
            "off": [
              0,
              0,
              0
            ],
            "rot": [
              0,
              0,
              0
            ],
            "scale": [
              1,
              1,
              1
            ],
            "hidden": false
          },
          {
            "off": [
              0,
              0,
              0
            ],
            "rot": [
              0,
              0,
              0
            ],
            "scale": [
              1,
              1,
              1
            ],
            "hidden": false
          },
          {
            "off": [
              0,
              0,
              0
            ],
            "rot": [
              0,
              0,
              0
            ],
            "scale": [
              1,
              1,
              1
            ],
            "hidden": false
          },
          {
            "off": [
              0,
              0,
              0
            ],
            "rot": [
              0,
              0,
              0
            ],
            "scale": [
              1,
              1,
              1
            ],
            "hidden": false
          }
        ]
      },
      "tail1": {
        "p": [
          0,
          10.5,
          11
        ],
        "r": [
          0,
          0,
          0
        ],
        "hidden": false,
        "cubes": [
          {
            "off": [
              0,
              0,
              0
            ],
            "rot": [
              -50.5,
              0,
              0
            ],
            "scale": [
              1,
              1,
              1
            ],
            "hidden": false
          }
        ]
      },
      "tail2": {
        "p": [
          0,
          2.5,
          17.5
        ],
        "r": [
          180,
          0,
          0
        ],
        "hidden": false,
        "cubes": [
          {
            "off": [
              0,
              0,
              0
            ],
            "rot": [
              48.5,
              0,
              0
            ],
            "scale": [
              1,
              1,
              1
            ],
            "hidden": false
          }
        ]
      },
      "backLegL": {
        "p": [
          1.1,
          6,
          7
        ],
        "r": [
          0,
          0,
          0
        ],
        "hidden": false,
        "cubes": [
          {
            "off": [
              0,
              0,
              0
            ],
            "rot": [
              0,
              0,
              0
            ],
            "scale": [
              1,
              1,
              1
            ],
            "hidden": false
          }
        ]
      },
      "backLegR": {
        "p": [
          -1.1,
          6,
          7
        ],
        "r": [
          0,
          0,
          0
        ],
        "hidden": false,
        "cubes": [
          {
            "off": [
              0,
              0,
              0
            ],
            "rot": [
              0,
              0,
              0
            ],
            "scale": [
              1,
              1,
              1
            ],
            "hidden": false
          }
        ]
      },
      "frontLegL": {
        "p": [
          1.2,
          10,
          -4
        ],
        "r": [
          0,
          0,
          0
        ],
        "hidden": false,
        "cubes": [
          {
            "off": [
              0,
              0,
              0
            ],
            "rot": [
              0,
              0,
              0
            ],
            "scale": [
              1,
              1,
              1
            ],
            "hidden": false
          }
        ]
      },
      "frontLegR": {
        "p": [
          -1.2,
          10,
          -4
        ],
        "r": [
          0,
          0,
          0
        ],
        "hidden": false,
        "cubes": [
          {
            "off": [
              0,
              0,
              0
            ],
            "rot": [
              0,
              0,
              0
            ],
            "scale": [
              1,
              1,
              1
            ],
            "hidden": false
          }
        ]
      }
    },
    sit: {
      "body": {
        "p": [
          0,
          6,
          0.5
        ],
        "r": [
          40,
          0,
          0
        ],
        "hidden": false,
        "cubes": [
          {
            "off": [
              0,
              0,
              -1
            ],
            "rot": [
              90,
              0,
              0
            ],
            "scale": [
              1,
              0.9,
              1
            ],
            "hidden": false
          }
        ]
      },
      "head": {
        "p": [
          0,
          12,
          -7
        ],
        "r": [
          0,
          0,
          0
        ],
        "hidden": false,
        "cubes": [
          {
            "off": [
              0,
              0,
              0
            ],
            "rot": [
              0,
              0,
              0
            ],
            "scale": [
              1,
              1,
              1
            ],
            "hidden": false
          },
          {
            "off": [
              0,
              0,
              0
            ],
            "rot": [
              0,
              0,
              0
            ],
            "scale": [
              1,
              1,
              1
            ],
            "hidden": false
          },
          {
            "off": [
              0,
              0,
              0
            ],
            "rot": [
              0,
              0,
              0
            ],
            "scale": [
              1,
              1,
              1
            ],
            "hidden": false
          },
          {
            "off": [
              0,
              0,
              0
            ],
            "rot": [
              0,
              0,
              0
            ],
            "scale": [
              1,
              1,
              1
            ],
            "hidden": false
          }
        ]
      },
      "tail1": {
        "p": [
          0,
          -1,
          8
        ],
        "r": [
          -135,
          0,
          0
        ],
        "hidden": false,
        "cubes": [
          {
            "off": [
              0,
              0,
              0
            ],
            "rot": [
              69,
              0,
              0
            ],
            "scale": [
              1,
              1,
              1
            ],
            "hidden": false
          }
        ]
      },
      "tail2": {
        "p": [
          0,
          0.5,
          18
        ],
        "r": [
          152,
          0,
          0
        ],
        "hidden": false,
        "cubes": [
          {
            "off": [
              0,
              0,
              0
            ],
            "rot": [
              62.5,
              0,
              0
            ],
            "scale": [
              1,
              1,
              1
            ],
            "hidden": false
          }
        ]
      },
      "backLegL": {
        "p": [
          1.1,
          1,
          4
        ],
        "r": [
          90,
          0,
          0
        ],
        "hidden": false,
        "cubes": [
          {
            "off": [
              0,
              0,
              0
            ],
            "rot": [
              0,
              0,
              0
            ],
            "scale": [
              1,
              1,
              1
            ],
            "hidden": false
          }
        ]
      },
      "backLegR": {
        "p": [
          -1.1,
          1,
          4
        ],
        "r": [
          90,
          0,
          0
        ],
        "hidden": false,
        "cubes": [
          {
            "off": [
              0,
              0,
              0
            ],
            "rot": [
              0,
              0,
              0
            ],
            "scale": [
              1,
              1,
              1
            ],
            "hidden": false
          }
        ]
      },
      "frontLegL": {
        "p": [
          2,
          10,
          -4
        ],
        "r": [
          0,
          0,
          0
        ],
        "hidden": false,
        "cubes": [
          {
            "off": [
              0,
              0,
              0
            ],
            "rot": [
              0,
              0,
              0
            ],
            "scale": [
              1,
              1,
              1
            ],
            "hidden": false
          }
        ]
      },
      "frontLegR": {
        "p": [
          -2,
          10,
          -4
        ],
        "r": [
          0,
          0,
          0
        ],
        "hidden": false,
        "cubes": [
          {
            "off": [
              0,
              0,
              0
            ],
            "rot": [
              0,
              0,
              0
            ],
            "scale": [
              1,
              1,
              1
            ],
            "hidden": false
          }
        ]
      }
    },
  },
};

export const BUILTIN_LIST = { wolf: BUILTIN_WOLF, cat: BUILTIN_CAT };
