import { nameInitial } from './Initial'
import { useState, useRef, type PointerEvent } from 'react'
import { Maximize2, Minus, Plus, ArrowUpRight } from 'lucide-react'
import { ordered } from './story'
import type { AtlasData } from './studioModel'
import type { Surface } from './Studio'
type Pt = number[]
const clamp = (v: number, hi: number) => Math.max(0, Math.min(v, hi))
export function Landscape({ p, at, atlas, update, jump, edit }: Surface) {
  const chapters = p.chapters.filter((c) => !c.deleted && c.bookId === at?.bookId)
  const [index, time] = useState(Math.max(chapters.indexOf(at!), 0)),
    cut = chapters[index]
  const [person, center] = useState(at?.people[0] ?? p.people[0]?.id ?? '')
  const [zoom, scale] = useState(1),
    [shift, pan] = useState([0, 0])
  const [filter, group] = useState('全部'),
    [rings, expand] = useState(false),
    [secrets, reveal] = useState(false)
  const [selected, edge] = useState('')
  const [pin, move] = useState<{ id: string; x: number; y: number }>()
  const handle = useRef<{ id: string; x: number; y: number; start: Pt; node: string } | null>(null)
  const svg = useRef<SVGSVGElement>(null)
  const linked = p.relations.filter((r) => !r.chapterId || ordered(p, cut, r.chapterId) === true)
  const meta = (id: string) =>
    atlas.links.find((x) => x.id === id) ?? { id, group: '普通', directed: false, secret: false }
  const family = /父|母|兄|姐|弟|妹|配偶|夫|妻|子女|家族|继承|祖|血缘/
  const rels = linked.filter(
    (r) =>
      (secrets || !meta(r.id).secret) &&
      (filter === '全部' || (filter === '家谱' && family.test(r.label)) || meta(r.id).group === filter),
  )
  const neighbors = new Set(rels.flatMap((r) => (r.a === person || r.b === person ? [r.a, r.b] : [])))
  const links = rels.filter(
    (r) => r.a === person || r.b === person || (rings && (neighbors.has(r.a) || neighbors.has(r.b))),
  )
  const chosen = links.find((r) => r.id === selected) ?? links[0]
  const visible = new Set([person, ...links.flatMap((r) => [r.a, r.b])])
  const nodes = p.people
    .filter((q) => visible.has(q.id))
    .sort((a, b) => Number(b.id === person) - Number(a.id === person))
    .map((q, i) => {
      const a = ((i - 1) * Math.PI * 2) / Math.max(1, visible.size - 1)
      const loc = pin?.id === q.id ? pin : atlas.pins.find((t) => t.id === q.id)
      return {
        ...q,
        x: loc?.x ?? (i ? 400 + Math.cos(a) * 252 : 400),
        y: loc?.y ?? (i ? 219 + Math.sin(a) * 159 : 225),
      }
    })
  const id = person || ''
  const xy = (e: PointerEvent<SVGSVGElement>) => {
    const q = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.current!.getScreenCTM()!.inverse())
    return [Math.round(q.x), Math.round(q.y)]
  }
  const coords = (x: number, y: number) => [
    clamp((x - 400 - shift[0]) / zoom + 400, 800),
    clamp((y - 235 - shift[1]) / zoom + 235, 470),
  ]
  function down(e: PointerEvent<SVGSVGElement>) {
    const [x, y] = xy(e)
    const node = (e.target as Element).closest('[data-node]')?.getAttribute('data-node') || ''
    const road = (e.target as Element).closest('[data-edge]')?.getAttribute('data-edge')
    if (road) {
      edge(road)
      return
    }
    handle.current = { id: String(e.pointerId), x, y, start: shift, node }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  function drag(e: PointerEvent<SVGSVGElement>) {
    const h = handle.current
    if (!h || h.id !== String(e.pointerId)) return
    const [x, y] = xy(e),
      [a, b] = coords(x, y)
    if (h.node) {
      if (Math.hypot(x - h.x, y - h.y) > 3) move({ id: h.node, x: a, y: b })
    } else pan([h.start[0] + x - h.x, h.start[1] + y - h.y])
  }
  function up() {
    const h = handle.current
    handle.current = null
    if (pin) {
      update({ pins: [...atlas.pins.filter((o) => o.id !== pin.id), pin] })
      move(undefined)
    } else if (h?.node) center(h.node)
  }
  const link = chosen && meta(chosen.id)
  function setLink(patch: Partial<AtlasData['links'][number]>) {
    if (link) update({ links: [...atlas.links.filter((o) => o.id !== link.id), { ...link, ...patch }] })
  }
  return (
    <div className="sp-land">
      <div className="sp-head">
        <div>
          <h2>人物脉络</h2>
          <small>拖动人物调整位置 · 点击切换中心</small>
        </div>
        <div className="sp-wrap">
          <button aria-pressed={rings} onClick={() => expand(!rings)}>
            二层关系
          </button>
          <button aria-pressed={secrets} onClick={() => reveal(!secrets)}>
            秘密关系
          </button>
          <button className="primary" onClick={() => (p.people.length > 1 ? edit('relation') : edit('person'))}>
            <Plus size={14} />
            {p.people.length > 1 ? '新建关系' : '新建角色'}
          </button>
        </div>
      </div>
      <div className="sp-scene">
        <section className="sp-view">
          <svg
            className="sp-canvas is-network"
            ref={svg}
            role="img"
            aria-label="关系画布"
            viewBox="0 0 800 470"
            onPointerDown={down}
            onPointerMove={drag}
            onPointerUp={up}
            onPointerCancel={() => {
              handle.current = null
              move(undefined)
            }}
          >
            <defs>
              <pattern id="sp-grid" width="40" height="40" patternUnits="userSpaceOnUse">
                <path d="M40 0H0V40" fill="none" stroke="currentColor" strokeOpacity=".08" />
              </pattern>
              <marker id="sp-arr" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto">
                <path d="M0 0L6 3L0 6Z" fill="var(--accent)" />
              </marker>
            </defs>
            <g
              transform={
                'translate(' +
                (400 + shift[0]) +
                ' ' +
                (235 + shift[1]) +
                ') scale(' +
                zoom +
                ') translate(-400 -235)'
              }
            >
              <rect x="-3000" y="-3000" width="6800" height="6470" fill="var(--panel)" />
              <rect x="-3000" y="-3000" width="6800" height="6470" fill="url(#sp-grid)" />
              {links.map((r, i) => {
                const a = nodes.find((n) => n.id === r.a),
                  b = nodes.find((n) => n.id === r.b)
                if (!a || !b) return null
                const length = Math.hypot(a.x - b.x, a.y - b.y) || 1
                const t = 39 / length
                const x = (a.x + b.x) / 2,
                  y = (a.y + b.y) / 2 + (i % 2 ? 1 : -1) * 5
                return (
                  <g key={r.id} data-edge={r.id}>
                    <line
                      x1={a.x}
                      y1={a.y}
                      x2={b.x + (a.x - b.x) * t}
                      y2={b.y + (a.y - b.y) * t}
                      stroke="var(--accent)"
                      strokeOpacity={chosen === r ? 1 : 0.4}
                      strokeWidth={2}
                      strokeDasharray={meta(r.id).secret ? '6 5' : undefined}
                      markerEnd={meta(r.id).directed ? 'url(#sp-arr)' : undefined}
                    />
                    <rect
                      x={x - 49}
                      y={y - 15}
                      width="98"
                      height="30"
                      rx="15"
                      fill={chosen === r ? 'var(--tint)' : 'var(--paper)'}
                      stroke="var(--line)"
                    />
                    <text x={x} y={y + 5}>
                      {r.label.slice(0, 7)}
                    </text>
                  </g>
                )
              })}
              {nodes.map((n, i) => (
                <g key={n.id} data-node={n.id} transform={'translate(' + n.x + ' ' + n.y + ')'}>
                  <circle
                    r="37"
                    fill="var(--paper)"
                    stroke={n.id === id ? 'var(--accent)' : 'var(--line)'}
                    strokeWidth="3"
                  />
                  <clipPath id={'oc-face' + i}>
                    <circle r="32" />
                  </clipPath>
                  {n.avatar ? (
                    <image
                      x="-32"
                      y="-32"
                      width="64"
                      height="64"
                      href={n.avatar}
                      preserveAspectRatio="xMidYMid slice"
                      clipPath={'url(#oc-face' + i + ')'}
                    />
                  ) : (
                    <text y="6">{nameInitial(n.name)}</text>
                  )}
                  <text y="60">{n.name.slice(0, 10)}</text>
                </g>
              ))}
            </g>
          </svg>
          <div className="sp-map-controls">
            <button aria-label="缩小" onClick={() => scale(Math.max(0.6, zoom - 0.2))}>
              <Minus size={16} />
            </button>
            <button
              aria-label="重置视图"
              onClick={() => {
                scale(1)
                pan([0, 0])
              }}
            >
              <Maximize2 size={15} /> {Math.round(zoom * 100)}%
            </button>
            <button aria-label="放大" onClick={() => scale(Math.min(4, zoom + 0.2))}>
              <Plus size={16} />
            </button>
          </div>
          <div className="sp-timeline">
            <label>
              <span>
                故事进度　<b>{cut?.title || '世界概览'}</b>
              </span>
              <input
                type="range"
                min={0}
                max={Math.max(0, chapters.length - 1)}
                value={index}
                disabled={!chapters.length}
                onChange={(e) => time(+e.target.value)}
              />
            </label>
            {cut && (
              <button className="flat" onClick={() => jump(cut.id)}>
                查看原文
                <ArrowUpRight size={14} />
              </button>
            )}
          </div>
        </section>
        <section className="sp-inspect">
          <label>
            关系中心
            <select value={person} onChange={(e) => center(e.target.value)}>
              <option value="">无</option>
              {p.people.map((q) => (
                <option key={q.id} value={q.id}>
                  {q.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            关系分组
            <select value={filter} onChange={(e) => group(e.target.value)}>
              {[...new Set(['全部', '家谱', '普通', '阵营', ...atlas.links.map((o) => o.group)])].map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </label>
          {links.map((r) => (
            <button className="sp-row" key={r.id} aria-pressed={r === chosen} onClick={() => edge(r.id)}>
              {[r.a, r.b]
                .map((id) => p.people.find((q) => q.id === id)?.name)
                .join(meta(r.id).directed ? ' → ' : ' · ')}
              <small>{r.label}</small>
            </button>
          ))}
          {!links.length && <p className="hint">此时点没有匹配的关系。可在世界观中添加关系。</p>}
          {chosen && link && (
            <>
              <label>
                分组名
                <input
                  key={link.id}
                  defaultValue={link.group}
                  onBlur={(e) => setLink({ group: e.target.value.trim() || '普通' })}
                />
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={link.directed}
                  onChange={(e) => setLink({ directed: e.target.checked })}
                />
                单向关系
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={link.secret}
                  onChange={(e) => {
                    reveal(true)
                    setLink({ secret: e.target.checked })
                  }}
                />
                秘密关系
              </label>
            </>
          )}
          {chosen && (
            <button className="secondary" onClick={() => edit('relation', chosen.id)}>
              编辑关系
            </button>
          )}
          <button className="secondary" onClick={() => update({ pins: [] })}>
            重置人物布局
          </button>
        </section>
      </div>
    </div>
  )
}
