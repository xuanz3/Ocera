import { t as uiText } from './i18n'
import { useState } from 'react'
import { SearchField } from './SearchField'
import {
  ArrowDownWideNarrow,
  ArrowUpRight,
  BookOpen,
  Bookmark,
  Eye,
  EyeOff,
  MapPin,
  Pencil,
  Plus,
  History,
  ChevronDown,
  Sparkle,
  UserRound,
  UsersRound,
} from 'lucide-react'
import { facts, ordered, quoteState, serial } from './story'
import StoryReplay from './StoryReplay'
import { canSeeEvent } from './perspective'
import type { Project, Chapter, Person } from './types'
import './atlas.css'

type Category = 'person' | 'place' | 'clue'
type AtlasProps = {
  initialTab?: Category
  p: Project
  at?: Chapter
  mode: 'world' | 'timeline'
  locate: (id: string) => void
  jump: (chapterId: string, quote?: string) => void
  edit: (kind: Category | 'event', id?: string) => void
  library: () => void
}

const categories = [
  { id: 'person', name: '角色', icon: UsersRound },
  { id: 'place', name: '地点', icon: MapPin },

  { id: 'clue', name: '伏笔', icon: Bookmark },
] as const

function Portrait({ person }: { person: Person }) {
  return (
    <span className="oa-portrait">
      {person.avatar ? <img src={person.avatar} alt="" /> : Array.from(person.name.trim())[0] || <UserRound />}
    </span>
  )
}

export default function Atlas({ p, at, mode, locate, edit, jump, library, initialTab }: AtlasProps) {
  const tab = initialTab ?? 'person'
  const [search, setSearch] = useState('')
  const [book, setBook] = useState('')
  const [all, showAll] = useState(false)
  const [order, setOrder] = useState('story')
  const [checkOnly, setCheckOnly] = useState(false)
  const [replay, showReplay] = useState(false)
  const [clueFilter, setClueFilter] = useState('')
  const timeline = mode === 'timeline'
  const selected = categories.find((item) => item.id === tab)!
  const limit = all ? undefined : at
  const chapters = p.chapters.filter((c) => !c.deleted)
  const chapterById = new Map(chapters.map((c) => [c.id, c]))
  const bookById = new Map(p.books.map((b) => [b.id, b.title]))
  const personById = new Map(p.people.map((person) => [person.id, person]))
  const query = search.trim().toLocaleLowerCase()
  const match = (...parts: (string | undefined)[]) =>
    !query || parts.some((value) => value?.toLocaleLowerCase().includes(query))
  const chapterOrder = new Map<string, number>()
  const numbers = new Map<string, number>()
  const counts = new Map<string, number>()
  chapters.forEach((c, i) => {
    chapterOrder.set(c.id, i)
    const n = (counts.get(c.bookId) ?? 0) + 1
    counts.set(c.bookId, n)
    numbers.set(c.id, n)
  })
  const title = (c: Chapter) =>
    /^(第[^ ]{1,8}[章回节]|序$)/u.test(c.title)
      ? c.title
      : '第' + serial(numbers.get(c.id) ?? 1) + '章' + (c.title ? ' ' + c.title : '')
  const chapterSource = (id?: string, quote?: string) => {
    if (!id) return null
    const c = chapterById.get(id)
    return c ? (
      <button
        className="oa-source"
        title={bookById.get(c.bookId) + ' · ' + title(c)}
        onClick={() => jump(id, quote)}
      >
        <BookOpen size={13} />
        <span>
          {p.books.length > 1 && bookById.get(c.bookId) + ' · '}
          {title(c)}
        </span>
        <ArrowUpRight size={13} />
      </button>
    ) : (
      <span className="oa-alert">来源章节待核对</span>
    )
  }
  const chapterLinks = (test: (c: Chapter) => boolean) => {
    const linked = chapters.filter((c) => test(c) && ordered(p, limit, c.id))
    if (!linked.length) {
      return (
        <div className="oa-chapter-links">
          <span className="oa-unlinked">
            <BookOpen size={14} />
            暂无关联章节
          </span>
        </div>
      )
    }
    return (
      <div className="oa-chapter-links">
        {chapterSource(linked[0].id)}
        {linked.length > 1 && (
          <details>
            <summary aria-label={uiText('其余关联章节') + ' · ' + (linked.length - 1)}>
              +{linked.length - 1} <ChevronDown size={14} />
            </summary>
            <div className="oa-more-links">
              {linked.slice(1).map((c) => (
                <div key={c.id}>{chapterSource(c.id)}</div>
              ))}
            </div>
          </details>
        )}
      </div>
    )
  }
  const visible = (id?: string) => !id || !chapterById.has(id) || ordered(p, limit, id) === true
  const unresolved = (id: string, quote: string) => (!chapterById.has(id) && !!id) || !!quoteState(p, id, quote)
  const people = p.people.filter(
    (c) => match(c.name, c.aliases, c.role, c.bio) || c.profile?.some((f) => match(f.group, f.label, f.value)),
  )
  const places = p.places.filter((c) => match(c.name, c.bio))
  const clues = p.clues.filter((c) => visible(c.chapterId) && match(c.title, c.note, c.quote))
  const lists = { person: people, place: places, clue: clues }
  const resolved = (id?: string) => !!id && chapterById.has(id) && visible(id)
  const shownClues = clues.filter(
    (c) => !clueFilter || (clueFilter === 'open' ? !resolved(c.resolvedId) : resolved(c.resolvedId)),
  )
  const events = timeline
    ? p.events
        .map((e) => {
          const source = chapterById.get(e.chapterId)
          const day = e.time ?? source?.day
          const person = personById.get(e.personId)
          const known = ordered(p, limit, e.chapterId, e.time)
          const review = unresolved(e.chapterId, e.quote)
          const rank = chapterOrder.get(e.chapterId) ?? Infinity
          return { e, source, day, person, known, review, rank }
        })
        .filter(
          ({ e, source, person, known, review, day }) =>
            (!book || source?.bookId === book) &&
            (!checkOnly || review) &&
            (!limit || known === true || (!source && day == null)) &&
            match(
              e.title,
              e.value,
              e.field,
              e.quote,
              person?.name,
              source?.title,
              source?.time,
              bookById.get(source?.bookId ?? ''),
            ),
        )
        .sort((a, b) => {
          if (order === 'story') return (a.day ?? Infinity) - (b.day ?? Infinity) || a.rank - b.rank
          const rank = (id?: string) => (id ? p.books.findIndex((b) => b.id === id) : Infinity)
          return rank(a.source?.bookId) - rank(b.source?.bookId) || a.rank - b.rank
        })
    : []
  const kind = timeline ? 'event' : tab
  const addLabel = uiText('新建' + (timeline ? '事件' : selected.name))
  const count = timeline ? events.length : tab === 'clue' ? shownClues.length : lists[tab].length
  const empty = !count
  const needsChapter = tab === 'clue' && !chapters.length && !timeline
  const filtered = !!query || (timeline ? !!book || checkOnly : tab === 'clue' && !!clueFilter)
  const reset = () => {
    setSearch('')
    setCheckOnly(false)
    setBook('')
    setClueFilter('')
  }
  const create = () => (needsChapter ? library() : edit(kind))

  return (
    <>
      {replay && <StoryReplay p={p} at={at} close={() => showReplay(false)} jump={jump} />}
      <section className="oa-root">
        <div className="oa-page">
          <header className="oa-header">
            <div className="oa-headline">
              <h1>{timeline ? '时间线' : uiText(selected.name)}</h1>
              <span className="oa-count">{count}</span>
            </div>
            <div className="oa-actions">
              {timeline && (
                <button
                  onClick={() => showReplay(true)}
                  className="oa-replay secondary"
                  title="历史回放"
                  aria-label="历史回放"
                >
                  <History size={16} />
                  <span>历史回放</span>
                </button>
              )}
              <button className="oa-add primary" onClick={create}>
                <Plus size={16} />
                {needsChapter ? '打开书架' : addLabel}
              </button>
            </div>
          </header>
          <div className="oa-tools">
            <SearchField
              className="oa-search"
              value={search}
              onChange={setSearch}
              clearLabel="清除搜索"
              placeholder={timeline ? '搜索事件、人物或章节' : '搜索世界资料'}
              aria-label={timeline ? '搜索事件' : '搜索世界资料'}
            />
            {timeline && (
              <div className="oa-filters">
                <div className="oa-sort">
                  <ArrowDownWideNarrow size={16} aria-hidden />
                  <select value={order} aria-label="时间线排序" onChange={(e) => setOrder(e.target.value)}>
                    <option value="story">世界时间</option>
                    <option value="book">章节顺序</option>
                  </select>
                </div>
                {p.books.length > 0 && (
                  <select value={book} aria-label="按作品筛选" onChange={(e) => setBook(e.target.value)}>
                    <option value="">全部作品</option>
                    {p.books.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.title}
                      </option>
                    ))}
                  </select>
                )}
                <button aria-pressed={checkOnly} onClick={() => setCheckOnly(!checkOnly)}>
                  出处待核对
                </button>
              </div>
            )}
            {!timeline && tab === 'clue' && (
              <div className="oa-filters">
                <select
                  value={clueFilter}
                  aria-label="筛选伏笔"
                  onChange={(e) => setClueFilter(e.target.value)}
                >
                  <option value="">全部伏笔</option>
                  <option value="open">待回收</option>
                  <option value="done">已回收</option>
                </select>
              </div>
            )}
            <div className="oa-scope">
              {p.branch && (
                <span className="truncate" title={p.branch.name}>
                  {p.branch.name}
                </span>
              )}
              {at ? (
                <>
                  {all ? (
                    <span>已显示全部剧情</span>
                  ) : (
                    <button className="oa-current" title={title(at)} onClick={() => jump(at.id)}>
                      <span>截至 {title(at)}</span>
                      <ArrowUpRight size={13} />
                    </button>
                  )}
                  <button className="oa-visibility" onClick={() => showAll(!all)} aria-pressed={all}>
                    {all ? <Eye size={15} /> : <EyeOff size={15} />}
                    <span>{all ? '隐藏后续' : '显示全部'}</span>
                  </button>
                </>
              ) : (
                <span>{p.books.length} 部作品</span>
              )}
            </div>
          </div>

          {empty ? (
            <div className="oa-empty">
              <Sparkle size={32} strokeWidth={1.25} />
              <h2>
                {filtered
                  ? '没有符合条件的记录'
                  : needsChapter
                    ? '先为作品创建章节'
                    : limit
                      ? '当前范围内还没有' + (timeline ? '事件' : selected.name)
                      : '还没有' + (timeline ? '事件' : selected.name)}
              </h2>
              {filtered ? (
                <button className="oa-link" onClick={reset}>
                  清除筛选
                </button>
              ) : limit && (timeline || tab === 'clue') ? (
                <button className="oa-link" onClick={() => showAll(true)}>
                  查看全部剧情
                </button>
              ) : (
                <button className="oa-link" onClick={create}>
                  {needsChapter ? '打开书架' : addLabel}
                </button>
              )}
            </div>
          ) : timeline ? (
            <ol className="oa-timeline">
              {events.map(({ e, source, day, person, review }) => (
                <li key={e.id} className={source && source.id === at?.id ? 'active' : ''}>
                  <div className="oa-date">
                    <strong>
                      {order === 'book' && source
                        ? '第' + serial(numbers.get(source.id)!) + '章'
                        : e.time != null
                          ? '第 ' + e.time + ' 日'
                          : source?.time || (day != null ? '第 ' + day + ' 日' : '时间待定')}
                    </strong>
                    <span>
                      {source ? bookById.get(source.bookId) : e.chapterId ? '来源待核对' : '世界事件'}
                    </span>
                  </div>
                  <article className="oa-entry">
                    <div className="oa-row">
                      <button className="oa-title" onClick={() => edit('event', e.id)}>
                        {e.title || '未命名事件'}
                      </button>
                      <button className="oa-pencil" title="编辑事件" onClick={() => edit('event', e.id)}>
                        <Pencil size={15} />
                      </button>
                    </div>
                    {(person || e.field || e.value) && (
                      <div className="oa-change">
                        {person && (
                          <button onClick={() => edit('person', person.id)}>
                            <Portrait person={person} /> {person.name}
                          </button>
                        )}
                        {e.field && <span>{e.field}</span>}
                        {e.value && <strong>{e.value}</strong>}
                      </div>
                    )}
                    {e.quote && <blockquote>{e.quote}</blockquote>}
                    {e.reveals && (
                      <div className="oa-disclosure">
                        <Eye size={14} />
                        {e.reveals.length
                          ? e.reveals
                              .filter((r) => {
                                const c = chapterById.get(r.chapterId)
                                if (!c) return false
                                if (!limit) return true
                                if (
                                  c.bookId === limit.bookId &&
                                  chapterOrder.get(c.id)! > chapterOrder.get(limit.id)!
                                )
                                  return false
                                return canSeeEvent(
                                  p,
                                  limit,
                                  { ...e, reveals: [r] },
                                  r.personId ? { personId: r.personId } : 'reader',
                                )
                              })
                              .map((r) => (r.personId ? personById.get(r.personId)?.name : '读者'))
                              .filter((name, i, names) => name && names.indexOf(name) === i)
                              .join('、') || '暂无人获知'
                          : '仅作者'}
                      </div>
                    )}
                    <div className="oa-row oa-entry-foot">
                      {chapterSource(e.chapterId, e.quote)}
                      {review && source && (
                        <button className="oa-alert" onClick={() => edit('event', e.id)}>
                          出处待核对
                        </button>
                      )}
                      {source && source.id === at?.id && <span className="oa-tag">当前章</span>}
                    </div>
                  </article>
                </li>
              ))}
            </ol>
          ) : tab === 'person' ? (
            <div className="oa-grid">
              {people.map((person) => {
                const { result, uncertain } = facts(p, limit, person.id)
                const fields = new Set([...result.keys(), ...uncertain])
                return (
                  <article className="oa-card oa-person" key={person.id}>
                    <button className="oa-profile" onClick={() => edit('person', person.id)}>
                      <Portrait person={person} />
                      <span>
                        <strong>{person.name}</strong>
                        <small>{[person.role, person.aliases].filter(Boolean).join(' · ')}</small>
                      </span>
                      <Pencil size={16} />
                    </button>
                    {person.bio && <p>{person.bio}</p>}
                    {!!person.profile?.length && (
                      <details
                        className="oa-dossier"
                        key={query}
                        open={!!query && person.profile.some((f) => match(f.group, f.label, f.value))}
                      >
                        <summary>
                          <ChevronDown size={14} />
                          人物档案 · {person.profile.length} 项
                        </summary>
                        <dl>
                          {person.profile.map((f) => (
                            <div key={JSON.stringify([f.group, f.label])}>
                              <dt title={f.group}>
                                {f.label}
                                {f.unlisted && <small> · 作者备注</small>}
                              </dt>
                              <dd>{f.value}</dd>
                            </div>
                          ))}
                        </dl>
                      </details>
                    )}
                    {fields.size > 0 && (
                      <dl className="oa-facts">
                        {[...fields].map((field) => (
                          <div key={field}>
                            <dt>{field}</dt>
                            <dd>{uncertain.has(field) ? '待确认' : result.get(field)?.value}</dd>
                          </div>
                        ))}
                      </dl>
                    )}
                    {chapterLinks((c) => c.people.includes(person.id))}
                  </article>
                )
              })}
            </div>
          ) : tab === 'place' ? (
            <div className="oa-grid">
              {places.map((item) => (
                <article className="oa-card oa-location" key={item.id}>
                  <button
                    className="oa-preview"
                    onClick={() => locate(item.id)}
                    aria-label={uiText('在地图定位') + ' · ' + item.name}
                  >
                    {item.image ? (
                      <img src={item.image} alt="" loading="lazy" />
                    ) : (
                      <span className="oa-coordinates">
                        <MapPin size={24} />
                        {Math.abs(90 - item.y * 1.8).toFixed(4)}°{item.y <= 50 ? 'N' : 'S'}　
                        {Math.abs(item.x * 3.6 - 180).toFixed(4)}°{item.x >= 50 ? 'E' : 'W'}
                      </span>
                    )}
                  </button>
                  <div className="oa-row">
                    <h2>{item.name}</h2>
                    <button className="oa-pencil" title="编辑地点" onClick={() => edit('place', item.id)}>
                      <Pencil size={15} />
                    </button>
                  </div>
                  {item.bio && <p>{item.bio}</p>}
                  <button className="oa-link" onClick={() => locate(item.id)}>
                    <MapPin size={15} />
                    在地图定位
                  </button>
                  {chapterLinks((c) => c.placeId === item.id)}
                </article>
              ))}
            </div>
          ) : (
            <div className="oa-grid">
              {shownClues.map((c) => (
                <article className="oa-card" key={c.id}>
                  <div className="oa-row">
                    <span className={'oa-tag' + (resolved(c.resolvedId) ? '' : ' pending')}>
                      {resolved(c.resolvedId) ? '已回收' : '待回收'}
                    </span>
                    <button className="oa-pencil" onClick={() => edit('clue', c.id)} title="编辑伏笔">
                      <Pencil size={15} />
                    </button>
                  </div>
                  <button className="oa-title" onClick={() => edit('clue', c.id)}>
                    {c.title || '未命名伏笔'}
                  </button>
                  {c.note && <p>{c.note}</p>}
                  {c.quote && <blockquote>{c.quote}</blockquote>}
                  {unresolved(c.chapterId, c.quote) && <span className="oa-alert">出处待核对</span>}
                  <div className="oa-chapter-links oa-clue-links">
                    <div>埋设 {chapterSource(c.chapterId, c.quote)}</div>
                    {resolved(c.resolvedId) && <div>回收 {chapterSource(c.resolvedId)}</div>}
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </section>
    </>
  )
}
