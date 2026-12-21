import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import {
  ArrowUpRight,
  Building2,
  Check,
  ChevronRight,
  CircleDot,
  Compass,
  Crosshair,
  Eraser,
  Globe2,
  House,
  ImagePlus,
  Layers3,
  MapPin,
  Maximize2,
  Minus,
  Mountain,
  Pencil,
  Plus,
  Redo2,
  Route,
  Search,
  Settings2,
  Shrink,
  SquareDashed,
  Trees,
  Type,
  Undo2,
  Waves,
  Waypoints,
  X,
  Spline,
  LandPlot,
  Sailboat,
} from 'lucide-react'
import { Chart } from './chart'
import {
  W,
  H,
  MAX_Z,
  clamp,
  wrap,
  around,
  projected,
  zoomAt,
  withPlanet,
  placeAt,
  anchor,
  viewFor,
  scales,
  scaleNames,
  depth,
  minimum,
  simplify,
  mapTypes,
  isSite,
  landTypes,
  randomPlanet,
  samplePlanet,
  type Feature,
  type View,
  type Point,
} from './geography'
import { ordered } from './story'
import { uid, type Place } from './types'
import { current, local, put } from './library'
import { readPicture } from './RecordForm'
import { Icon } from './ui'
import { t } from './i18n'
import type { Surface } from './Studio'
import './planet.css'

const symbols = [
  Globe2,
  Waves,
  Mountain,
  Trees,
  Sailboat,
  Spline,
  SquareDashed,
  LandPlot,
  Route,
  Building2,
  House,
  MapPin,
  Waypoints,
  Building2,
  Type,
]
const world: View = { x: W / 2, y: H / 2, z: 0, flat: false }
function initial(id: string) {
  try {
    const v = JSON.parse(local.read('planet:' + id, '{}'))
    if ([v.x, v.y, v.z].every(Number.isFinite))
      return { x: wrap(v.x), y: clamp(v.y, 0, H), z: clamp(v.z, 0, MAX_Z), flat: !!v.flat }
  } catch {
    /* Start with the whole world. */
  }
  return { ...world, flat: local.read('lite') === '1' }
}
// Preserve an unfinished stroke across page navigation without persisting private content elsewhere.
const paused = new Map<string, { draft: Feature; bio: string; district: boolean; original?: Place | Feature }>()
type Panel = 'layers' | 'brush' | 'edit' | 'settings' | 'story' | 'inspect' | ''
function location(q: Feature | Place) {
  return 'x' in q ? placeAt(q) : anchor(q.points)
}
function nameOf(q: Feature | Place) {
  return 'x' in q ? q.name : q.label || t(q.type)
}
function kindOf(q: Feature | Place) {
  return 'x' in q ? q.mapKind || '地点' : q.type
}
const len = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1])
const midpoint = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
type Drag = {
  origin: Point
  last: Point
  view: View
  vertex: number
  mode: 'draw' | 'move' | 'pan' | 'pinch'
  distance: number
  before?: Feature
}

export default function Planet({ p, at, atlas, notify, jump, edit, locate }: Surface & { locate?: string }) {
  const model = useMemo(() => withPlanet(p, atlas), [p, atlas])
  const { planet, paths, base } = model
  const metres = planet.circumference * 1000
  const chapters = useMemo(
    () => p.chapters.filter((q) => !q.deleted && q.bookId === at?.bookId),
    [p.chapters, at?.bookId],
  )
  const [chapter, time] = useState(at?.id || ''),
    cut = chapters.find((q) => q.id === chapter) ?? at
  const [person, follow] = useState(at?.people[0] || p.people[0]?.id || '')
  const [trail, showTrail] = useState(false)
  const [grid, setGrid] = useState(true),
    [names, setNames] = useState(true),
    [build, setBuild] = useState(true)
  const [full, expand] = useState(false)
  const [resume] = useState(() => {
    const q = paused.get(p.id)
    const original = q && [...p.places, ...paths].find((item) => item.id === q.draft.id)
    return q && q.original === original ? q : undefined
  })
  const [panel, setPanel] = useState<Panel>(resume ? 'edit' : ''),
    [query, search] = useState('')
  const [selected, select] = useState(''),
    [draft, change] = useState<Feature | undefined>(resume?.draft),
    [bio, describe] = useState(resume?.bio ?? '')
  const [pan, setPan] = useState(false),
    [district, town] = useState(resume?.district ?? false)
  const [planetName, setName] = useState(planet.name),
    [km, size] = useState(String(planet.circumference))
  const [view, setView] = useState(() => initial(p.id))
  const camera = useRef(view),
    canvas = useRef<HTMLCanvasElement>(null),
    chart = useRef<Chart | null>(null)
  const frame = useRef(0),
    motion = useRef(0),
    zoomTarget = useRef<number | null>(null)
  const [, refresh] = useState(0)
  const pointers = useRef(new Map<number, Point>()),
    gesture = useRef<Drag | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const visible = useMemo(() => paths.filter((q) => !q.chapter || ordered(p, cut, q.chapter)), [paths, p, cut])
  const route = useMemo(
    () =>
      trail
        ? chapters
            .slice(0, chapters.indexOf(cut!) + 1)
            .filter((c) => !person || c.people.includes(person))
            .flatMap((c) => p.places.filter((q) => q.id === c.placeId))
        : [],
    [trail, chapters, person, cut, p.places],
  )
  const items = useMemo(() => [...p.places, ...paths], [p.places, paths]),
    item = items.find((q) => q.id === selected)
  const width = canvas.current?.clientWidth || 800,
    height = canvas.current?.clientHeight || 470
  const projection = projected(view, width, height)
  const pixel = (projection.dx * W) / metres
  const bar = width < 880 ? 60 : 100
  const factor = 10 ** Math.floor(Math.log10(bar / pixel))
  const scale = ([5, 2, 1].find((q) => q * factor * pixel <= bar) ?? 1) * factor
  useLayoutEffect(() => {
    if (draft && (draft.points.length || draft.label || bio)) {
      paused.set(p.id, { draft, bio, district, original: items.find((i) => i.id === draft.id) })
      if (paused.size > 4) paused.delete(paused.keys().next().value!)
    } else paused.delete(p.id)
  }, [p.id, draft, bio, district])
  const currentPlace = p.places.find((q) => q.id === cut?.placeId)
  const frameView = (v: View) => {
    camera.current = v
    if (!frame.current)
      frame.current = requestAnimationFrame(() => {
        frame.current = 0
        setView(camera.current)
      })
  }
  function stop() {
    cancelAnimationFrame(motion.current)
    zoomTarget.current = null
  }
  function fly(next: View, x?: number, y?: number) {
    stop()
    const from = camera.current,
      el = canvas.current!
    if (
      matchMedia('(prefers-reduced-motion: reduce)').matches ||
      document.documentElement.dataset.motion === 'reduced' ||
      next.flat !== from.flat
    ) {
      frameView(next)
      return
    }
    const start = performance.now(),
      duration = x === undefined ? 330 : 120
    zoomTarget.current = next.z
    const animate = (now: number) => {
      const k = 1 - (1 - clamp((now - start) / duration, 0, 1)) ** 3,
        z = from.z + (next.z - from.z) * k
      const v =
        x !== undefined && y !== undefined
          ? zoomAt(from, el.clientWidth, el.clientHeight, x, y, z)
          : {
              ...next,
              x: wrap(from.x + (around(next.x, from.x) - from.x) * k),
              y: from.y + (next.y - from.y) * k,
              z,
            }
      camera.current = v
      setView(v)
      if (k < 1) motion.current = requestAnimationFrame(animate)
      else zoomTarget.current = null
    }
    motion.current = requestAnimationFrame(animate)
  }
  function zoom(step: number, x = canvas.current!.clientWidth / 2, y = canvas.current!.clientHeight / 2) {
    const el = canvas.current!,
      v = camera.current
    fly(zoomAt(v, el.clientWidth, el.clientHeight, x, y, (zoomTarget.current ?? v.z) + step), x, y)
  }
  function focus(q: Feature | Place, z = viewFor(q)) {
    const [x, y] = location(q)
    select(q.id)
    fly({ ...camera.current, x, y, z })
  }
  function preset(z: number) {
    if (z === 0) {
      select('')
      fly({ ...world, flat: view.flat })
      return
    }
    const target = item ?? currentPlace ?? paths.find((q) => q.type === '街区') ?? p.places[0]
    if (!draft && target && (item || view.z < 1.5)) focus(target, z)
    else fly({ ...camera.current, z })
  }
  useLayoutEffect(() => {
    const el = canvas.current!
    const engine = new Chart(el)
    chart.current = engine
    const observer = new ResizeObserver(() => refresh((n) => n + 1))
    observer.observe(el)
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const b = el.getBoundingClientRect()
      zoom(
        clamp(-e.deltaY * (e.deltaMode ? 0.14 : e.ctrlKey ? 0.032 : 0.0045), -1.65, 1.65),
        e.clientX - b.left,
        e.clientY - b.top,
      )
    }
    el.addEventListener('wheel', wheel, { passive: false })
    if (resume) notify('临时绘图已恢复')
    else if (locate) {
      const q = p.places.find((q) => q.id === locate)
      if (q) focus(q, 11)
    }
    return () => {
      local.write('planet:' + p.id, JSON.stringify(camera.current))
      observer.disconnect()
      engine.dispose()
      el.removeEventListener('wheel', wheel)
      stop()
      cancelAnimationFrame(frame.current)
    }
  }, [p.id])
  useLayoutEffect(() => {
    chart.current?.set({
      view,
      paths: visible,
      places: p.places,
      metres,
      selected,
      draft,
      base,
      route,
      grid,
      names,
      build,
    })
  }, [view, visible, p.places, metres, selected, draft, base, route, grid, names, build])
  useLayoutEffect(() => {
    const id = setTimeout(() => local.write('planet:' + p.id, JSON.stringify(view)), 320)
    return () => clearTimeout(id)
  }, [view, p.id])
  type Snapshot = { paths: Feature[]; planet: typeof planet; base?: string; places: Place[] }
  const history = useRef<{ back: Snapshot[]; forward: Snapshot[]; last?: Snapshot }>({ back: [], forward: [] })
  const snapshot = () => ({ paths, planet, base, places: p.places })
  const persist = (data: Partial<Snapshot>, direction?: 'back' | 'forward') => {
    if (current(p.id) !== p) {
      notify('项目已变化，请重试')
      return false
    }
    const h = history.current
    if (
      h.last &&
      (h.last.places !== p.places || h.last.paths !== paths || h.last.planet !== planet || h.last.base !== base)
    ) {
      h.back = []
      h.forward = []
      if (direction) {
        notify('地图已更新，请重新选择')
        refresh((n) => n + 1)
        return false
      }
    }
    const list = direction === 'back' ? h.forward : h.back
    list.push(snapshot())
    if (list.length > 24) list.shift()
    if (!direction) h.forward = []
    const next = { ...snapshot(), ...data }
    h.last = next
    put({
      ...p,
      places: next.places,
      atlas: { ...atlas, paths: next.paths, planet: next.planet, base: next.base },
    })
    setName(next.planet.name)
    size(String(next.planet.circumference))
    return true
  }
  function restore(direction: 'forward' | 'back') {
    const q = history.current[direction].at(-1)
    if (q && persist(q, direction)) {
      history.current[direction].pop()
      select('')
      setPanel('')
    }
  }
  function open(next: Panel = '') {
    if (draft && draft.points.length && !confirm(t('放弃这次绘制？'))) return
    change(undefined)
    setPan(false)
    setPanel(next)
    search('')
    if (next === 'settings') {
      setName(planet.name)
      size(String(planet.circumference))
    }
  }
  function brush(type: string, q?: Feature | Place) {
    const site = q && 'x' in q ? q : undefined
    const shape = q && 'points' in q ? q : undefined
    const detail =
      type === '建筑'
        ? Math.max(10, Math.floor(view.z) - 2)
        : type === '街区'
          ? 5
          : type === '地名'
            ? Math.floor(view.z)
            : type === '道路'
              ? Math.max(0, Math.floor(view.z) - 3)
              : 0
    change(
      shape
        ? { ...shape }
        : {
            id: site?.id || uid(),
            label: site?.name || '',
            points: site ? [placeAt(site)] : [],
            chapter: '',
            type,
            detail,
            heightM: site?.heightM ?? 32,
            rough: type === '大陆',
          },
    )
    town(site?.district ?? (type === '城市' && !site))
    describe(site?.bio ?? '')
    select('')
    setPanel('edit')
    setPan(false)
  }
  function save() {
    if (!draft || draft.points.length < minimum(draft.type)) return
    const q = { ...draft, label: draft.label.trim() }
    if (q.type === '建筑' && q.heightM === undefined) q.heightM = 35
    let ok
    if (isSite(q.type)) {
      const [x, y] = q.points[0]
      const before = p.places.find((a) => a.id === q.id)
      const next = {
        ...before,
        id: q.id,
        name: q.label,
        bio,
        x: wrap(x) / 8,
        y: clamp(y / 4.7, 0, 100),
        mapKind: q.type,
        district,
        heightM: q.type === '地标' ? q.heightM : undefined,
      }
      ok = persist({ places: before ? p.places.map((a) => (a.id === q.id ? next : a)) : [...p.places, next] })
    } else {
      ok = persist({
        paths: paths.some((a) => a.id === q.id) ? paths.map((a) => (a.id === q.id ? q : a)) : [...paths, q],
      })
    }
    if (ok) {
      select(q.id)
      change(undefined)
      setPanel('')
      notify('地图已更新')
    }
  }
  function reset(kind: 'sample' | 'empty' | 'generate') {
    if ((paths.length || base) && !confirm(t('替换地形和绘制内容？会保留地点档案及章节关联。'))) return
    const data = kind === 'sample' ? samplePlanet() : kind === 'generate' ? randomPlanet(Date.now() >>> 0) : []
    if (persist({ paths: data, base: undefined })) {
      select('')
      setPanel('')
      preset(0)
    }
  }
  const where = (e: PointerEvent<HTMLCanvasElement>): Point => {
    const b = e.currentTarget.getBoundingClientRect()
    return [e.clientX - b.left, e.clientY - b.top]
  }
  function down(e: PointerEvent<HTMLCanvasElement>) {
    if (e.button > 1) return
    stop()
    const el = e.currentTarget,
      pt = where(e),
      v = camera.current,
      g = projected(v, el.clientWidth, el.clientHeight)
    el.setPointerCapture(e.pointerId)
    const touches = pointers.current
    touches.set(e.pointerId, pt)
    if (touches.size >= 2) {
      const [a, b] = touches.values()
      const before = gesture.current?.before
      if (before) change(before)
      gesture.current = {
        origin: midpoint(a, b),
        last: pt,
        view: v,
        vertex: -1,
        mode: 'pinch',
        distance: len(a, b) || 1,
      }
      return
    }
    const vertex =
      draft?.points.findIndex(([x, y]) => len(g.xy(x, y), pt) < (e.pointerType === 'touch' ? 16 : 9)) ?? -1
    const mode = !draft || pan || e.button === 1 || e.shiftKey ? 'pan' : vertex >= 0 ? 'move' : 'draw'
    gesture.current = { origin: pt, last: pt, view: v, vertex, mode, distance: 0, before: draft }
  }
  function move(e: PointerEvent<HTMLCanvasElement>) {
    const d = gesture.current,
      touches = pointers.current
    if (!d || !touches.has(e.pointerId)) return
    const pt = where(e)
    touches.set(e.pointerId, pt)
    const { clientWidth: w, clientHeight: h } = e.currentTarget
    const g = projected(d.view, w, h)
    if (d.mode === 'pinch') {
      if (touches.size < 2) return
      const [a, b] = touches.values(),
        mid = midpoint(a, b)
      const v = zoomAt(d.view, w, h, ...d.origin, d.view.z + Math.log2(len(a, b) / d.distance))
      const k = projected(v, w, h)
      frameView({
        ...v,
        x: wrap(v.x + (d.origin[0] - mid[0]) / k.dx),
        y: clamp(v.y + (d.origin[1] - mid[1]) / k.dy, 0, H),
      })
      return
    }
    if (len(d.origin, pt) < 3 && !d.distance) return
    d.distance += len(pt, d.last)
    if (d.mode === 'pan') {
      const v = {
        ...d.view,
        x: wrap(g.cx + (d.origin[0] - pt[0]) / g.dx),
        y: g.cy + (d.origin[1] - pt[1]) / g.dy,
      }
      frameView({ ...v, y: projected(v, w, h).cy })
      if (selected) select('')
    } else if (draft) {
      const p = g.invert(...pt)
      if (d.mode === 'move') {
        const points = [...draft.points]
        points[d.vertex] = [around(p[0], points[d.vertex][0]), p[1]]
        change({ ...draft, points })
      } else if (minimum(draft.type) === 1) change({ ...draft, points: [p] })
      else if (len(pt, d.last) > 4 && draft.points.length < 2998) {
        const points = draft.points.length ? [...draft.points] : [g.invert(...d.origin)]
        points.push([around(p[0], points.at(-1)![0]), p[1]])
        change({ ...draft, points })
      } else return
    }
    d.last = pt
  }
  function up(e: PointerEvent<HTMLCanvasElement>) {
    const d = gesture.current
    pointers.current.delete(e.pointerId)
    if (pointers.current.size || !d) return
    gesture.current = null
    if (e.type === 'pointercancel') {
      if (d.before) change(d.before)
      return
    }
    if (d.mode === 'pinch') return
    const pt = where(e)
    const g = projected(d.view, e.currentTarget.clientWidth, e.currentTarget.clientHeight)
    if (d.mode === 'draw' && draft) {
      const q = g.invert(...pt)
      const points =
        minimum(draft.type) === 1
          ? [q]
          : d.distance
            ? simplify(draft.points, 1.8 / g.dx)
            : [...draft.points, [around(q[0], draft.points.at(-1)?.[0] ?? q[0]), q[1]]]
      change({ ...draft, points: points.slice(0, 3000) })
    } else if (d.mode === 'pan' && !d.distance && !draft) {
      const id = chart.current?.hit(...pt)
      select(id || '')
      if (id) setPanel('inspect')
      else if (panel === 'inspect') setPanel('')
    }
  }
  const blank = !paths.length && !p.places.length && !base
  return (
    <section
      className={'planet' + (full ? ' is-full' : '')}
      data-map-edit={draft ? 'true' : undefined}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && (panel || full)) {
          e.stopPropagation()
          if (panel) open()
          else expand(false)
        }
      }}
    >
      <canvas
        ref={canvas}
        aria-label="世界地图"
        tabIndex={0}
        data-level={depth(view.z)}
        data-zoom={view.z.toFixed(2)}
        className={draft && !pan ? 'drawing' : ''}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onDoubleClick={(e) => {
          if (!draft) {
            setPanel('')
            zoom(1.5, e.nativeEvent.offsetX, e.nativeEvent.offsetY)
          }
        }}
        onKeyDown={(e) => {
          if (e.key === '+' || e.key === '=') zoom(1)
          else if (e.key === '-') zoom(-1)
          else if (e.key === 'Home') preset(0)
          else if (e.key.startsWith('Arrow')) {
            e.preventDefault()
            const [x, y] = projection.invert(
              width / 2 + (e.key === 'ArrowRight' ? 90 : e.key === 'ArrowLeft' ? -90 : 0),
              height / 2 + (e.key === 'ArrowDown' ? 90 : e.key === 'ArrowUp' ? -90 : 0),
            )
            frameView({ ...view, x, y })
          }
        }}
      />
      <div className="map-bar">
        <button
          className="map-name glass"
          title={planet.name}
          aria-label="查找地点"
          onClick={() => open('layers')}
        >
          <Search size={16} />
          <b className="truncate">{planet.name}</b>
          <span className="globe-ico">
            <Globe2 size={16} />
          </span>
        </button>
        <div className="glass map-actions">
          <Icon
            icon={Undo2}
            label="撤销地图操作"
            disabled={!history.current.back.length || !!draft}
            onClick={() => restore('back')}
          />
          <Icon
            icon={Redo2}
            label="重做地图操作"
            disabled={!history.current.forward.length || !!draft}
            onClick={() => restore('forward')}
          />
          <i />
          <Icon
            icon={Route}
            label="故事足迹"
            active={panel === 'story' || trail}
            onClick={() => open(panel === 'story' ? '' : 'story')}
          />
          <Icon
            icon={Layers3}
            label="图层"
            active={panel === 'layers'}
            onClick={() => open(panel === 'layers' ? '' : 'layers')}
          />
          <Icon
            icon={Settings2}
            label="星球设置"
            active={panel === 'settings'}
            onClick={() => open(panel === 'settings' ? '' : 'settings')}
          />
          <Icon
            icon={full ? Shrink : Maximize2}
            label={full ? '退出全屏' : '全屏地图'}
            onClick={() => expand(!full)}
          />
          <button className="map-draw" onClick={() => open(panel === 'brush' ? '' : 'brush')}>
            <Pencil size={15} />
            绘制
          </button>
        </div>
      </div>
      {blank && !panel && (
        <div className="map-empty glass">
          <Globe2 size={26} />
          <strong>从第一片陆地开始</strong>
          <p>沿海岸点下几个顶点，或直接拖动画出轮廓。</p>
          <button className="primary" onClick={() => brush('大陆')}>
            绘制大陆
          </button>
          <button onClick={() => reset('generate')}>生成星球</button>
        </div>
      )}
      <div className="map-foot">
        <div className="map-measure glass">
          <span style={{ width: scale * pixel }} />
          {scale >= 1000 ? scale / 1000 + ' km' : scale + ' m'}
        </div>
        <div className="map-levels glass">
          {scales.map((z, i) => (
            <button key={z} aria-pressed={depth(view.z) === i} onClick={() => preset(z)}>
              {t(scaleNames[i])}
            </button>
          ))}
        </div>
      </div>
      <div className="map-zoom glass">
        <Icon icon={Compass} label="查看整颗星球" onClick={() => preset(0)} />
        <button aria-label="切换俯视与立体" onClick={() => fly({ ...view, flat: !view.flat })}>
          {view.flat ? '2D' : '2.5D'}
        </button>
        {currentPlace && (
          <Icon
            icon={Crosshair}
            label="定位本章地点"
            onClick={() => {
              focus(currentPlace, 12)
              if (!draft) setPanel('')
            }}
          />
        )}
        <i />
        <Icon icon={Plus} label="放大地图" disabled={view.z === MAX_Z} onClick={() => zoom(1)} />
        <Icon icon={Minus} label="缩小地图" disabled={view.z === 0} onClick={() => zoom(-1)} />
      </div>
      {panel && (
        <aside className={'map-card glass ' + panel}>
          <div className="map-head">
            <strong>
              {t(
                {
                  brush: '绘制地图',
                  settings: '星球设置',
                  story: '故事足迹',
                  layers: '图层与地点',
                  edit: draft?.type || '绘制',
                  inspect: item ? kindOf(item) : '地点',
                }[panel],
              )}
            </strong>
            <Icon icon={X} label="关闭面板" onClick={() => open()} />
          </div>
          <div className="map-body" key={panel}>
            {panel === 'brush' && (
              <>
                {['地形', '边界与交通', '聚落与标注'].map((group, i) => (
                  <div key={group}>
                    <h4>{t(group)}</h4>
                    <div className="map-palette">
                      {mapTypes.map((type, j) => {
                        const I = symbols[j]
                        return (
                          (j < 6 ? 0 : j < 9 ? 1 : 2) === i && (
                            <button key={type} onClick={() => brush(type)}>
                              <I size={18} />
                              {t(type)}
                            </button>
                          )
                        )
                      })}
                    </div>
                  </div>
                ))}
                <p>街区会生成道路和楼群。放大后，也可以逐栋勾画建筑。</p>
              </>
            )}
            {draft && panel === 'edit' && (
              <>
                <p>
                  {minimum(draft.type) === 1
                    ? '点选位置，拖动圆点可微调。'
                    : '点按添加顶点，或拖动画线。拖动圆点可调整轮廓。'}
                </p>
                <div className="map-row">
                  <button aria-pressed={pan} onClick={() => setPan(!pan)}>
                    {pan ? '继续绘制' : '平移地图'}
                  </button>
                  <Icon
                    icon={Undo2}
                    label="撤销顶点"
                    disabled={!draft.points.length}
                    onClick={() => change({ ...draft, points: draft.points.slice(0, -1) })}
                  />
                  <Icon
                    icon={Eraser}
                    label="清空顶点"
                    disabled={!draft.points.length}
                    onClick={() => change({ ...draft, points: [] })}
                  />
                  <small>
                    {draft.points.length} / {minimum(draft.type)}
                  </small>
                </div>
                <label>
                  名称
                  <input
                    aria-label="地图名称"
                    value={draft.label}
                    maxLength={95}
                    placeholder={isSite(draft.type) ? '输入地点名' : '可选'}
                    onChange={(e) => change({ ...draft, label: e.target.value })}
                  />
                </label>
                {draft.type === '大陆' && (
                  <>
                    <label>
                      地貌
                      <select
                        value={draft.biome || '自然'}
                        onChange={(e) => change({ ...draft, biome: e.target.value })}
                      >
                        {['自然', '草原', '荒漠', '冰原'].map((b) => (
                          <option key={b} value={b}>
                            {t(b)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={!!draft.rough}
                        onChange={(e) => change({ ...draft, rough: e.target.checked })}
                      />
                      自然海岸线
                    </label>
                  </>
                )}
                {draft.type === '街区' && (
                  <>
                    <label>
                      街区半径（米）<output>{(draft.radius ?? 20) * 116}</output>
                      <input
                        type="range"
                        min="3"
                        max="32"
                        value={draft.radius ?? 20}
                        onChange={(e) => change({ ...draft, radius: e.target.valueAsNumber })}
                      />
                    </label>
                    <label>
                      道路朝向<output>{draft.rotation ?? 16}°</output>
                      <input
                        type="range"
                        min="-180"
                        max="180"
                        value={draft.rotation ?? 16}
                        onChange={(e) => change({ ...draft, rotation: e.target.valueAsNumber })}
                      />
                    </label>
                  </>
                )}
                {['城市', '村镇'].includes(draft.type) && (
                  <label>
                    <input type="checkbox" checked={district} onChange={(e) => town(e.target.checked)} />
                    生成街道和建筑
                  </label>
                )}
                {['地标', '建筑'].includes(draft.type) && (
                  <label>
                    高度（米）
                    <input
                      type="number"
                      min="1"
                      max="2000"
                      value={draft.heightM ?? 35}
                      onChange={(e) => change({ ...draft, heightM: Number(e.target.value) })}
                    />
                  </label>
                )}
                {isSite(draft.type) ? (
                  <label>
                    地点简介
                    <textarea value={bio} rows={2} onChange={(e) => describe(e.target.value)} />
                  </label>
                ) : (
                  <>
                    {!landTypes.includes(draft.type) && (
                      <label>
                        显示起点
                        <select
                          value={draft.chapter}
                          onChange={(e) => change({ ...draft, chapter: e.target.value })}
                        >
                          <option value="">始终显示</option>
                          {chapters.map((q) => (
                            <option value={q.id} key={q.id}>
                              {q.title}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <label>
                      显示层级
                      <select
                        value={scales[depth(draft.detail ?? 0)]}
                        onChange={(e) => change({ ...draft, detail: Number(e.target.value) })}
                      >
                        {scales.map((z, i) => (
                          <option key={z} value={z}>
                            {t(scaleNames[i])}
                          </option>
                        ))}
                      </select>
                    </label>
                  </>
                )}
                <div className="map-row sticky">
                  <button onClick={() => open('brush')}>取消</button>
                  <button
                    className="primary"
                    disabled={
                      draft.points.length < minimum(draft.type) ||
                      (isSite(draft.type) && !draft.label.trim()) ||
                      (['地标', '建筑'].includes(draft.type) &&
                        ((draft.heightM ?? 35) < 1 || (draft.heightM ?? 35) > 2000))
                    }
                    onClick={save}
                  >
                    <Check size={15} />
                    保存绘制
                  </button>
                </div>
              </>
            )}
            {panel === 'layers' && (
              <>
                <div className="mobile-map-history">
                  <button disabled={!history.current.back.length} onClick={() => restore('back')}>
                    <Undo2 size={15} />
                    撤销
                  </button>
                  <button disabled={!history.current.forward.length} onClick={() => restore('forward')}>
                    <Redo2 size={15} />
                    重做
                  </button>
                </div>
                <div className="map-options">
                  {(
                    [
                      ['地名', names, setNames],
                      ['建筑', build, setBuild],
                      ['经纬网', grid, setGrid],
                    ] as const
                  ).map(([label, a, f]) => (
                    <button key={label} aria-pressed={a} onClick={() => f(!a)}>
                      {t(label)}
                    </button>
                  ))}
                </div>
                <input
                  aria-label="搜索地图"
                  placeholder="搜索地点或图层"
                  value={query}
                  onChange={(e) => search(e.target.value)}
                />
                <div className="map-list">
                  {[...items]
                    .reverse()
                    .filter((q) =>
                      [kindOf(q), nameOf(q)].some((s) => s.toLowerCase().includes(query.trim().toLowerCase())),
                    )
                    .map((q) => (
                      <button
                        key={q.id}
                        onClick={() => {
                          focus(q)
                          setPanel('inspect')
                        }}
                      >
                        <CircleDot size={14} />
                        <span className="truncate">{nameOf(q)}</span>
                        <small>{t(kindOf(q))}</small>
                        <ChevronRight size={14} />
                      </button>
                    ))}
                </div>
              </>
            )}
            {panel === 'inspect' && item && (
              <>
                <h3>{nameOf(item)}</h3>
                {'x' in item && item.bio && <p>{item.bio}</p>}
                <div className="map-row">
                  <button onClick={() => focus(item)}>
                    <Crosshair size={15} />
                    定位
                  </button>
                  <button onClick={() => brush('x' in item ? item.mapKind || '地标' : item.type, item)}>
                    <Pencil size={15} />
                    编辑
                  </button>
                  {'x' in item ? (
                    <button onClick={() => edit('place', item.id)}>档案</button>
                  ) : (
                    <button
                      className="danger"
                      onClick={() => {
                        if (
                          confirm(t('删除这个地图元素？')) &&
                          persist({ paths: paths.filter((q) => q.id !== item.id) })
                        ) {
                          select('')
                          setPanel('layers')
                        }
                      }}
                    >
                      删除
                    </button>
                  )}
                </div>
                {chapters
                  .filter((q) => q.placeId === item.id || ('chapter' in item && item.chapter === q.id))
                  .map((q) => (
                    <button className="link" key={q.id} onClick={() => jump(q.id)}>
                      {q.title}
                      <ArrowUpRight size={14} />
                    </button>
                  ))}
                <button className="link" onClick={() => open('layers')}>
                  所有图层
                </button>
              </>
            )}
            {panel === 'settings' && (
              <>
                <label>
                  星球名称
                  <input value={planetName} onChange={(e) => setName(e.target.value)} />
                </label>
                <label>
                  赤道周长（公里）
                  <input
                    type="number"
                    min={100}
                    max={1000000}
                    value={km}
                    onChange={(e) => size(e.target.value)}
                  />
                </label>
                <button
                  className="primary"
                  disabled={!planetName.trim() || !(Number(km) >= 100 && Number(km) <= 1000000)}
                  onClick={() => {
                    if (persist({ planet: { name: planetName.trim(), circumference: Number(km) } })) open()
                  }}
                >
                  保存设置
                </button>
                <h4>底图</h4>
                <input
                  type="file"
                  hidden
                  ref={input}
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={async (e) => {
                    const f = e.target.files?.[0]
                    e.target.value = ''
                    if (f)
                      try {
                        const data = await readPicture(f)
                        if (persist({ base: data })) open()
                      } catch (err) {
                        notify(String(err))
                      }
                  }}
                />
                <button onClick={() => input.current?.click()}>
                  <ImagePlus size={16} />
                  导入世界底图
                </button>
                {base && <button onClick={() => persist({ base: undefined })}>移除底图</button>}
                <p>建议使用 2∶1 的展开图。底图会覆盖地形，保留手绘道路和地点。</p>
                <h4>重建星球</h4>
                <div className="map-list">
                  {(['empty', 'generate', 'sample'] as const).map((k, i) => (
                    <button key={k} onClick={() => reset(k)}>
                      {t(['空白海洋', '生成星球', '雾港示例'][i])}
                      <ChevronRight size={15} />
                    </button>
                  ))}
                </div>
              </>
            )}
            {panel === 'story' && (
              <>
                <label>
                  查看至
                  <select
                    value={cut?.id || ''}
                    onChange={(e) => {
                      time(e.target.value)
                      const q = p.places.find(
                        (a) => a.id === chapters.find((x) => x.id === e.target.value)?.placeId,
                      )
                      if (q) focus(q, Math.max(view.z, 5))
                    }}
                  >
                    {chapters.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  角色
                  <select
                    value={person}
                    onChange={(e) => {
                      follow(e.target.value)
                      showTrail(true)
                    }}
                  >
                    <option value="">全部角色</option>
                    {p.people.map((q) => (
                      <option key={q.id} value={q.id}>
                        {q.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <input type="checkbox" checked={trail} onChange={(e) => showTrail(e.target.checked)} />
                  显示行进路线
                </label>
                {currentPlace && (
                  <button onClick={() => focus(currentPlace, 12)}>
                    <MapPin size={15} />
                    {currentPlace.name}
                  </button>
                )}
                {cut && (
                  <button className="link" onClick={() => jump(cut.id)}>
                    查看原文
                    <ArrowUpRight size={14} />
                  </button>
                )}
              </>
            )}
          </div>
        </aside>
      )}
    </section>
  )
}
