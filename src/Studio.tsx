import { useEffect, useRef, useState, useMemo, Fragment } from 'react'
import {
  Map,
  Globe2,
  MapPin,
  Bookmark,
  Route,
  ChevronDown,
  Waves,
  Download,
  MonitorDown,
  Network,
  BookOpenText,
  Sunset,
  ScanText,
  Cloud,
  Users,
  Languages,
  Plus,
  Trash2,
  ArrowUpRight,
} from 'lucide-react'
import { type Chapter, type Project, uid } from './types'
import { local, put, current } from './library'
import type { Go } from './Shelf'
import type { Range } from './storyboard'
import { type AtlasData, atlasOf, addIdea, type Idea } from './studioModel'
import { Landscape } from './Landscape'
import { Sandbox, Companion } from './Sandbox'
import { Account } from './Account'
import Planet from './Planet'
import Atlas from './Atlas'
import type { Tab } from './navigation'
import { SearchField } from './SearchField'
import { Language } from './Language'
import './studioSpace.css'
import { t } from './i18n'

export type Space = {
  p: Project
  at?: Chapter
  go: Go
  jump: (id: string, quote?: string) => void
  range?: Range
  edit: (kind: 'person' | 'place' | 'relation' | 'event' | 'clue', id?: string) => void
  tab: Tab
  navigate: (tab: Tab, spot?: string) => void
  library: () => void
  settings: (name: 'motion' | 'files') => void
  locate?: string
}
export type Surface = Space & {
  atlas: AtlasData
  update: (patch: Partial<AtlasData>) => void
  notify: (s: string) => void
}
const world = [
  ['map', '世界地图', Map, '地理'],
  ['place', '地点', MapPin, ''],
  ['person', '角色', Users, '人物与设定'],
  ['relation', '人物脉络', Network, ''],
  ['lore', '设定集', BookOpenText, ''],
  ['timeline', '时间线', Route, '剧情'],
  ['clue', '伏笔', Bookmark, ''],
  ['day', '日常模拟', Sunset, ''],
  ['read', '剧情助手', ScanText, ''],
] as const
const account = [
  ['cloud', '账号与同步', Cloud, '偏好设置'],
  ['lang', '界面语言', Languages, ''],
] as const
export default function Studio(props: Space) {
  const { p, at, jump, tab, navigate, library, settings, edit } = props
  const preferences = tab === 'cloud' || tab === 'lang',
    tabs = preferences ? account : world
  const [note, show] = useState('')
  const body = useRef<HTMLDivElement>(null)
  const timer = useRef(0)
  const notify = (s: string) => {
    clearTimeout(timer.current)
    show(s)
    timer.current = window.setTimeout(() => show(''), 5000)
  }
  const atlas = useMemo(() => atlasOf(p), [p])
  const surface = {
    ...props,
    atlas,
    notify,
    update: (patch: Partial<AtlasData>) => {
      if (current(p.id) !== p) {
        notify('项目已变化，请重试')
        return
      }
      put({ ...p, atlas: { ...atlas, ...patch } })
    },
  }
  const [ideas, set] = useState<Idea[]>(() => {
    try {
      const list = JSON.parse(local.read('ideas:' + p.id, '[]'))
      if (Array.isArray(list))
        return list.filter(
          (item) =>
            item &&
            typeof item.original === 'string' &&
            typeof item.source === 'string' &&
            typeof item.id === 'string',
        )
    } catch {
      /* Keep the original entry until the user saves. */
    }
    return []
  })
  function change(rows: Idea[]) {
    const key = 'ideas:' + p.id
    local.write(key, JSON.stringify(rows))
    if (local.read(key) !== JSON.stringify(rows)) {
      notify('空间不足，未能保存灵感')
      return false
    }
    set(rows)
    return true
  }
  const save = (text: string, from: string) => {
    if (change(addIdea(ideas, text, from))) notify('已放入日常模拟的灵感箱')
  }
  useEffect(() => {
    body.current?.scrollTo(0, 0)
    // Deep links and Back may land beyond the visible part of the compact tab strip.
    const active = body.current?.parentElement?.querySelector<HTMLElement>('.sp-nav [aria-current="page"]')
    active?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [tab])
  useEffect(() => () => clearTimeout(timer.current), [])
  return (
    <main className="space-body">
      <aside className="sp-nav">
        <button className="sp-name" onClick={library} title={p.name}>
          {p.cover ? <img src={p.cover} alt="" /> : <Globe2 size={19} />}
          <b className="truncate">{p.name}</b>
          <ChevronDown size={14} />
        </button>
        {tabs.map(([key, label, I, group]) => (
          <Fragment key={key}>
            {group && <h3>{t(group)}</h3>}
            <button
              aria-pressed={tab === key}
              aria-current={tab === key ? 'page' : undefined}
              onClick={() => {
                navigate(key)
                show('')
              }}
            >
              <I size={17} />
              {t(label)}
              {key === 'day' && ideas.length > 0 && <small>{ideas.length}</small>}
            </button>
          </Fragment>
        ))}
        {preferences && (
          <>
            {!document.documentElement.dataset.native && (
              <a className="download-nav" href="/download/" target="_blank" rel="noopener">
                <MonitorDown size={17} />
                下载应用
                <ArrowUpRight size={14} />
              </a>
            )}
            <button onClick={() => settings('motion')}>
              <Waves size={17} />
              动效与输入
            </button>
            <button onClick={() => settings('files')}>
              <Download size={17} />
              导入与备份
            </button>
          </>
        )}
      </aside>
      <div className={'sp-main ' + (tab === 'map' ? 'map-pane' : 'page-' + tab)} ref={body}>
        {tab === 'map' && <Planet {...surface} />}
        {tab === 'relation' && <Landscape {...surface} />}
        {(tab === 'person' || tab === 'place' || tab === 'timeline' || tab === 'clue') && (
          <Atlas
            key={tab}
            initialTab={tab === 'timeline' ? undefined : tab}
            p={p}
            at={at}
            mode={tab === 'timeline' ? 'timeline' : 'world'}
            edit={edit}
            jump={jump}
            library={library}
            locate={(id) => navigate('map', id)}
          />
        )}
        {tab === 'lore' && <Lore {...surface} />}
        {tab === 'day' && <Sandbox {...surface} save={save} ideas={ideas} change={change} />}
        {tab === 'read' && <Companion {...surface} save={save} />}
        {tab === 'lang' && <Language {...surface} />}
        {tab === 'cloud' && <Account {...surface} />}
      </div>
      {note && (
        <button role="status" className="sp-toast" onClick={() => show('')}>
          {t(note)}
        </button>
      )}
    </main>
  )
}
const types = [
  '世界规则',
  '星系',
  '星球',
  '历法',
  '时区',
  '国家',
  '文明',
  '组织',
  '阵营',
  '种族',
  '语言',
  '宗教',
  '经济',
  '科技',
  '魔法',
  '物种',
  '历史',
  '建筑',
  '房间',
  '技能',
  '物品',
  '灵感草稿',
  '授权记录',
]
function Lore({ p, at, atlas, update, jump }: Surface) {
  const [term, search] = useState('')
  const [key, choose] = useState(atlas.entries[0]?.id ?? '')
  const entry = atlas.entries.find((e) => e.id === key)
  const [edit, start] = useState(!entry)
  const all = [
    ...p.people,
    ...p.places,
    ...atlas.entries,
    ...p.chapters.filter((c) => !c.deleted).map((c) => ({ id: c.id, name: c.title })),
  ]
  const [linked, refs] = useState<string[]>([])
  const [filter, find] = useState('')
  const matches = atlas.entries.filter((e) => [e.name, e.body, e.kind].some((t) => t.includes(term)))
  function pick(id: string) {
    choose(id)
    start(false)
  }
  return (
    <div className="sp-panel">
      <div className="sp-head">
        <div>
          <h2>世界设定集</h2>
          <small>{atlas.entries.length} 个条目 · 名称更改后仍保留关联</small>
        </div>
        <button
          className="primary"
          onClick={() => {
            choose('')
            refs([])
            start(true)
          }}
        >
          <Plus size={15} />
          新增条目
        </button>
      </div>
      <div className="sp-two lore-browser">
        <section>
          <SearchField
            placeholder="搜索名称、分类与内容"
            clearLabel="清除搜索"
            value={term}
            onChange={search}
          />
          {matches.map((e) => (
            <button key={e.id} className="sp-row" aria-pressed={key === e.id} onClick={() => pick(e.id)}>
              <b>{e.name}</b>
              <small>{e.kind}</small>
            </button>
          ))}
          {!matches.length && <p className="hint">没有匹配的条目。</p>}
        </section>
        {edit ? (
          <form
            key={key}
            onSubmit={(e) => {
              e.preventDefault()
              const data = new FormData(e.currentTarget),
                x = {
                  ...entry,
                  id: entry?.id || uid(),
                  kind: String(data.get('kind')),
                  name: String(data.get('name')).trim(),
                  body: String(data.get('body')),
                  refs: linked,
                }
              if (!x.name) return
              update({ entries: [x, ...atlas.entries.filter((a) => a.id !== x.id)] })
              pick(x.id)
            }}
          >
            <div className="sp-pair">
              <label>
                类别
                <select name="kind" defaultValue={entry?.kind}>
                  {[...new Set([...types, ...atlas.entries.map((e) => e.kind)])].map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </label>
              <label>
                条目名
                <input name="name" defaultValue={entry?.name} required maxLength={160} />
              </label>
            </div>
            <label>
              设定内容
              <textarea
                name="body"
                rows={6}
                defaultValue={entry?.body}
                placeholder="例如历法起点、地貌或规则生效的条件"
              />
            </label>
            <label>
              关联人物、地点、章节或设定
              <input placeholder="筛选关联对象" value={filter} onChange={(e) => find(e.target.value)} />
            </label>
            <div className="sp-wrap sp-scroll">
              {all
                .filter((x) => x.id !== key && x.name.includes(filter))
                .map((o) => (
                  <button
                    type="button"
                    key={o.id}
                    aria-pressed={linked.includes(o.id)}
                    onClick={() =>
                      refs(linked.includes(o.id) ? linked.filter((t) => t !== o.id) : [...linked, o.id])
                    }
                  >
                    {o.name || '无标题'}
                  </button>
                ))}
            </div>
            <div className="sp-wrap">
              <button className="primary">保存条目</button>
              {at && (
                <button type="button" onClick={() => refs([...new Set([...linked, at.id])])}>
                  关联本章
                </button>
              )}
              {entry && (
                <button type="button" onClick={() => start(false)}>
                  取消
                </button>
              )}
            </div>
          </form>
        ) : entry ? (
          <section>
            <div className="sp-head">
              <div>
                <small>{entry.kind}</small>
                <h2>{entry.name}</h2>
              </div>
              <button
                className="secondary"
                onClick={() => {
                  refs(entry.refs)
                  start(true)
                }}
              >
                编辑
              </button>
            </div>
            <p className="sp-pre">{entry.body}</p>
            {entry.picture && <img alt={entry.name} src={entry.picture} />}
            {entry.origin && (
              <blockquote>
                来源 {entry.origin}
                <br />
                {entry.terms}
              </blockquote>
            )}
            <div className="sp-wrap">
              {[
                ...new Set([
                  ...entry.refs,
                  ...atlas.entries.filter((e) => e.refs.includes(entry.id)).map((e) => e.id),
                ]),
              ].map((id) => (
                <button
                  disabled={!p.chapters.some((c) => c.id === id) && !atlas.entries.some((e) => e.id === id)}
                  key={id}
                  onClick={() => (atlas.entries.some((e) => e.id === id) ? pick(id) : jump(id))}
                >
                  {all.find((e) => e.id === id)?.name || '已移除'}
                  <ArrowUpRight size={13} />
                </button>
              ))}
            </div>
            <button
              className="flat"
              onClick={() => {
                if (confirm('删除条目并解除对应关联？')) {
                  update({
                    entries: atlas.entries
                      .filter((e) => e !== entry)
                      .map((e) => ({ ...e, refs: e.refs.filter((id) => id !== key) })),
                  })
                  pick('')
                }
              }}
            >
              <Trash2 size={14} />
              删除条目
            </button>
          </section>
        ) : null}
      </div>
    </div>
  )
}
