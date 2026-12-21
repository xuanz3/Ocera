// Each tile is generated from the vector coast and a continuous, periodic elevation field.
// Relief is calculated in world space. The main thread only composites visible tiles.
import { rng } from './studioModel'
import { H, W, clamp, smooth, type Feature } from './geography'

const N = 256,
  B = 17,
  L = N + 2 * B
const random = rng(87365)
const field = Float32Array.from({ length: 65536 }, () => random() * 2 - 1)
function noise(x: number, y: number) {
  const i = Math.floor(x),
    j = Math.floor(y)
  const a = (j & 255) << 8,
    b = ((j + 1) & 255) << 8,
    u = i & 255,
    v = (i + 1) & 255
  const sx = smooth(x - i),
    sy = smooth(y - j)
  return (
    (field[a + u] * (1 - sx) + field[a + v] * sx) * (1 - sy) +
    (field[b + u] * (1 - sx) + field[b + v] * sx) * sy
  )
}
function outline(item: Feature) {
  const src = item.points
  if (!item.rough) return src
  const random = rng([...item.id].reduce((v, c) => Math.imul(v, 31) + c.charCodeAt(0), 193))
  const pts: number[][] = []
  function edge(a: number[], b: number[], depth: number) {
    const dx = b[0] - a[0],
      dy = b[1] - a[1]
    if (depth >= 9 || Math.hypot(dx, dy) < 0.04 || pts.length >= 15000) {
      pts.push(a)
      return
    }
    const r = (random() - 0.5) * 0.49
    const m = [a[0] + dx * 0.5 + dy * r, a[1] + dy * 0.5 - dx * r]
    edge(a, m, depth + 1)
    edge(m, b, depth + 1)
  }
  src.forEach((p, i) => edge(p, src[(i + 1) % src.length], 0))
  return pts
}
function prepare(item: Feature) {
  const points = outline(item)
  const kind =
    item.type === '海域' || item.type === '湖泊'
      ? 0
      : item.type === '山地'
        ? 2
        : item.type === '森林'
          ? 3
          : item.biome === '荒漠'
            ? 4
            : item.biome === '冰原'
              ? 5
              : item.biome === '草原'
                ? 6
                : 1
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity
  for (const [x, y] of points) {
    x0 = Math.min(x0, x)
    x1 = Math.max(x1, x)
    y0 = Math.min(y0, y)
    y1 = Math.max(y1, y)
  }
  return { points, kind, x0, y0, x1, y1 }
}
let shapes: ReturnType<typeof prepare>[] = []
const mask = new Uint8Array(L * L),
  coast = new Uint8Array(L * L)
const height = new Float32Array(L * L),
  humidity = new Float32Array(L * L)
const rows: number[][] = Array.from({ length: L }, () => [])
function polygon(pts: number[][], kind: number, x0: number, y0: number, dx: number, dy: number) {
  let a = pts[pts.length - 1]
  for (const b of pts) {
    const left = a[1] < b[1] ? a : b,
      right = left === a ? b : a
    const end = Math.min(L, Math.ceil((right[1] - y0) / dy - 0.5))
    for (let y = Math.max(0, Math.ceil((left[1] - y0) / dy - 0.5)); y < end; y++) {
      const x = left[0] + ((right[0] - left[0]) * (y0 + (y + 0.5) * dy - left[1])) / (right[1] - left[1])
      rows[y].push(clamp(Math.ceil((x - x0) / dx - 0.5), 0, L))
    }
    a = b
  }
  for (let y = 0; y < L; y++) {
    const row = rows[y]
    if (!row.length) continue
    row.sort((a, b) => a - b)
    for (let i = 0; i < row.length - 1; i += 2) mask.fill(kind, y * L + row[i], y * L + row[i + 1])
    row.length = 0
  }
}
function tile(level: number, x: number, y: number, dark: boolean) {
  const n = 2 ** level,
    dx = W / (n * N),
    dy = (H * 2) / (n * N)
  const x0 = (x * N - B) * dx,
    y0 = (y * N - B) * dy
  mask.fill(0)
  for (const q of shapes) {
    if (q.y1 < y0 || q.y0 > y0 + L * dy) continue
    for (const origin of [x0, x0 - W, x0 + W]) {
      if (q.x1 < origin || q.x0 > origin + L * dx) continue
      polygon(q.points, q.kind, origin, y0, dx, dy)
    }
  }
  for (let j = 0, i = 0; j < L; j++)
    for (let k = 0; k < L; k++, i++) {
      const land = mask[i] > 0
      coast[i] = (k && mask[i - 1] > 0 !== land) || (j && mask[i - L] > 0 !== land) ? 0 : 64
      if (!land) {
        height[i] = 0
        continue
      }
      const xx = ((x0 + (k + 0.5) * dx) / W) * 8,
        yy = ((y0 + (j + 0.5) * dy) / H) * 4
      const a = noise(xx + 5, yy + 37),
        b = noise(xx * 3, yy * 3),
        c = noise(xx * 8, yy * 8)
      let nx = (xx + a * 0.18) * 5,
        ny = (yy + b * 0.09) * 5
      let rough = 0,
        w = 0.52
      for (let o = 0; o < Math.min(11, level + 3); o++) {
        rough += Math.abs(noise(nx, ny)) * w
        w *= 0.6
        const old = nx
        nx = old * 1.6 - ny * 1.2 + 11
        ny = old * 1.2 + ny * 1.6 + 19
      }
      const ridge = smooth(0.5 + b * 0.77 + a * 0.45)
      const base = 0.22 - 0.18 * rough + 0.105 * c
      height[i] = mask[i] === 2 ? 0.65 + (0.6 - rough) * 0.8 : base + ridge * ridge * (0.93 - rough) * 0.85
      humidity[i] = a * 0.35 + 0.22 * b + 0.1 * c + 0.42 * noise(xx * 2 + 40, yy * 2 + 15)
    }
  for (let pass = 0; pass < 2; pass++) {
    const d = pass ? -1 : 1
    for (let j = 1; j < L - 1; j++)
      for (let k = 1; k < L - 1; k++) {
        const index = j * L + k,
          i = pass ? L * L - index - 1 : index
        coast[i] = Math.min(
          coast[i],
          coast[i - d] + 3,
          coast[i - d * L] + 3,
          coast[i - d * L - 1] + 4,
          coast[i - d * L + 1] + 4,
        )
      }
  }
  const buf = new Uint8ClampedArray(N * N * 4)
  for (let j = B, o = 0; j < N + B; j++)
    for (let k = B; k < N + B; k++, o += 4) {
      const i = j * L + k,
        z = height[i],
        land = mask[i],
        dist = coast[i] / 3
      const lat = Math.abs((y0 + (j + 0.5) * dy) / H - 0.5) * 2
      let r, g, b
      if (!land) {
        const coastLight = 1 - smooth(dist / 11)
        const depth = noise(((x0 + k * dx) / W) * 12, ((y0 + j * dy) / H) * 6) * 4
        const wave = dist < 0.5 ? 13 : dist < 2 ? 7 : 0
        if (dark) {
          r = 21 + coastLight * 12 + depth
          g = 43 + coastLight * 32 + depth + wave
          b = 56 + coastLight * 32 + depth + wave
        } else {
          r = 172 + coastLight * 40 + depth + lat * 14 + wave
          g = 207 + coastLight * 25 + depth + lat * 8 + wave
          b = 218 + coastLight * 18 + depth * 0.8 + lat * 6 + wave
        }
      } else {
        const dry =
          land === 4
            ? 1
            : land === 3
              ? 0
              : land === 6
                ? 0.44
                : smooth(0.28 + humidity[i] + 0.64 * Math.cos((lat - 0.34) * 7))
        const rock = smooth((z - 0.24) * 2.8),
          ice = land === 5 ? 1 : smooth((lat - 0.77) * 4 + Math.max(0, z - 0.53) * 2.3)
        const desert = land === 3 ? -0.27 : dry
        r = 124 + desert * 103
        g = 168 + desert * 43
        b = 133 + desert * 29
        r += (182 - r) * rock
        g += (161 - g) * rock
        b += (136 - b) * rock
        r += (248 - r) * ice
        g += (249 - g) * ice
        b += (243 - b) * ice
        const slope = (height[i + 1] - height[i - 1]) * 0.9 + (height[i + L] - height[i - L]) * 0.6
        const shade = clamp(slope * (95 + level * 22), -47, 49) + z * 19 - 4
        if (level > 7) {
          const u = (x0 + k * dx) / W,
            v = ((y0 + j * dy) / H) * 0.5
          // Successive bands add rolling hills and vegetation at local scales.
          const f = 2 ** Math.min(20, level + 3)
          const detail =
            noise(u * f, v * f) * 6 +
            noise(u * f * 0.25 + 5, v * f * 0.25 + 9) * 7 +
            noise(u * f * 0.0625, v * f * 0.0625) * 7
          const local = clamp((level - 7) / 5, 0, 1)
          const moss =
            clamp(0.38 + noise(u * 1024, v * 1024) * 0.24 + noise(u * 5400, v * 5400) * 0.24, 0, 1) * local
          r += detail * local - moss * 39
          g += detail * local - moss * 14
          b += detail * local - moss * 19
        }
        const edge = 1 - smooth(dist / 4)
        r += shade + edge * 21
        g += shade + edge * 10
        b += shade + edge * 9
        if (dark) {
          r = r * 0.49 - 21
          g = g * 0.55 - 9
          b = b * 0.52 + 2
        }
        if (dist === 0) {
          r *= 0.85
          g *= 0.86
          b *= 0.84
        }
      }
      buf[o] = r
      buf[o + 1] = g
      buf[o + 2] = b
      buf[o + 3] = 255
    }
  return buf
}
self.onmessage = ({ data }) => {
  if (data.shapes) {
    shapes = data.shapes.map(prepare)
    return
  }
  const { key, rev, level, x, y, dark } = data
  const pixels = tile(level, x, y, dark)
  self.postMessage({ key, rev, pixels }, { transfer: [pixels.buffer] })
}
