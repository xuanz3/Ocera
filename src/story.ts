import { uid, type Project, type Chapter, type EventRecord } from './types.ts'
import { branchContent, type Cut } from './forkModel.ts'

export function chapter(bookId: string, title = '', volume = '第一卷', text = ''): Chapter {
  return {
    id: uid(),
    bookId,
    volume,
    title,
    text,
    outline: '',
    people: [],
    placeId: '',
    time: '',
    modified: Date.now(),
  }
}
export function project(name: string, book?: string): Project {
  const id = uid()
  return {
    id: uid(),
    name,
    books: book ? [{ id, title: book }] : [],
    chapters: book ? [chapter(id)] : [],
    people: [],
    places: [],
    clues: [],
    events: [],
    relations: [],
    modified: Date.now(),
  }
}
export { withoutReveals } from './forkModel.ts'

export function fork(p: Project, at: Chapter, name: string, cut?: Cut): Project {
  const copy = structuredClone(branchContent(p, at, cut))
  if (copy.chapters.some((ch) => ch.deferred)) throw Error('分支中的部分章节尚未载入，请重试。')
  return {
    ...copy,
    id: uid(),
    modified: Date.now(),
    branch: {
      originId: p.id,
      chapterId: at.id,
      name,
      ...(cut && cut.end < at.text.length ? { point: cut.label } : {}),
    },
  }
}
// Replay repeatedly checks different events against the same lists. Read
// dates and deletion flags live, and recheck each cached index after a reorder.
type Row = { id: string }
const positions = new WeakMap<Row[], Map<string, number>>()
export function position(rows: Row[], id: string) {
  if (!id) return -1
  let byId = positions.get(rows)
  if (!byId) {
    byId = new Map(rows.map((item, i) => [item.id, i]))
    positions.set(rows, byId)
  }
  const hit = byId.get(id)
  if (hit !== undefined && rows[hit]?.id === id) return hit
  const index = rows.findIndex((item) => item.id === id)
  if (index >= 0) byId.set(id, index)
  return index
}

export function ordered(
  p: Project,
  at: Chapter | undefined,
  from: string,
  time?: number,
): true | false | undefined {
  if (!at) return true
  const n = position(p.chapters, from)
  const c = p.chapters[n]
  // A discarded source does not revoke a confirmed event. Keep its original story position.
  if (c?.id === at.id && time == null) return true
  const day = time ?? c?.day
  if (day != null && at.day != null && day !== at.day) return day < at.day
  if (c && c.bookId === at.bookId) return n <= position(p.chapters, at.id)
  if (day != null && at.day != null) return day <= at.day
  return undefined
}
export function facts(p: Project, at: Chapter | undefined, person: string) {
  const result = new Map<string, EventRecord>()
  const uncertain = new Set<string>()
  const val = (e: EventRecord) => e.time ?? p.chapters[position(p.chapters, e.chapterId)]?.day
  const ev = p.events
    .filter((e) => e.personId === person && e.field)
    .slice()
    .sort((a, b) => {
      const x = val(a),
        y = val(b)
      return x != null && y != null && x !== y
        ? x - y
        : position(p.chapters, a.chapterId) - position(p.chapters, b.chapterId)
    })
  for (const e of ev) {
    const ok = ordered(p, at, e.chapterId, e.time)
    if (ok === undefined) uncertain.add(e.field)
    if (ok) result.set(e.field, e)
  }
  return { result, uncertain }
}
export const size = (s: string) => Array.from(s.replace(/\s/g, '')).length
export function parseText(s: string, bookId: string) {
  const v = s.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const matches = Array.from(
    v.matchAll(/^(?:#{1,3}[ \t]+.+|第[0-9零〇一二三四五六七八九十百千万两]+[章回节][^\n]{0,80})$/gm),
  )
  if (!matches.length) return [chapter(bookId, '', '第一卷', v)]
  const list = matches.map((m, i) =>
    chapter(
      bookId,
      m[0].replace(/^#+\s*/, ''),
      '第一卷',
      v.slice(m.index! + m[0].length, matches[i + 1]?.index ?? v.length).replace(/^\n/, ''),
    ),
  )
  if (matches[0].index! > 0) list.unshift(chapter(bookId, '序', '第一卷', v.slice(0, matches[0].index)))
  return list
}
export const serial = (i: number) =>
  i > 0 && i < 100
    ? (i >= 20 ? '一二三四五六七八九'[Math.floor(i / 10) - 1] : '') +
      (i >= 10 ? '十' : '') +
      (i % 10 ? '一二三四五六七八九'[(i % 10) - 1] : '')
    : String(i)
export function label(c: Chapter, i: number) {
  return c.title.trim() || '第' + serial(i + 1) + '章'
}
export function quoteState(p: Project, id: string, quote: string) {
  if (!id) return ''
  const source = p.chapters[position(p.chapters, id)]
  return source && !source.deleted && (!quote || source.text.includes(quote)) ? '' : '出处待核对'
}
