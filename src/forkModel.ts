import type { Chapter, Project } from './types.ts'
import { excerpt, isBreak, locate, paragraphs, withEpisodes } from './storyboard.ts'

export type Cut = { end: number; label: string }
export function branchPoints(text: string) {
  const rows = paragraphs(text)
  const scenes: Cut[] = []
  let i = 0
  for (const match of text.matchAll(/[^\r\n]+/g)) {
    if (!isBreak(match[0])) continue
    while (i < rows.length && rows[i].to <= match.index!) i++
    const end = rows[i - 1]?.to
    if (end && end !== scenes.at(-1)?.end && i < rows.length)
      scenes.push({ end, label: '第 ' + (scenes.length + 1) + ' 场后' })
  }
  return { scenes, rows }
}

export function withoutReveals(e: Project['events'][number], chapters: ReadonlySet<string>) {
  if (!e.reveals?.some((r) => chapters.has(r.chapterId))) return e
  return { ...e, reveals: e.reveals.filter((r) => !chapters.has(r.chapterId)) }
}

/** Shared by the live preview and the isolated copy. Never edit input records in place. */
export function branchContent(p: Project, at: Chapter, cut?: Cut): Project {
  const book = p.chapters.filter((ch) => !ch.deleted && ch.bookId === at.bookId)
  const index = book.findIndex((ch) => ch.id === at.id)
  if (index < 0 || book[index].text !== at.text || (at.deferred && cut))
    throw Error('分叉章已更改，请重新打开。')
  const end = cut?.end ?? at.text.length
  if (
    !Number.isInteger(end) ||
    end < 0 ||
    end > at.text.length ||
    (end > 0 &&
      end < at.text.length &&
      /[\uD800-\uDBFF]/.test(at.text[end - 1]) &&
      /[\uDC00-\uDFFF]/.test(at.text[end]))
  )
    throw Error('请选择完整的分叉位置。')
  const partial = end < at.text.length
  const text = at.text.slice(0, end)
  const future = new Set(
    [...book.slice(index + 1), ...p.chapters.filter((ch) => ch.deleted)].map((ch) => ch.id),
  )
  const bounded = new Set(future)
  if (partial) bounded.add(at.id)
  const keep = (row: { chapterId: string; quote: string }) => {
    if (future.has(row.chapterId)) return false
    if (!partial || row.chapterId !== at.id) return true
    // Events and clues from earlier versions only have a quote, no offsets.
    // An identical quote crossing the cut must not carry a future fact into the branch.
    const last = at.text.lastIndexOf(row.quote)
    return !!row.quote && last >= 0 && last + row.quote.length <= end
  }
  const copy: Project = {
    ...p,
    chapters: p.chapters
      .filter((ch) => !future.has(ch.id))
      .map((ch) => (partial && ch.id === at.id ? { ...ch, text, outline: '' } : ch)),
    events: p.events.filter(keep).map((e) => withoutReveals(e, e.chapterId === at.id ? future : bounded)),
    clues: p.clues
      .filter(keep)
      .map((c) => (bounded.has(c.resolvedId || '') ? { ...c, resolvedId: undefined } : c)),
    relations: p.relations.filter((r) => !bounded.has(r.chapterId || '')),
  }
  if (p.atlas)
    copy.atlas = {
      ...p.atlas,
      paths: p.atlas.paths.filter((path) => !bounded.has(path.chapter)),
      links: p.atlas.links.filter((l) => copy.relations.some((r) => r.id === l.id)),
      entries: p.atlas.entries.filter((e) => !e.refs.some((id) => bounded.has(id))),
    }
  if (!p.episodes) return copy
  const retained = p.episodes
    .filter((ep) => !future.has(ep.chapterId))
    .flatMap((ep) => {
      if (!partial || ep.chapterId !== at.id) return [ep]
      const pages = ep.pages
        .map((pg) => ({
          ...pg,
          panels: pg.panels.flatMap((x) => {
            const range = x.source && locate(at.text, x.source)
            return range && range.to <= end ? [{ ...x, source: excerpt(text, range) }] : []
          }),
        }))
        .filter((pg) => pg.panels.length)
      return pages.length ? [{ ...ep, pages }] : []
    })
  return withEpisodes(copy, retained)
}
