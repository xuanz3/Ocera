import {
  W,
  H,
  clamp,
  around,
  projected,
  smooth,
  isArea,
  landTypes,
  pointTypes,
  placeAt,
  anchor,
  type Projection,
  type Point,
  type Feature,
  type View,
} from './geography'
import type { Place } from './types'
import { rng } from './studioModel'
type Ctx = CanvasRenderingContext2D
type Data = {
  view: View
  paths: Feature[]
  places: Place[]
  metres: number
  selected: string
  draft?: Feature
  base?: string
  route: Place[]
  grid: boolean
  names: boolean
  build: boolean
}
type Hit = { id: string; x: number; y: number; w: number; h: number }
type Roof = { points: Point[]; height: number; y: number; special: boolean }
function trace(c: Ctx, pts: Point[], close = false) {
  c.beginPath()
  pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)))
  if (close) c.closePath()
}
function dot(c: Ctx, p: Point, r: number, fill: string, border: string) {
  c.beginPath()
  c.arc(...p, r, 0, 2 * Math.PI)
  c.fillStyle = fill
  c.fill()
  c.lineWidth = 1.7
  c.strokeStyle = border
  c.stroke()
}
function paintRoof(c: Ctx, r: Roof, dark: boolean) {
  const { points, height, special } = r
  const top = points.map(([x, y]): Point => [x, y - height])
  if (height > 0.5) {
    trace(
      c,
      points.map(([x, y]) => [x + height * 0.48, y + height * 0.22]),
      true,
    )
    c.fillStyle = dark ? '#071b2d60' : '#3e494342'
    c.fill()
    for (let i = 0; i < top.length; i++) {
      const j = (i + 1) % top.length
      trace(c, [points[i], points[j], top[j], top[i]], true)
      c.fillStyle = points[i][1] > points[j][1] ? (dark ? '#485668' : '#a9a99f') : dark ? '#63747b' : '#c6c2b5'
      c.fill()
    }
  }
  trace(c, top, true)
  c.fillStyle = special ? (dark ? '#70c6bc' : '#459687') : dark ? '#9aa7af' : '#f6f3ea'
  c.fill()
  c.lineWidth = 0.6
  c.strokeStyle = dark ? '#27384770' : '#776d5440'
  c.stroke()
}
// A district has a stable, metre-based street plan. Only build the blocks intersecting the camera.
function district(
  c: Ctx,
  g: Projection,
  pos: Point,
  unit: number,
  roofs: Roof[],
  dark: boolean,
  port: boolean,
  radius = 20,
  rotation = 16,
) {
  const px = unit * g.dx,
    py = unit * g.dy,
    step = 116
  if (px * step < 0.35) return
  const [originX, originY] = pos
  const extent = (radius + 1) * step
  if (
    originX + extent * px < 0 ||
    originX - extent * px > g.w ||
    originY + extent * py < 0 ||
    originY - extent * py > g.h
  )
    return
  if (px * step < 2.5) {
    c.save()
    c.globalAlpha = smooth((g.z - 7.8) / 1.4)
    c.fillStyle = dark ? '#6c757b' : '#eee4d1'
    c.beginPath()
    c.ellipse(originX, originY, px * extent * 0.83, py * extent * 0.74, 0, 0, Math.PI * 2)
    c.fill()
    c.lineWidth = 1
    c.strokeStyle = dark ? '#879c9f' : '#c8b996'
    c.stroke()
    c.restore()
    return
  }
  const a0 = (rotation / 180) * Math.PI,
    cos = Math.cos(a0),
    sin = Math.sin(a0)
  const point = (x: number, y: number): Point => [
    originX + (x * cos - y * sin) * px,
    originY + (x * sin + y * cos) * py,
  ]
  const a = (g.w / 2 - originX) / px,
    b = (g.h / 2 - originY) / py
  const i0 = (a * cos + b * sin) / step,
    j0 = (b * cos - a * sin) / step
  const limit = Math.ceil(((g.w / px + g.h / py) * 0.5) / step) + 2
  const bounds = (x: number) => [
    clamp(Math.floor(x - limit), -radius, radius),
    clamp(Math.ceil(x + limit), -radius, radius),
  ]
  const [x0, x1] = bounds(i0),
    [y0, y1] = bounds(j0)
  const box = (x: number, y: number, w: number, h: number) => [
    point(x, y),
    point(x + w, y),
    point(x + w, y + h),
    point(x, y + h),
  ]
  c.save()
  c.globalAlpha = smooth((g.z - 7.8) / 2)
  for (let i = x0; i < x1; i++)
    for (let j = y0; j < y1; j++) {
      const d = Math.hypot(i, j)
      if (d > radius || (port && j + i * 0.29 > 2.7 - i * 0.23)) continue
      const x = i * step,
        y = j * step
      const random = rng((i + 30) * 6371 + (j + 30) * 251)
      if (d > radius * 0.62 && random() < (d / radius - 0.62) * 1.85) continue
      trace(c, box(x, y, step, step), true)
      const park = random() < 0.058
      c.fillStyle = park ? (dark ? '#306051' : '#94bd93') : dark ? '#3c505a' : '#e3dfce'
      c.fill()
      c.lineWidth = Math.max(0.55, px * (i % 5 === 0 || j % 6 === 0 ? 11 : 7))
      c.strokeStyle = dark ? '#687478' : '#fffdf3'
      c.stroke()
      if (park && g.z > 12) {
        for (let k = 0; k < 8; k++) {
          const [u, v] = point(x + 15 + random() * 83, y + 20 + random() * 73)
          c.beginPath()
          c.ellipse(u + px * 3, v + px * 3, px * 9, py * 10, 0, 0, Math.PI * 2)
          c.fillStyle = '#243b3d24'
          c.fill()
          c.beginPath()
          c.arc(u, v, px * (6 + random() * 5), 0, Math.PI * 2)
          c.fillStyle = dark ? '#416754' : '#71a17a'
          c.fill()
        }
      }
      if (park || g.z < 10.75) continue
      const n = d < 6 ? 2 : 3
      for (let k = 0; k < n; k++)
        for (let l = 0; l < n; l++) {
          const w = 94 / n,
            h = 92 / n
          const pts = box(
            x + 12 + k * w,
            y + 12 + l * h,
            w * (0.48 + 0.47 * random()),
            h * (0.49 + 0.43 * random()),
          )
          const height = (7 + random() ** 2 * (d < 4 ? 54 : 21)) * px * g.pitch
          const [sx, sy] = pts[0]
          if (sx > g.w + px * 40 || sx < -px * 60 || sy < -py * 66 || sy > g.h + height) continue
          roofs.push({ points: pts, height, y: pts[2][1], special: false })
        }
    }
  c.restore()
}
function plot(g: Projection, points: number[][]): Point[] {
  if (!points.length) return []
  const shift = around(points[0][0], g.cx) - points[0][0]
  return points.map(([x, y]) => [g.w / 2 + (x + shift - g.cx) * g.dx, g.h / 2 + (y - g.cy) * g.dy])
}
export class Chart {
  canvas: HTMLCanvasElement
  worker = new Worker(new URL('./terrain.worker.ts', import.meta.url), { type: 'module' })
  tiles = new Map<string, HTMLCanvasElement>()
  busy = false
  rev = 0
  frame = 0
  data?: Data
  hits: Hit[] = []
  dark = false
  base?: HTMLImageElement
  observers: (ResizeObserver | MutationObserver)[] = []
  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    const ro = new ResizeObserver(this.schedule)
    const mo = new MutationObserver(this.schedule)
    ro.observe(canvas)
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    this.observers = [ro, mo]
    this.worker.onmessage = ({ data: { key, rev, pixels } }) => {
      this.busy = false
      if (rev === this.rev) {
        const tile = document.createElement('canvas')
        tile.width = tile.height = 256
        tile.getContext('2d')!.putImageData(new ImageData(pixels, 256, 256), 0, 0)
        this.tiles.set(key, tile)
        if (
          this.tiles.size >
          Math.max(112, Math.ceil((this.canvas.clientWidth * this.canvas.clientHeight) / 6000))
        )
          this.tiles.delete(this.tiles.keys().next().value!)
      }
      this.schedule()
    }
  }
  dispose() {
    this.worker.terminate()
    this.observers.forEach((o) => o.disconnect())
    cancelAnimationFrame(this.frame)
    if (this.base) this.base.onload = null
  }
  set(data: Data) {
    const old = this.data
    if (old?.paths !== data.paths) {
      const shapes = data.paths.filter((s) => landTypes.includes(s.type) && s.points.length >= 3)
      this.rev++
      this.tiles.clear()
      this.worker.postMessage({ shapes })
    }
    if (old?.base !== data.base) {
      if (this.base) this.base.onload = null
      this.base = undefined
      if (data.base) {
        this.base = new Image()
        this.base.onload = this.schedule
        this.base.src = data.base
      }
    }
    this.data = data
    this.schedule()
  }
  schedule = () => {
    if (!this.frame)
      this.frame = requestAnimationFrame(() => {
        this.frame = 0
        this.draw()
      })
  }
  hit(x: number, y: number) {
    return this.hits.find((q) => Math.abs(q.x - x) < q.w && Math.abs(q.y - y) < q.h)?.id
  }
  terrain(c: Ctx, g: Projection) {
    const { dx, dy, cx, cy, w, h } = g
    const level = clamp(Math.round(Math.log2((dx * W) / 240)), 1, 20)
    const n = 2 ** level,
      tw = (dx * W) / n,
      th = (dy * H * 2) / n
    const ox = w / 2 - cx * dx,
      oy = h / 2 - cy * dy
    let best = Infinity,
      job
    for (let j = Math.max(0, Math.floor(-oy / th)); j < Math.min(n / 2, (h - oy) / th); j++) {
      for (let i = Math.floor(-ox / tw); i < (w - ox) / tw; i++) {
        const x = ((i % n) + n) % n,
          y = j
        const left = ox + i * tw,
          top = oy + j * th
        for (let l = level; l >= 1; l--) {
          const s = 2 ** (level - l),
            tx = Math.floor(x / s),
            ty = Math.floor(y / s)
          const key = l + '/' + tx + '/' + ty
          const tile = this.tiles.get(key)
          if (tile) {
            this.tiles.delete(key)
            this.tiles.set(key, tile)
            c.drawImage(
              tile,
              ((x % s) * 256) / s,
              ((y % s) * 256) / s,
              256 / s,
              256 / s,
              left,
              top,
              tw + 0.6,
              th + 0.6,
            )
            break
          }
          if (!this.busy && (l === 1 || l === level)) {
            const d = Math.hypot(left + tw / 2 - w / 2, top + th / 2 - h / 2) + (l === 1 ? 0 : 10000)
            if (d < best) {
              best = d
              job = { key, rev: this.rev, level: l, x: tx, y: ty, dark: this.dark }
            }
          }
        }
      }
    }
    if (job) {
      this.busy = true
      this.worker.postMessage(job)
    }
    if (this.base?.naturalWidth) {
      for (const offset of [-1, 0, 1]) c.drawImage(this.base, ox + offset * dx * W, oy, dx * W, dy * H)
    }
  }
  draw() {
    if (!this.data) return
    const { view, paths, places, metres, selected, draft, route, grid, names, build } = this.data
    const dark = document.documentElement.dataset.theme === 'dark'
    if (dark !== this.dark) {
      this.rev++
      this.tiles.clear()
      this.dark = dark
    }
    const canvas = this.canvas,
      w = canvas.clientWidth,
      h = canvas.clientHeight
    if (!w || !h) return
    const dpr = Math.min(2, devicePixelRatio || 1)
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
    }
    const c = canvas.getContext('2d')!
    c.setTransform(dpr, 0, 0, dpr, 0, 0)
    const g = projected(view, w, h),
      { z, pitch, dx, dy } = g
    const accent = dark ? '#81ded2' : '#126c65',
      ink = dark ? '#f1f6f7' : '#213f41',
      paper = dark ? '#152c35' : '#f9fbf8'
    c.fillStyle = dark ? '#172e3b' : '#b9d7e2'
    c.fillRect(0, 0, w, h)
    this.terrain(c, g)
    c.lineCap = 'round'
    c.lineJoin = 'round'
    if (grid) {
      const gap = 30 / 2 ** Math.floor(z)
      c.beginPath()
      for (
        let x = w / 2 - (g.cx % ((W * gap) / 360)) * dx;
        x >= (-dx * W * gap) / 360;
        x -= ((W * gap) / 360) * dx
      ) {
        c.moveTo(x, 0)
        c.lineTo(x, h)
      }
      for (
        let x = w / 2 + ((W * gap) / 360 - (g.cx % ((W * gap) / 360))) * dx;
        x < w;
        x += ((W * gap) / 360) * dx
      ) {
        c.moveTo(x, 0)
        c.lineTo(x, h)
      }
      for (let y = h / 2 - (g.cy % ((H * gap) / 180)) * dy; y > 0; y -= ((H * gap) / 180) * dy) {
        c.moveTo(0, y)
        c.lineTo(w, y)
      }
      for (
        let y = h / 2 + ((H * gap) / 180 - (g.cy % ((H * gap) / 180))) * dy;
        y < h;
        y += ((H * gap) / 180) * dy
      ) {
        c.moveTo(0, y)
        c.lineTo(w, y)
      }
      c.lineWidth = 0.7
      c.strokeStyle = dark ? '#e5fdff28' : '#35687d29'
      c.stroke()
    }
    this.hits = []
    const unit = W / metres,
      roofs: Roof[] = []
    const labels: { id: string; text: string; pos: Point; type: string; rank: number }[] = []
    if (build && z > 7.8)
      for (const q of places) {
        if (q.district)
          district(c, g, g.xy(...placeAt(q)), unit, roofs, dark, false, q.mapKind === '村镇' ? 6 : 20)
        if (q.mapKind === '地标' && q.heightM && z > 11) {
          const [x, y] = g.xy(...placeAt(q))
          const w = 11 * unit * dx,
            h = 12 * unit * dy
          roofs.push({
            points: [
              [x - w, y - h],
              [x + w, y - h],
              [x + w, y + h],
              [x - w, y + h],
            ],
            height: q.heightM * unit * dx * pitch,
            y,
            special: true,
          })
        }
      }
    for (const q of paths) {
      const { id, label, type, points } = q
      if (!points.length || id === draft?.id) continue
      const min = q.detail ?? (type === '建筑' ? 11 : type === '道路' ? 5 : 0)
      const center = g.xy(...anchor(points))
      if (type === '街区' && build && z > Math.max(7.8, min))
        district(c, g, center, unit, roofs, dark, id.startsWith('example-'), q.radius, q.rotation)
      if (z < min && id !== selected) continue
      if (
        label &&
        (z < min + 5 || !landTypes.includes(type)) &&
        (type !== '街区' || z < 12) &&
        (!['海名', '大陆'].includes(type) || z < 3.6)
      )
        labels.push({ id, text: label, pos: center, type, rank: type === '大陆' ? 2 : type === '海名' ? 4 : 3 })
      if (landTypes.includes(type) || pointTypes.includes(type) || type === '海名') continue
      const pts = plot(g, points)
      if (
        pts.every(([x]) => x < -80) ||
        pts.every(([x]) => x > w + 80) ||
        pts.every(([, y]) => y < -80) ||
        pts.every(([, y]) => y > h + Math.max(80, (q.heightM ?? 35) * unit * dx))
      )
        continue
      if (type === '建筑') {
        if (build)
          roofs.push({
            points: pts,
            height: (q.heightM ?? 35) * unit * dx * pitch,
            y: center[1],
            special: true,
          })
        continue
      }
      trace(c, pts, isArea(type))
      if (type === '领地') {
        c.fillStyle = '#d6945526'
        c.fill()
      }
      const road = type === '道路',
        water = type === '河流'
      c.lineWidth = road ? clamp(18 * unit * dx, 1.6, 46) : water ? clamp(100 * unit * dx, 1.6, 60) : 1.7
      if (road) {
        c.strokeStyle = '#8f775e9c'
        c.stroke()
        c.lineWidth = Math.max(1, c.lineWidth - 1.6)
      }
      if (!road && !water) c.setLineDash([6, 5])
      c.strokeStyle = water ? (dark ? '#456e83' : '#7cbbd3') : road ? (dark ? '#c2ab85' : '#ffedc5') : '#984a36'
      c.stroke()
      c.setLineDash([])
    }
    const custom = roofs.filter((q) => q.special)
    // Reserve the footprints of authored buildings in generated districts.
    if (custom.length && custom.length < 100)
      for (const r of custom) {
        const x = r.points.map((p) => p[0]),
          y = r.points.map((p) => p[1])
        const left = Math.min(...x) - 12 * unit * dx,
          right = Math.max(...x) + 12 * unit * dx,
          top = Math.min(...y) - 10 * unit * dy,
          bottom = Math.max(...y) + 14 * unit * dy
        for (const roof of roofs)
          if (!roof.special && roof.points.some(([u, v]) => u >= left && u <= right && v >= top && v <= bottom))
            roof.points = []
      }
    roofs.sort((a, b) => a.y - b.y)
    for (const r of roofs) {
      if (!r.points.length) continue
      c.globalAlpha = r.special ? 1 : smooth((z - 10.75) / 1.1)
      paintRoof(c, r, dark)
    }
    c.globalAlpha = 1
    if (route.length > 1) {
      trace(
        c,
        route.map((q) => g.xy(...placeAt(q))),
      )
      c.setLineDash([4, 6])
      c.strokeStyle = accent
      c.lineWidth = 2.5
      c.stroke()
      c.setLineDash([])
    }
    for (const q of places) {
      const pos = g.xy(...placeAt(q)),
        type = q.mapKind || '地点'
      if (z < (type === '地标' ? 5 : type === '村镇' ? 3 : 0) && q.id !== selected && !route.includes(q))
        continue
      labels.push({ id: q.id, text: q.name, pos, type, rank: 1 })
    }
    labels.sort((a, b) => (a.id === selected ? -1 : a.rank) - (b.id === selected ? -1 : b.rank))
    for (const {
      id,
      text,
      pos: [x, y],
      type,
      rank,
    } of labels) {
      if (x < 0 || x > w || y < 0 || y > h) continue
      const large = type === '大陆',
        sea = type === '海名',
        primary = id === selected,
        spot = rank === 1
      const size =
        (w < 480 && z < 1.4 ? -2 : w < 700 ? 0 : 2) + (large ? 15 : sea ? 12 : spot || primary ? 12 : 11)
      const title = (sea || large) && text.length < 6 ? Array.from(text).join(' ') : text.slice(0, 32)
      c.font =
        (large ? '600 ' : sea ? '400 ' : spot ? '620 ' : '500 ') +
        size +
        'px ' +
        (large || sea ? '"Songti SC",serif' : '-apple-system,"PingFang SC",sans-serif')
      const sw = c.measureText(title).width / 2 + 6
      const ty = y - (spot || primary ? 18 : 0)
      const collision = this.hits.some((a) => Math.abs(a.x - x) < sw + a.w && Math.abs(a.y - ty) < a.h + 10)
      if (!collision && names) {
        c.textAlign = 'center'
        c.textBaseline = 'middle'
        if (primary) {
          c.beginPath()
          c.roundRect(x - sw - 2, ty - size * 0.5 - 5, sw * 2 + 4, size + 10, 7)
          c.fillStyle = accent
          c.fill()
        } else {
          c.strokeStyle = dark ? '#122935b8' : sea ? '#d8edf391' : '#f8f6dfc2'
          c.lineWidth = large ? 3.6 : 3
          c.strokeText(title, x, ty)
        }
        c.fillStyle = primary ? paper : sea ? (dark ? '#add2e0' : '#376479') : ink
        c.fillText(title, x, ty)
        this.hits.push({ id, x, y: ty, w: sw, h: 12 })
      }
      if ((spot || primary) && (!collision || primary)) {
        dot(c, [x, y], primary ? 6 : 4.4, primary ? accent : ink, paper)
        this.hits.push({ id, x, y, w: 12, h: 12 })
      }
    }
    if (draft?.points.length) {
      const pts = plot(g, draft.points)
      trace(c, pts, isArea(draft.type))
      if (isArea(draft.type)) {
        c.fillStyle = '#1c79763d'
        c.fill()
      }
      c.strokeStyle = paper
      c.lineWidth = 4
      c.stroke()
      c.strokeStyle = accent
      c.lineWidth = 2.2
      c.stroke()
      pts.forEach((p, i) => dot(c, p, i === 0 ? 5 : 3.4, paper, accent))
    }
  }
}
