import { useEffect, useMemo, useState } from 'react'
import {
  ArrowRight,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  RotateCcw,
  StepForward,
} from 'lucide-react'
import type { Chapter, Project } from './types'
import type { Viewpoint } from './perspective'
import { Dialog } from './ui'
import { serial } from './story'
import { replayBook, replayFrame } from './replayModel'
import './storyReplay.css'

type Props = { p: Project; at?: Chapter; close: () => void; jump: (chapterId: string, quote?: string) => void }
const ordinal = (i: number) => '第' + serial(i + 1) + '章'
const pageSize = 24

export default function StoryReplay({ p, at, close, jump }: Props) {
  const [bookId, pick] = useState(at?.bookId || p.books[0]?.id || '')
  const book = useMemo(() => replayBook(p, bookId, at), [p, bookId, at])
  const [position, seek] = useState(book.cutoff)
  const [expanded, allow] = useState(false)
  const [playing, play] = useState(false)
  const [who, look] = useState<Viewpoint>('author')
  const [all, review] = useState(false)
  const [limit, more] = useState(pageSize)
  const end = expanded ? book.chapters.length - 1 : book.cutoff
  const index = Math.min(position, end)
  const chapter = book.chapters[index]
  const frame = useMemo(() => replayFrame(book, index, who, all), [book, index, who, all])
  const changes = frame.facts.filter((row) => row.changed)
  const facts = all ? frame.facts : changes
  const personView = typeof who === 'object'
  const selected = personView ? who.personId : ''
  const source = (item: { source: number; chapterId: string; quote: string }) => (
    <button
      type="button"
      className="sr-source"
      onClick={() => {
        play(false)
        close()
        jump(item.chapterId, item.quote || undefined)
      }}
    >
      <BookOpen size={13} />回{ordinal(item.source)}原文
    </button>
  )
  function move(i: number) {
    play(false)
    seek(Math.min(end, Math.max(0, i)))
    more(pageSize)
  }
  function changeView(v: Viewpoint) {
    play(false)
    look(v)
    more(pageSize)
  }
  useEffect(() => {
    if (!playing) return
    if (index >= end || !chapter) {
      play(false)
      return
    }
    const id = window.setTimeout(() => {
      seek(index + 1)
      more(pageSize)
    }, 3200)
    return () => clearTimeout(id)
  }, [playing, index, end, chapter])
  useEffect(() => {
    const pause = () => {
      if (document.hidden) play(false)
    }
    document.addEventListener('visibilitychange', pause)
    return () => document.removeEventListener('visibilitychange', pause)
  }, [])
  return (
    <Dialog title="历史回放" close={close} width={800}>
      <div className="story-replay">
        <div className="sr-tools">
          <select
            aria-label="回放作品"
            value={bookId}
            onChange={(e) => {
              const id = e.target.value
              play(false)
              pick(id)
              allow(false)
              seek(id === at?.bookId ? replayBook(p, id, at).cutoff : -1)
              more(pageSize)
            }}
          >
            {!p.books.length && <option value="">暂无作品</option>}
            {p.books.map((b, i) => (
              <option key={b.id} value={b.id}>
                {who === 'author' ? b.title : '作品 ' + (i + 1)}
              </option>
            ))}
          </select>
          <div className="sr-views" role="group" aria-label="回放视角">
            <button aria-pressed={who === 'author'} onClick={() => changeView('author')}>
              作者
            </button>
            <button aria-pressed={who === 'reader'} onClick={() => changeView('reader')}>
              读者
            </button>
            <select
              className={personView ? 'sr-chosen' : ''}
              aria-label="人物视角"
              value={selected}
              disabled={!frame.cast.length && !personView}
              onChange={(e) => {
                if (e.target.value) changeView({ personId: e.target.value })
              }}
            >
              <option value="" disabled>
                人物视角
              </option>
              {selected && !frame.cast.some((h) => h.id === selected) && (
                <option value={selected}>所选人物</option>
              )}
              {frame.cast.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
            </select>
          </div>
        </div>
        {!book.chapters.length ? (
          <div className="sr-empty">这部作品还没有可回放的章节。</div>
        ) : !chapter ? (
          <div className="sr-empty">
            <p>这部作品没有当前阅读位置。</p>
            <button
              className="primary"
              onClick={() => {
                allow(true)
                seek(0)
              }}
            >
              从第一章开始
            </button>
          </div>
        ) : (
          <>
            <div className="sr-stage">
              <div className="sr-row">
                <h3>
                  {ordinal(index)}
                  {frame.title && <span>{frame.title}</span>}
                </h3>
                {book.chapters.length - 1 > book.cutoff && book.cutoff >= 0 && (
                  <button
                    className="sr-scope"
                    onClick={() => {
                      play(false)
                      allow(!expanded)
                      if (expanded) seek(book.cutoff)
                      more(pageSize)
                    }}
                  >
                    {expanded ? <RotateCcw size={14} /> : <StepForward size={14} />}
                    {expanded ? '回到当前章' : '查看后续'}
                  </button>
                )}
              </div>
              <div className="sr-player">
                <button
                  className="sr-play"
                  aria-label={playing ? '暂停回放' : '播放回放'}
                  disabled={end < 1}
                  onClick={() => {
                    if (!playing && index === end) {
                      seek(0)
                      more(pageSize)
                    }
                    play(!playing)
                  }}
                >
                  {playing ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}
                </button>
                <button aria-label="上一章" onClick={() => move(index - 1)} disabled={index === 0}>
                  <ChevronLeft size={19} />
                </button>
                <input
                  aria-label="回放章节"
                  aria-valuetext={ordinal(index)}
                  type="range"
                  min={1}
                  max={end + 1}
                  value={index + 1}
                  disabled={end < 1}
                  onChange={(e) => move(Number(e.currentTarget.value) - 1)}
                />
                <button aria-label="下一章" onClick={() => move(index + 1)} disabled={index === end}>
                  <ChevronRight size={19} />
                </button>
                <span>
                  {index + 1} / {end + 1}
                </span>
              </div>
              <div className="sr-row sr-caption">
                <span>{expanded ? '已开放本书全部章节' : '截止当前章'} · 按章节顺序</span>
                <span>{who === 'author' ? '作者视角' : who === 'reader' ? '读者已知' : '人物已知'}</span>
              </div>
            </div>
            <div className="sr-switch">
              <button
                aria-pressed={!all}
                onClick={() => {
                  review(false)
                  more(pageSize)
                }}
              >
                本章变化
              </button>
              <button
                aria-pressed={all}
                onClick={() => {
                  review(true)
                  more(pageSize)
                }}
              >
                截至本章的状态
              </button>
            </div>
            <div className={'sr-feed' + (all ? ' sr-all' : '')} key={JSON.stringify([chapter.id, who, all])}>
              {frame.events.slice(0, limit).map((event) => (
                <article className="sr-note" key={event.id}>
                  <div className="sr-row">
                    <h4>{event.title || '未命名事件'}</h4>
                    {source(event)}
                  </div>
                  {event.quote && <blockquote>{event.quote}</blockquote>}
                  {event.newlyKnown.length > 0 && <small>本章获知 · {event.newlyKnown.join('、')}</small>}
                  <div className="sr-info">
                    {event.person && <span>{event.person}</span>}
                    {who === 'author'
                      ? event.known.length
                        ? '知情 · ' + event.known.join('、')
                        : '仅作者知晓'
                      : all
                        ? '截至本章已知'
                        : event.source === index
                          ? '本章获知'
                          : '本章获知此前的事件'}
                  </div>
                </article>
              ))}
              {facts.length > 0 && (
                <div className="sr-changes">
                  {facts.slice(0, limit).map((fact) => (
                    <div className="sr-fact" key={fact.id}>
                      <span>
                        {fact.person && <b>{fact.person} · </b>}
                        {fact.field}
                      </span>
                      <div>
                        {!all && (
                          <>
                            <span>{fact.before === undefined ? '尚未获知' : fact.before || '未填写'}</span>
                            <ArrowRight size={15} />
                          </>
                        )}
                        <strong>{fact.after || '未填写'}</strong>
                      </div>
                      {source(fact)}
                    </div>
                  ))}
                </div>
              )}
              {!facts.length && !frame.events.length && (
                <div className="sr-empty">
                  <p>{all ? '截至这一章，没有可见的状态记录。' : '这一章没有该视角可见的新变化。'}</p>
                  <small>仅回放本书有章节出处的事件。</small>
                </div>
              )}
              {Math.max(facts.length, frame.events.length) > limit && (
                <button className="secondary" onClick={() => more(limit + pageSize)}>
                  显示更多记录
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </Dialog>
  )
}
