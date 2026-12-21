import { uid, type Chapter, type Episode, type Excerpt, type Panel, type Project, type Sheet } from './types.ts'

export type Range = { from: number; to: number }
export const isBreak = (line: string) => /^(?:\*\s*\*\s*\*|＊\s*＊\s*＊|---+|⁂)$/u.test(line.trim())

export function paragraphs(text: string, range?: Range) {
  const from = range?.from ?? 0
  const rows: Range[] = []
  for (const match of text.slice(from, range?.to).matchAll(/[^\r\n]+/g)) {
    const value = match[0].trim()
    if (!value || isBreak(value)) continue
    const start = from + match.index! + match[0].indexOf(value)
    rows.push({ from: start, to: start + value.length })
  }
  return rows
}

export function excerpt(text: string, { from, to }: Range): Excerpt {
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || from >= to || to > text.length)
    throw Error('选段已失效，请重新选择。')
  const quote = text.slice(from, to)
  // Exclude a possible lone surrogate at the outer boundary of a context window.
  const before = text.slice(Math.max(0, from - 24), from).replace(/^[\uDC00-\uDFFF]/, '')
  const after = text.slice(to, to + 24).replace(/[\uD800-\uDBFF]$/, '')
  return {
    quote,
    offset: from,
    before,
    after,
    repeated: text.indexOf(quote) !== from || text.indexOf(quote, from + 1) !== -1,
  }
}

// Never choose another identical line just because it is the only one left.
// A changed or ambiguous link stays in the script for the author to relink.
export function locate(text: string, link: Excerpt): Range | undefined {
  const { quote, before, after, offset, repeated } = link
  if (!quote) return
  const exact = before + quote + after
  const found = (from: number) => ({ from, to: from + quote.length })
  if (offset >= before.length && text.startsWith(exact, offset - before.length)) return found(offset)
  const pos = text.indexOf(exact)
  if (pos >= 0 && text.indexOf(exact, pos + 1) === -1) return found(pos + before.length)
  if (repeated) return
  const at = text.indexOf(quote)
  if (at >= 0 && text.indexOf(quote, at + 1) === -1) return found(at)
}

export function blankPanel(ch: Chapter): Panel {
  return {
    id: uid(),
    shot: '中景',
    action: '',
    dialogue: '',
    cast: [],
    speakerId: '',
    placeId: ch.placeId,
    blocking: '',
    expression: '',
    costume: '',
    notes: '',
  }
}

export function panelFrom(p: Project, ch: Chapter, range: Range): Panel {
  const source = excerpt(ch.text, range)
  const q = source.quote.trim()
  const cast = p.people
    .filter(
      (person) =>
        ch.people.includes(person.id) &&
        [person.name, ...(person.aliases || '').split(/[,，、\s]+/u)].some((n) => n && q.includes(n)),
    )
    .map((person) => person.id)
  const speech = /^(?:“[^“”]*”|「[^「」]*」|『[^『』]*』|"[^"]*")$/u.test(q)
  return {
    ...blankPanel(ch),
    source,
    cast,
    shot: speech ? '近景' : cast.length ? '中景' : '全景',
    action: speech ? '' : q,
    dialogue: speech ? q.slice(1, -1) : '',
  }
}

export function makeSheets(p: Project, ch: Chapter, rows: Range[], count: number): Sheet[] {
  if (!Number.isInteger(count) || count < 1 || count > 12 || rows.length > 120)
    throw Error('本次最多拆分 120 段。')
  if (!rows.length) return [{ id: uid(), panels: [blankPanel(ch)] }]
  const pages: Sheet[] = []
  for (let i = 0; i < rows.length; i += count)
    pages.push({ id: uid(), panels: rows.slice(i, i + count).map((r) => panelFrom(p, ch, r)) })
  return pages
}

export function panelList(episode: Episode) {
  return episode.pages.flatMap((page) => page.panels)
}

export function placePanel(ep: Episode, id: string, pageId: string, slot: number): Episode {
  const origin = ep.pages.find((pg) => pg.panels.some((x) => x.id === id))
  const item = origin?.panels.find((x) => x.id === id)
  if (!origin || !item || !ep.pages.some((pg) => pg.id === pageId) || !Number.isInteger(slot)) return ep
  const pages = ep.pages
    .map((pg) => {
      if (pg !== origin && pg.id !== pageId) return pg
      const panels = pg.panels.filter((x) => x.id !== id)
      if (pg.id === pageId) panels.splice(Math.max(0, slot), 0, item)
      return { ...pg, panels }
    })
    .filter((pg) => pg.panels.length)
  return { ...ep, pages }
}

export function withEpisodes(p: Project, episodes: Episode[]) {
  const copy = { ...p, episodes }
  if (p.panelImages?.length) {
    const keep = new Set(episodes.flatMap(panelList).map((x) => x.id))
    const images = p.panelImages.filter((x) => keep.has(x.id))
    if (images.length !== p.panelImages.length) copy.panelImages = images
  }
  return copy
}

export function scriptText(p: Project, ep: Episode) {
  if (p.private) throw Error('本地私密内容仅可设备直连迁移。')
  const names = new Map(p.people.map((t) => [t.id, t.name]))
  const places = new Map(p.places.map((t) => [t.id, t.name]))
  const out = [ep.title || '未命名分镜', ep.layout === 'strip' ? '条漫画稿' : '页漫画稿']
  ep.pages.forEach((pg, i) => {
    out.push('', '第 ' + (i + 1) + ' 页')
    pg.panels.forEach((x, j) => {
      out.push(
        '',
        '第 ' + (j + 1) + ' 格　' + x.shot,
        ...[
          ['地点', places.get(x.placeId)],
          ['人物', x.cast.map((id) => names.get(id)).join('、')],
          ['画面', x.action],
          ['站位', x.blocking],
          ['表情', x.expression],
          ['服装', x.costume],
          [names.get(x.speakerId) || '对白或旁白', x.dialogue],
          ['改编备注', x.notes],
        ]
          .filter(([, value]) => value)
          .map(([key, value]) => key + '　' + value),
      )
    })
  })
  return out.join('\n')
}
