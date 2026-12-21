import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eye,
  FilePlus2,
  Image as ImageIcon,
  Link2,
  PanelsTopLeft,
  Pencil,
  Plus,
  Trash2,
  TriangleAlert,
  Undo2,
} from 'lucide-react'
import { current, ensureChapter, local, put, useLibrary } from './library'
import { uid, type Chapter, type Episode, type Panel, type Project, type Sheet } from './types'
import { blankPanel, locate, panelList, placePanel, scriptText, withEpisodes, type Range } from './storyboard'
import { display } from './ChapterTools'
import { download, Icon, errorText } from './ui'
import { Saving } from './MotionUI'
import { BoardCreate, LayoutSwitch } from './BoardCreate'
import Inspector from './BoardInspector'
import './storyboard.css'
import type { BoardTarget } from './BoardLinks'

type Props = {
  target?: BoardTarget
  p: Project
  at: Chapter
  list: Chapter[]
  range?: Range
  jump: (chapter: Chapter, range: Range) => void
}
type EditProps = Pick<Props, 'p' | 'jump' | 'target'> & {
  chapter: Chapter
  selection?: Range
  selectChapter: ReactNode
}

function reference(p: Project, x: Panel, images: Map<string, string>) {
  const person = p.people.find((t) => t.id === (x.speakerId || x.cast[0]))
  const place = p.places.find((t) => t.id === x.placeId)
  const image = images.get(x.id)
  if (image) return { src: image, description: '本格参考图' }
  if (person?.avatar && x.shot !== '空镜' && x.shot !== '远景')
    return { src: person.avatar, description: person.name }
  return { src: place?.image, description: place?.name || '' }
}

function Frame({
  p,
  x,
  number,
  selected,
  images,
  choose,
  reading,
}: {
  p: Project
  x: Panel
  number: number
  selected: boolean
  images: Map<string, string>
  choose: () => void
  reading: boolean
}) {
  const { src, description } = reference(p, x, images)
  const speaker = p.people.find((t) => t.id === x.speakerId)?.name
  const content = (
    <>
      <span className={'sb-art' + (src ? '' : ' sb-no-art')}>
        {src ? <img alt={description} src={src} loading="lazy" /> : <ImageIcon size={28} strokeWidth={1.4} />}
        {!reading && (
          <span className="sb-shot">
            {number}　{x.shot}
          </span>
        )}
      </span>
      {(x.dialogue || x.action || !src) && (
        <span className="sb-caption">
          {x.dialogue && (
            <span className="sb-voice">
              {speaker && <b>{speaker}</b>}
              {x.dialogue}
            </span>
          )}
          {x.action ? (
            <span className="sb-action">{x.action}</span>
          ) : (
            !src && !x.dialogue && <span>待补充画面</span>
          )}
        </span>
      )}
    </>
  )
  return reading ? (
    <div className="sb-frame">{content}</div>
  ) : (
    <button
      aria-label={'编辑第 ' + number + ' 格'}
      className="sb-frame"
      aria-pressed={selected}
      onClick={choose}
    >
      {content}
    </button>
  )
}

function SheetView({
  p,
  sheet,
  selected,
  images,
  pick,
  reading = false,
}: {
  p: Project
  sheet: Sheet
  selected: string
  images: Map<string, string>
  pick: (id: string) => void
  reading?: boolean
}) {
  return (
    <div
      className={
        'sb-sheet' + (sheet.panels.length % 2 ? ' sb-odd' : '') + (sheet.panels.length < 3 ? ' sb-single' : '')
      }
    >
      {sheet.panels.map((x, i) => (
        <Frame
          key={x.id}
          p={p}
          x={x}
          number={i + 1}
          selected={selected === x.id}
          images={images}
          choose={() => pick(x.id)}
          reading={reading}
        />
      ))}
    </div>
  )
}

type Snapshot = Pick<Project, 'episodes' | 'panelImages'>
type Undo = { before: Snapshot; after: Snapshot; epId: string; id: string }
function ChapterBoard({ p, chapter, selection, selectChapter, jump, target }: EditProps) {
  const { saving, error } = useLibrary()
  const key = 'boards:' + JSON.stringify([p.id, chapter.id])
  const [epId, selectEp] = useState(() => target?.episode ?? local.read(key))
  const [id, setId] = useState(() => target?.panel ?? local.read(key + ':panel'))
  const [adding, create] = useState(false)
  const [reading, read] = useState(false)
  const [removing, remove] = useState<'' | 'panel' | 'episode'>('')
  const [undo, last] = useState<Undo>()
  const [warning, warn] = useState('')
  const [dragging, drag] = useState('')
  const [over, hover] = useState('')
  const list = (p.episodes ?? []).filter((e) => e.chapterId === chapter.id)
  const ep = list.find((e) => e.id === epId) ?? list[0]
  const panels = useMemo(() => (ep ? panelList(ep) : []), [ep])
  const item = panels.find((x) => x.id === id) ?? panels[0]
  const page = ep?.pages.find((pg) => pg.panels.includes(item)) ?? ep?.pages[0]
  const pageIndex = ep?.pages.indexOf(page) ?? 0
  const index = page?.panels.indexOf(item) ?? 0
  const selectedButton = useRef<HTMLButtonElement>(null)
  const images = useMemo(() => new Map(p.panelImages?.map((row) => [row.id, row.data])), [p.panelImages])
  // Only the open adaptation checks links. Nothing scans prose on a writer keystroke.
  const sources = useMemo(() => panels.flatMap((t) => (t.source ? [t.source] : [])), [panels])
  const cache = useMemo(() => new WeakMap<object, boolean>(), [chapter.text])
  const issues = useMemo(() => {
    return new Set(
      sources.filter((s) => {
        if (!cache.has(s)) cache.set(s, !locate(chapter.text, s))
        return cache.get(s)
      }),
    )
  }, [chapter.text, sources, cache])
  const making = !ep || adding
  useLayoutEffect(() => {
    if (!making && !reading && item) {
      selectedButton.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      const surface = selectedButton.current?.closest('.sb-workspace')
      const frame = surface?.querySelector<HTMLElement>('.sb-frame[aria-pressed=true]')
      if (frame?.offsetHeight) frame.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      local.write(key, ep.id)
      local.write(key + ':panel', item.id)
    }
  }, [key, ep?.id, item?.id, reading, making])
  function pick(id: string) {
    setId(id)
    remove('')
    warn('')
  }
  function show(ep: string, id = '') {
    selectEp(ep)
    pick(id)
    create(false)
    read(false)
  }
  const canUndo = undo && p.episodes === undo.after.episodes && p.panelImages === undo.after.panelImages
  function save(next: Project, reversible = false) {
    const live = current(p.id)
    if (live.episodes !== p.episodes || live.panelImages !== p.panelImages) {
      warn('分镜已有更新，请核对后重试。')
      return false
    }
    const before = { episodes: p.episodes, panelImages: p.panelImages }
    const after = { episodes: next.episodes, panelImages: next.panelImages }
    if (reversible) last({ before, after, epId: ep?.id ?? '', id: item?.id ?? '' })
    else last(undefined)
    put({ ...live, ...after })
    return true
  }
  function upsert(result: Episode, focus?: string, extra?: Project['panelImages']) {
    const all = p.episodes ?? []
    const episodes = all.some((t) => t.id === result.id)
      ? all.map((t) => (t.id === result.id ? result : t))
      : [...all, result]
    const next = focus ? withEpisodes(p, episodes) : { ...p, episodes }
    if (extra?.length) next.panelImages = [...(next.panelImages ?? []), ...extra]
    if (save(next, !!focus) && focus) show(result.id, focus)
  }
  function replace(part: Partial<Panel>) {
    upsert({
      ...ep,
      pages: ep.pages.map((pg) =>
        pg !== page ? pg : { ...pg, panels: pg.panels.map((x) => (x !== item ? x : { ...x, ...part })) },
      ),
    })
  }
  function changeReference(panelId: string, src?: string) {
    const live = current(p.id)
    if (live.episodes !== p.episodes || live.panelImages !== p.panelImages) {
      warn('读取图片时分镜发生变化，请重新选择。')
      return
    }
    const next = (p.panelImages ?? []).filter((i) => i.id !== panelId)
    if (src) next.push({ id: panelId, data: src })
    save({ ...p, panelImages: next }, true)
  }
  function insert(kind: 'duplicate' | 'panel' | 'sheet') {
    const x = kind === 'duplicate' ? { ...item, id: uid() } : blankPanel(chapter)
    const pages = [...ep.pages]
    const reference = images.get(item.id)
    if (kind === 'sheet') pages.splice(pageIndex + 1, 0, { id: uid(), panels: [x] })
    else {
      const group = page.panels.slice()
      group.splice(index + 1, 0, x)
      pages[pageIndex] = { ...page, panels: group }
    }
    upsert(
      { ...ep, pages },
      x.id,
      kind === 'duplicate' && reference ? [{ id: x.id, data: reference }] : undefined,
    )
  }
  function erase() {
    if (removing === 'episode') {
      const next = withEpisodes(
        p,
        (p.episodes ?? []).filter((e) => e !== ep),
      )
      if (save(next, true)) show('')
    } else if (removing === 'panel' && panels.length > 1) {
      const pages = ep.pages
        .map((pg) => (pg !== page ? pg : { ...pg, panels: pg.panels.filter((x) => x !== item) }))
        .filter((pg) => pg.panels.length)
      const i = panels.indexOf(item)
      upsert({ ...ep, pages }, (panels[i + 1] ?? panels[i - 1]).id)
    }
  }
  const goPage = (i: number) => pick(ep.pages[i].panels[0].id)
  function move(delta: number) {
    const other = ep.pages[pageIndex + delta]
    const dest = page.panels[index + delta] ? page : other
    if (!dest) return
    upsert(
      placePanel(ep, item.id, dest.id, dest === page ? index + delta : delta === 1 ? 0 : dest.panels.length),
      item.id,
    )
  }
  const canExport = !p.private && !!ep
  return (
    <>
      <div className="sb-toolbar">
        {selectChapter}
        {!!ep && (
          <select aria-label="选择分镜话" value={ep.id} onChange={(e) => show(e.target.value)}>
            {list.map((t, i) => (
              <option key={t.id} value={t.id}>
                第 {i + 1} 话 · {t.title || '未命名'}
              </option>
            ))}
          </select>
        )}
        {!making && (
          <Icon
            icon={Plus}
            label="新建一话"
            onClick={() => {
              create(true)
              remove('')
            }}
          />
        )}
        <div className="sb-end">
          {canUndo && (
            <Icon
              icon={Undo2}
              label="撤销分镜操作"
              onClick={() => {
                if (save({ ...p, ...undo.before })) show(undo.epId, undo.id)
              }}
            />
          )}
          {!making && (
            <>
              <button
                className="sb-preview-toggle"
                aria-pressed={reading}
                onClick={() => {
                  read(!reading)
                  remove('')
                }}
              >
                {reading ? <Pencil size={15} /> : <Eye size={16} />} {reading ? '编辑' : '预览'}
              </button>
              {canExport && (
                <Icon
                  icon={Download}
                  label="导出本话脚本"
                  onClick={() => {
                    if (current(p.id) !== p || p.private) return
                    download((ep.title || '未命名') + '-分镜.txt', scriptText(p, ep))
                  }}
                />
              )}
              {!reading && <Icon icon={Trash2} label="删除本话" onClick={() => remove('episode')} />}
            </>
          )}
          <Saving saving={saving} error={error} secret={p.private} />
        </div>
      </div>
      {(warning || error) && (
        <p role="alert" className="sb-banner">
          {error || warning}
        </p>
      )}
      {removing && (
        <div className="sb-confirm" role="alert">
          <span>
            {removing === 'panel'
              ? '删除这一格和它的参考图？'
              : '删除这一话的 ' + panels.length + ' 格和对应参考图？'}
            小说正文会保留。
          </span>
          <button className="secondary" onClick={() => remove('')}>
            取消
          </button>
          <button className="danger" onClick={erase}>
            确认删除
          </button>
        </div>
      )}
      {making ? (
        <BoardCreate
          p={p}
          chapter={chapter}
          existing={ep}
          selection={selection}
          add={upsert}
          cancel={() => create(false)}
        />
      ) : (
        <div className={'sb-workspace ' + ep.layout + (reading ? ' sb-reading' : '')}>
          {!reading && (
            <aside className="sb-outline" aria-label="分镜目录">
              <div className="sb-row">
                <b>分镜</b>
                <small>
                  {ep.pages.length} 页 · {panels.length} 格
                </small>
              </div>
              <div className="sb-thumbs">
                {ep.pages.map((pg, n) => (
                  <section key={pg.id}>
                    <span>第 {n + 1} 页</span>
                    {pg.panels.map((x, j) => {
                      const src = reference(p, x, images).src
                      const problem = x.source && issues.has(x.source)
                      return (
                        <button
                          className={'sb-thumb' + (over === x.id ? ' sb-target' : '')}
                          ref={x === item ? selectedButton : undefined}
                          onClick={() => pick(x.id)}
                          key={x.id}
                          aria-label={'第 ' + (n + 1) + ' 页第 ' + (j + 1) + ' 格'}
                          aria-pressed={x === item}
                          draggable
                          onDragStart={(e) => {
                            e.dataTransfer.setData('text/plain', x.id)
                            drag(x.id)
                          }}
                          onDragOver={(e) => {
                            if (dragging) {
                              e.preventDefault()
                              hover(x.id)
                            }
                          }}
                          onDragLeave={() => hover('')}
                          onDragEnd={() => {
                            drag('')
                            hover('')
                          }}
                          onDrop={(e) => {
                            e.preventDefault()
                            if (dragging && dragging !== x.id)
                              upsert(placePanel(ep, dragging, pg.id, j), dragging)
                            drag('')
                            hover('')
                          }}
                        >
                          {src ? (
                            <img alt="" src={src} loading="lazy" draggable={false} />
                          ) : (
                            <span className="sb-placeholder">
                              <PanelsTopLeft size={17} />
                            </span>
                          )}
                          <span>
                            <b>
                              {j + 1}　{x.shot}{' '}
                              {problem ? (
                                <TriangleAlert size={13} aria-label="出处待核对" />
                              ) : x.source ? (
                                <Link2 size={13} />
                              ) : null}
                            </b>
                            <small>{x.dialogue || x.action || '空白画格'}</small>
                          </span>
                        </button>
                      )
                    })}
                  </section>
                ))}
              </div>
              <div className="sb-outline-buttons">
                <button onClick={() => insert('sheet')}>
                  <FilePlus2 size={15} />
                  加页
                </button>
                <button onClick={() => insert('panel')}>
                  <Plus size={16} />
                  加格
                </button>
              </div>
            </aside>
          )}
          <section className="sb-stage">
            <div className="sb-row sb-paper-head">
              {reading ? (
                <h3>{ep.title || '未命名分镜'}</h3>
              ) : (
                <input
                  aria-label="本话标题"
                  placeholder="未命名分镜"
                  value={ep.title}
                  onChange={(e) => upsert({ ...ep, title: e.target.value })}
                />
              )}
              <LayoutSwitch layout={ep.layout} select={(layout) => upsert({ ...ep, layout })} />
            </div>
            {selection && !reading && (
              <div className="sb-selection">
                <span>已选「{chapter.text.slice(selection.from, selection.to)}」</span>
                <button
                  className="flat"
                  onClick={() => {
                    create(true)
                    remove('')
                  }}
                >
                  从选段拆格
                </button>
              </div>
            )}
            <div className="sb-pages" key={reading ? 'read' : page.id}>
              {(reading ? ep.pages : [page]).map((sheet, i) => (
                <section key={sheet.id} className="sb-paper">
                  {reading && ep.layout === 'pages' && <small>第 {i + 1} 页</small>}
                  <SheetView
                    p={p}
                    sheet={sheet}
                    selected={item.id}
                    images={images}
                    pick={pick}
                    reading={reading}
                  />
                </section>
              ))}
            </div>
            {!reading && (
              <div className="sb-foot">
                <div className="sb-pager">
                  <Icon
                    icon={ChevronLeft}
                    label="上一页"
                    disabled={!pageIndex}
                    onClick={() => goPage(pageIndex - 1)}
                  />
                  <span>
                    {pageIndex + 1} / {ep.pages.length}
                  </span>
                  <Icon
                    icon={ChevronRight}
                    label="下一页"
                    disabled={pageIndex + 1 === ep.pages.length}
                    onClick={() => goPage(pageIndex + 1)}
                  />
                </div>
                <div className="sb-order">
                  <Icon
                    icon={ArrowUp}
                    label="画格上移"
                    disabled={item === panels[0]}
                    onClick={() => move(-1)}
                  />
                  <Icon
                    icon={ArrowDown}
                    label="画格下移"
                    disabled={item === panels.at(-1)}
                    onClick={() => move(1)}
                  />
                  <Icon icon={Copy} label="复制画格" onClick={() => insert('duplicate')} />
                  <Icon
                    icon={Trash2}
                    label="删除画格"
                    disabled={panels.length === 1}
                    onClick={() => remove('panel')}
                  />
                </div>
              </div>
            )}
          </section>
          {!reading && (
            <Inspector
              review={!!target?.panel && target?.panel === item.id}
              p={p}
              chapter={chapter}
              panel={item}
              image={images.get(item.id)}
              selection={selection}
              update={replace}
              setImage={changeReference}
              jump={jump}
            />
          )}
        </div>
      )}
    </>
  )
}

export default function Storyboard({ p, at, list, range, jump, target }: Props) {
  const [chosen, select] = useState(at.id)
  const [error, fail] = useState('')
  const chapter = list.find((c) => c.id === chosen) ?? at
  useEffect(() => {
    if (!chapter.deferred) return
    let active = true
    void ensureChapter(p.id, chapter.id).catch((e) => {
      if (active) fail(errorText(e))
    })
    return () => {
      active = false
    }
  }, [p.id, chapter.id, chapter.deferred])
  const counts = new Map<string, number>()
  for (const e of p.episodes ?? []) counts.set(e.chapterId, (counts.get(e.chapterId) ?? 0) + 1)
  const selectChapter = (
    <div className="sb-book">
      <BookOpen size={16} />
      <select
        aria-label="分镜来源章"
        value={chapter.id}
        onChange={(e) => {
          fail('')
          select(e.target.value)
        }}
      >
        {list.map((ch, i) => (
          <option value={ch.id} key={ch.id}>
            {display(ch, i)}
            {counts.has(ch.id) ? ' · ' + counts.get(ch.id) + ' 话' : ''}
          </option>
        ))}
      </select>
    </div>
  )
  if (chapter.deferred)
    return (
      <div className="sb-loading">
        {selectChapter}
        <p role="status">{error || '正在读取本章…'}</p>
      </div>
    )
  const selection =
    at === chapter && range && range.from < range.to && range.to <= at.text.length ? range : undefined
  return (
    <ChapterBoard
      target={chapter.id === at.id ? target : undefined}
      key={chapter.id}
      p={p}
      chapter={chapter}
      selection={selection}
      selectChapter={selectChapter}
      jump={jump}
    />
  )
}
