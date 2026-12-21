import type { Place, Project } from './types.ts'
import { rng, type AtlasData } from './studioModel.ts'

/** Equirectangular projection. Keep the 0.7 drawing coordinates when opening old books. */
export const W = 800,
  H = 470,
  MAX_Z = 16
export type Point = [number, number]
export type Feature = AtlasData['paths'][number]
export type View = { x: number; y: number; z: number; flat: boolean }
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
export const wrap = (x: number) => ((x % W) + W) % W
export const around = (x: number, reference: number) => reference + wrap(x - reference + W / 2) - W / 2
export const smooth = (n: number) => {
  const t = clamp(n, 0, 1)
  return t * t * (3 - 2 * t)
}
export const landTypes = ['大陆', '海域', '森林', '山地', '湖泊']
export const pathTypes = ['道路', '河流', '边界']
export const pointTypes = ['城市', '村镇', '地标', '街区', '地名', '海名']
export const mapTypes = [
  '大陆',
  '海域',
  '山地',
  '森林',
  '湖泊',
  '河流',
  '边界',
  '领地',
  '道路',
  '城市',
  '村镇',
  '地标',
  '街区',
  '建筑',
  '地名',
]
export const isSite = (t: string) => ['城市', '村镇', '地标'].includes(t)
export const minimum = (t: string) => (pointTypes.includes(t) ? 1 : pathTypes.includes(t) ? 2 : 3)
export const isArea = (t: string) => !pointTypes.includes(t) && !pathTypes.includes(t)
export const scaleNames = ['星球', '大陆', '地区', '城市', '街区', '建筑']
export const scales = [0, 2, 5, 10, 13, 15]
export function depth(z: number) {
  return z < 1.4 ? 0 : z < 3.7 ? 1 : z < 7 ? 2 : z < 11 ? 3 : z < 14 ? 4 : 5
}
export function projected(view: View, w: number, h: number) {
  const z = clamp(view.z, 0, MAX_Z)
  const pitch = view.flat ? 0 : smooth((z - 3) / 9)
  const dx = Math.min(w / W, (2 * h) / W) * 2 ** z
  const dy = ((dx * W) / (2 * H)) * (1 - 0.37 * pitch)
  const cx = wrap(view.x),
    cy = clamp(view.y, Math.min(H / 2, h / 2 / dy), Math.max(H / 2, H - h / 2 / dy))
  const xy = (x: number, y: number): Point => [w / 2 + (around(x, cx) - cx) * dx, h / 2 + (y - cy) * dy]
  const invert = (x: number, y: number): Point => [
    wrap(cx + (x - w / 2) / dx),
    clamp(cy + (y - h / 2) / dy, 0, H),
  ]
  return { w, h, z, pitch, dx, dy, cx, cy, xy, invert }
}
export type Projection = ReturnType<typeof projected>
export function zoomAt(v: View, w: number, h: number, x: number, y: number, zoom: number, flat = v.flat) {
  const before = projected(v, w, h)
  const next = { ...v, flat, z: clamp(zoom, 0, MAX_Z) }
  const after = projected(next, w, h)
  next.x = wrap(before.cx + (x - w / 2) * (1 / before.dx - 1 / after.dx))
  next.y = before.cy + (y - h / 2) * (1 / before.dy - 1 / after.dy)
  if (!next.z) {
    next.x = W / 2
    next.y = H / 2
  }
  return { ...next, y: projected(next, w, h).cy }
}
export function anchor(points: number[][]): Point {
  if (!points.length) return [400, 235]
  return [
    points.reduce((sum, p) => sum + p[0], 0) / points.length,
    points.reduce((sum, p) => sum + p[1], 0) / points.length,
  ]
}
export const placeAt = (p: Place): Point => [p.x * 8, p.y * 4.7]
export function distanceTo(p: number[], a: number[], b: number[]) {
  const x = b[0] - a[0],
    y = b[1] - a[1]
  const t = clamp(((p[0] - a[0]) * x + (p[1] - a[1]) * y) / (x * x + y * y || 1), 0, 1)
  return Math.hypot(p[0] - a[0] - t * x, p[1] - a[1] - t * y)
}
export function simplify(pts: number[][], tol: number) {
  if (pts.length < 3) return pts
  const keep = new Set([0, pts.length - 1]),
    stack = [[0, pts.length - 1]]
  while (stack.length) {
    const [a, b] = stack.pop()!
    let max = tol,
      k = -1
    for (let i = a + 1; i < b; i++) {
      const d = distanceTo(pts[i], pts[a], pts[b])
      if (d > max) {
        max = d
        k = i
      }
    }
    if (k > 0) {
      keep.add(k)
      stack.push([a, k], [k, b])
    }
  }
  return pts.filter((_, i) => keep.has(i))
}
export function landmass(id: string, label: string, points: number[][], biome = '自然'): Feature {
  return { id, label, type: '大陆', points, biome, rough: true, chapter: '' }
}
const contours: [string, string][] = [
  [
    '苍翎洲',
    '36,99 68,80 90,85 99,60 154,51 198,72 227,62 249,88 212,96 196,117 236,114 257,128 226,154 186,150 179,177 150,195 146,216 125,207 112,184 90,178 82,146 51,140 34,122 61,125',
  ],
  [
    '曦原',
    '271,96 305,68 330,72 356,62 339,45 403,55 435,76 464,63 501,74 521,93 582,82 625,96 654,84 695,102 684,122 712,146 690,165 643,151 638,174 617,194 590,188 576,213 561,203 557,169 528,180 498,163 487,176 471,217 453,214 435,180 412,177 403,152 377,143 383,164 360,158 342,131 307,147 315,119 284,125 301,108',
  ],
  [
    '镜海南陆',
    '342,187 375,167 399,183 418,182 437,207 445,248 475,236 464,269 438,287 430,339 406,373 389,349 379,306 359,278 327,279 297,247 302,210',
  ],
  [
    '雾岭洲',
    '151,231 169,217 200,234 222,230 244,254 270,259 269,281 254,299 238,316 215,323 210,354 180,402 165,383 163,331 144,310 113,283 133,254',
  ],
  [
    '远汐洲',
    '561,310 587,296 632,298 656,274 668,310 705,329 720,360 691,378 651,377 639,351 601,366 568,349 574,329',
  ],
  ['霜冠岛', '227,26 270,14 318,28 301,56 264,67 245,49'],
  ['', '723,167 741,141 748,151 744,177 717,196 710,184'],
  ['', '491,305 512,277 514,304 502,334 488,330'],
  ['', '541,241 568,249 583,273 551,263'],
  ['', '739,383 758,357 765,364 758,397 735,410 724,400'],
  ['', '613,215 626,204 634,225 622,248 609,242'],
  ['', '54,303 73,292 84,310 66,324'],
  [
    '',
    '63,429 129,416 219,430 277,418 340,437 445,411 542,431 566,422 656,442 761,427 810,446 810,485 -10,485 -10,445',
  ],
]
const coords = (s: string) => s.split(' ').map((pair) => pair.split(',').map(Number))
export function samplePlanet(): Feature[] {
  const paths = contours.map(([name, s], i) =>
    landmass('earth-' + i, name, coords(s), i === 12 ? '冰原' : '自然'),
  )
  const random = rng(9994)
  for (const [x, y] of [
    [245, 151],
    [530, 245],
    [628, 255],
    [256, 307],
    [715, 200],
    [86, 212],
    [88, 49],
    [274, 312],
    [210, 189],
    [716, 306],
    [355, 365],
    [288, 149],
  ]) {
    for (let i = 0; i < 6; i++) {
      const a = x + random() * 32 - 12,
        b = y + random() * 26 - 13,
        r = 1 + random() * 4
      paths.push(
        landmass(
          'isle-' + paths.length,
          '',
          Array.from({ length: 8 }, (_, j) => [
            a + Math.cos(j * 0.785) * r * (0.6 + random()),
            b + Math.sin(j * 0.785) * r * (0.6 + random()),
          ]),
        ),
      )
    }
  }
  function add(type: string, label: string, detail: number, xy: string) {
    paths.push({ type, label, id: 'example-' + paths.length, detail, chapter: '', points: coords(xy) })
  }
  for (const [name, x, y] of [
    ['静海', 277, 170],
    ['归潮洋', 534, 368],
    ['长风洋', 72, 245],
    ['暮澜海', 340, 345],
    ['风息海', 624, 61],
  ] as const)
    add('海名', name, 0, x + ',' + y)
  for (const [name, x, y] of [
    ['雾港群岛', 256, 307],
    ['白榆平原', 179, 282],
    ['岚脊', 215, 262],
    ['鸢尾海峡', 280, 278],
    ['极夜原', 254, 47],
    ['西庭高地', 125, 140],
    ['碎玉湾', 470, 163],
    ['澄光湖', 531, 127],
    ['南境山脉', 406, 311],
    ['月牙湾', 611, 316],
  ] as const)
    add('地名', name, 1.5, x + ',' + y)
  add('湖泊', '澄光湖', 3, '517,117 532,115 545,119 534,127 540,141 529,136 531,125 515,128')
  add('河流', '泊川', 3, '168,249 181,255 185,270 200,273 211,283 222,282 230,293 245,297 249,304')
  add('河流', '宁河', 3, '513,99 521,112 531,119 537,133 553,142 558,148 565,167 572,185 580,204')
  add('河流', '锡溪', 4, '195,114 179,122 159,121 147,141 136,158 135,179 144,199 147,211')
  for (const [name, x, y, z] of [
    ['白杉市', 240, 280, 3],
    ['钟屿', 257, 289, 3],
    ['鸣山', 246.8, 288, 5],
    ['西堤', 247.72, 291.62, 7],
    ['旧港区', 247.96, 291.46, 9],
    ['灯塔路', 248.046, 291.379, 10],
    ['北岸', 248.013, 291.344, 9],
    ['海关旧址', 247.992, 291.394, 11],
    ['修船所', 248.013, 291.408, 11],
    ['旧书店', 247.9988, 291.402, 13],
  ] as const)
    add('地名', name, z, x + ',' + y)
  for (const [name, x, y] of [
    ['红叶港', 185, 114],
    ['古松湾', 87, 143],
    ['远北关', 151, 86],
    ['鹤羽', 297, 107],
    ['千湖城', 388, 84],
    ['绛河', 494, 119],
    ['云顶', 610, 147],
    ['白石镇', 644, 123],
    ['沙棘堡', 378, 218],
    ['长草渡', 402, 295],
    ['白帆港', 615, 339],
    ['南礁市', 673, 344],
    ['临风', 167, 254],
    ['渡鸥', 198, 334],
  ] as const)
    add('地名', name, 1.1, x + ',' + y)
  add('街区', '雾港', 4, '248,291.4')
  add(
    '海域',
    '',
    2,
    '263,292 254,294 249,292 248.45,292 248.21,291.59 248.125,291.495 248.073,291.463 248.04,291.456 248.02,291.432 248.006,291.417 248.005,291.413 247.996,291.408 247.986,291.423 247.968,291.467 247.9,291.49 247.83,291.563 247.77,291.69 247.4,292.4 247,294 244,296 245,299 255,302 265,301',
  )
  add(
    '道路',
    '沿岸公路',
    7,
    '247.4,292.1 247.75,291.55 247.89,291.45 247.983,291.405 248,291.399 248.034,291.36 248.24,291.32 249.06,291.11',
  )
  add(
    '领地',
    '北岬区',
    6,
    '247.65,291.27 247.91,291.17 248.13,291.31 248.07,291.46 247.99,291.41 247.8,291.58 247.65,291.51',
  )
  add(
    '森林',
    '云杉林',
    8,
    '247.895,291.342 247.913,291.331 247.95,291.334 247.968,291.378 247.935,291.398 247.91,291.386',
  )
  add(
    '河流',
    '北溪',
    8,
    '248.20,291.12 248.15,291.19 248.117,291.265 248.102,291.302 248.09,291.355 248.066,291.39 248.058,291.453',
  )
  add(
    '道路',
    '新堤路',
    9,
    '247.96,291.469 247.979,291.409 248.002,291.396 248.011,291.391 248.038,291.378 248.075,291.351 248.09,291.355 248.176,291.303',
  )
  add('道路', '白塔路', 10, '247.961,291.37 247.974,291.377 247.996,291.398 248.014,291.409 248.054,291.442')
  add('建筑', '雾港海关', 13, '247.998,291.398 247.9994,291.398 247.9994,291.3986 247.998,291.3986')
  paths[paths.length - 1].heightM = 46
  add('建筑', '', 12, '247.9997,291.4074 248.0002,291.4074 248.0002,291.4112 247.9997,291.4112')
  paths[paths.length - 1].heightM = 3
  add('建筑', '东码头', 12, '248.001,291.4081 248.0015,291.4081 248.0015,291.413 248.001,291.413')
  paths[paths.length - 1].heightM = 3
  return paths
}
export function randomPlanet(seed: number) {
  const rand = rng(seed),
    features: Feature[] = []
  for (let i = 0; i < 7; i++) {
    const n = i < 4 ? 4 : 3
    const x = (((i % 4) + 0.43 + rand() * 0.14) * W) / n,
      y = (i < 4 ? 121 : 327) + (rand() - 0.5) * 38
    const r = 62 + rand() * 42
    const pts = Array.from({ length: 33 }, (_, j) => {
      const angle = (j / 33) * Math.PI * 2,
        d = r * (0.42 + rand() * 0.74)
      return [clamp(x + Math.cos(angle) * d, 5, 795), clamp(y + Math.sin(angle) * d, 10, 460)]
    })
    features.push(landmass('land-' + seed + '-' + i, '', pts))
  }
  return features
}
export function withPlanet(p: Project, atlas: AtlasData) {
  const initial = atlas.planet
    ? []
    : atlas.base
      ? []
      : atlas.seed
        ? randomPlanet(atlas.seed)
        : p.id === 'mist-demo'
          ? samplePlanet()
          : []
  return {
    ...atlas,
    planet: atlas.planet ?? { name: p.id === 'mist-demo' ? '潮汐星' : p.name, circumference: 40075 },
    paths: initial.length ? [...initial, ...atlas.paths] : atlas.paths,
  }
}
export function viewFor(item: Feature | Place) {
  if ('mapKind' in item || 'x' in item) return item.mapKind === '城市' ? 10 : item.mapKind === '村镇' ? 11 : 14
  const a = anchor(item.points)
  const width = Math.max(
    ...item.points.map(([x, y]) => Math.max(Math.abs(a[0] - x), Math.abs(a[1] - y) * 2)),
    0.001,
  )
  return clamp(Math.max(item.detail ?? 0, Math.log2(210 / width)), 0, item.type === '街区' ? 12 : 15)
}
