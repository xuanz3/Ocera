import type { Chapter, Project } from './types.ts'

export type SearchOptions = { query: string; caseSensitive: boolean; wholeWord: boolean }
export type SearchText = Pick<Chapter, 'id' | 'text'>
// Each adjacent pair is a half-open UTF-16 interval in the original chapter.
// A million matches need eight MB of offsets and no copies of their context.
export type Matches = { id: string; ranges: Uint32Array }
export type Selection = { all: boolean; chapters: Map<string, { all: boolean; changed: Set<number> }> }
export type Request =
  | { kind: 'load'; chapters: SearchText[] }
  | { kind: 'search'; ticket: number; options: SearchOptions }
  | { kind: 'replace'; ticket: number; selection: Selection; target: string }
export type Reply =
  | { kind: 'results'; ticket: number; hits: Matches[] }
  | { kind: 'changes'; ticket: number; changes: Map<string, string> }
  | { kind: 'error'; ticket: number; message: string }

export const staleMessage = '正文或章节已更新，请重新搜索后再操作。'
export const allHits = (all = true): Selection => ({ all, chapters: new Map() })
export const hitCount = (row: Matches) => row.ranges.length / 2

export function selected(selection: Selection, id: string, index: number) {
  const group = selection.chapters.get(id)
  return group ? group.all !== group.changed.has(index) : selection.all
}
export function selectedCount(selection: Selection, row: Matches) {
  const group = selection.chapters.get(row.id)
  const n = group?.changed.size ?? 0
  return (group?.all ?? selection.all) ? hitCount(row) - n : n
}
export function toggleChoice(selection: Selection, row: Matches, index?: number): Selection {
  const chapters = new Map(selection.chapters)
  if (index === undefined) {
    const all = selectedCount(selection, row) !== hitCount(row)
    chapters.set(row.id, { all, changed: new Set() })
  } else {
    const group = chapters.get(row.id)
    const changed = new Set(group?.changed)
    if (changed.has(index)) changed.delete(index)
    else changed.add(index)
    chapters.set(row.id, { all: group?.all ?? selection.all, changed })
  }
  return { ...selection, chapters }
}

// Unlike ASCII \b, word segmentation can distinguish adjacent Chinese words.
// On older engines keep letters, combining marks, digits and underscores together.
function wordBoundaries(text: string) {
  const flags = new Uint8Array(text.length + 1)
  flags[0] = flags[text.length] = 1
  if (typeof Intl.Segmenter === 'function') {
    const words = new Intl.Segmenter('zh', { granularity: 'word' })
    for (const part of words.segment(text)) flags[part.index] = 1
  } else {
    let previous = false,
      i = 0
    for (const char of text) {
      const word = /[\p{L}\p{M}\p{N}_]/u.test(char)
      if (!previous || !word) flags[i] = 1
      previous = word
      i += char.length
    }
  }
  return flags
}

function findIn(text: string, options: SearchOptions) {
  const { query, caseSensitive, wholeWord } = options
  if (!query) return new Uint32Array()
  const pattern = new RegExp(query.replace(/[.*+?^{}$()|[\]\\]/g, '\\$&'), caseSensitive ? 'gu' : 'giu')
  let flags: Uint8Array | undefined
  const offsets: number[] = []
  let match: RegExpExecArray | null
  while ((match = pattern.exec(text))) {
    const from = match.index,
      to = pattern.lastIndex
    if (wholeWord) {
      flags ??= wordBoundaries(text)
      if (!flags[from] || !flags[to]) {
        // A rejected partial word can overlap the next valid phrase.
        pattern.lastIndex = from + ((text.codePointAt(from) ?? 0) > 0xffff ? 2 : 1)
        continue
      }
    }
    offsets.push(from, to)
  }
  return Uint32Array.from(offsets)
}

export function applyHits(text: string, row: Matches, selection: Selection, target: string) {
  let from = 0
  const parts: string[] = []
  for (let i = 0; i < row.ranges.length; i += 2) {
    if (!selected(selection, row.id, i / 2)) continue
    const start = row.ranges[i],
      end = row.ranges[i + 1]
    if (start < from || !(end > start) || end > text.length) throw Error(staleMessage)
    parts.push(text.slice(from, start), target)
    from = end
  }
  if (!parts.length) return text
  parts.push(text.slice(from))
  return parts.join('')
}

export function chapterChanges(
  original: Project,
  current: Project,
  bookId: string,
  changes: Map<string, string>,
) {
  if (current !== original) throw Error(staleMessage)
  const modified = Date.now()
  let found = 0
  const chapters = current.chapters.map((ch) => {
    if (!changes.has(ch.id)) return ch
    if (ch.bookId !== bookId || ch.deleted || ch.deferred) throw Error(staleMessage)
    found++
    return { ...ch, text: changes.get(ch.id)!, modified }
  })
  if (found !== changes.size) throw Error(staleMessage)
  return { ...current, chapters, modified }
}

// One session per search dialog. The worker keeps the text locally, so a new
// keystroke, page change or checkbox toggle never copies the whole book.
export function searchSession() {
  let chapters: SearchText[] = []
  let hits: Matches[] = []
  let latest = -1
  let ready = -1
  return async (request: Request): Promise<Reply | undefined> => {
    if (request.kind === 'load') {
      chapters = request.chapters
      hits = []
      ready = latest = -1
      return
    }
    const { ticket } = request
    try {
      if (request.kind === 'search') {
        latest = ticket
        ready = -1
        hits = []
        const result: Matches[] = []
        let start = performance.now()
        for (const chapter of chapters) {
          const ranges = findIn(chapter.text, request.options)
          if (ranges.length) result.push({ id: chapter.id, ranges })
          if (performance.now() - start >= 12) {
            await new Promise((resolve) => setTimeout(resolve, 0))
            if (latest !== ticket) return
            start = performance.now()
          }
        }
        hits = result
        ready = ticket
        return { kind: 'results', ticket, hits }
      }
      if (ready !== ticket || latest !== ticket || ready < 0) throw Error(staleMessage)
      const byId = new Map(chapters.map((c) => [c.id, c.text]))
      const changes = new Map<string, string>()
      for (const row of hits) {
        if (!selectedCount(request.selection, row)) continue
        const text = byId.get(row.id)
        if (text === undefined) throw Error(staleMessage)
        const updated = applyHits(text, row, request.selection, request.target)
        if (updated !== text) changes.set(row.id, updated)
      }
      return { kind: 'changes', ticket, changes }
    } catch (error) {
      return { kind: 'error', ticket, message: error instanceof Error ? error.message : '无法搜索，请重试。' }
    }
  }
}
