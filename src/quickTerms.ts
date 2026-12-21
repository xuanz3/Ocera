import type { Term } from './prose.ts'

// Dictionary entries never include a copy of the manuscript. Build a prefix
// index only when someone calls the picker or enables suggestions.
type Item = { term: Term; key: string }
export type Candidate = { term: Term; start: number; end: number }
const normalize = (s: string) => s.normalize('NFC').toLowerCase()
const isCJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u
const nonBoundary = /[\p{L}\p{N}\p{M}_]/u
const cache = new WeakMap<Term[], ReturnType<typeof createIndex>>()
function createIndex(entries: Term[]) {
  const seen = new Set<string>()
  const items = entries.flatMap((term) => {
    if (!term.name.trim() || seen.has(term.name) || /[\r\n]/.test(term.name)) return []
    seen.add(term.name)
    return [{ term, key: normalize(term.name) }]
  })
  const sorted = items.slice().sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
  function withPrefix(needle: string, limit: number) {
    let lo = 0,
      hi = sorted.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (sorted[mid].key < needle) lo = mid + 1
      else hi = mid
    }
    const selected: Item[] = []
    for (let i = lo; i < sorted.length && selected.length < limit; i++) {
      const row = sorted[i]
      if (!row.key.startsWith(needle)) break
      if (row.key !== needle) selected.push(row)
    }
    return { selected, exact: sorted[lo]?.key === needle }
  }
  return { items, withPrefix }
}
export function termsIndex(entries: Term[]) {
  let index = cache.get(entries)
  if (!index) {
    index = createIndex(entries)
    cache.set(entries, index)
  }
  return index
}

// The returned start offset is relative to the supplied tail of a single
// paragraph. Never swallow an unrelated prefix inside a Latin word.
export function prefixCandidates(entries: Term[], tail: string, manual = false, limit = 4): Candidate[] {
  const { withPrefix } = termsIndex(entries)
  if (!tail || /\s$/u.test(tail)) return []
  for (let i = Math.max(0, tail.length - 36); i < tail.length; i++) {
    const suffix = tail.slice(i)
    if (!/^[\p{L}\p{N}]/u.test(suffix)) continue
    if (!isCJK.test(suffix)) {
      if (
        (!manual && suffix.length < 2) ||
        (i > 0 && nonBoundary.test(tail[i - 1]) && !isCJK.test(tail[i - 1]))
      )
        continue
    }
    const { selected: matches, exact } = withPrefix(normalize(suffix), limit)
    if (matches.length) return matches.map(({ term }) => ({ term, start: i, end: tail.length }))
    // Never use the last character of a complete name to begin a different name.
    if (exact) return []
  }
  return []
}

export function filterTerms(entries: Term[], query: string, limit = 32) {
  const { items } = termsIndex(entries)
  const needle = normalize(query.trim())
  if (!needle) return items.slice(0, limit).map((x) => x.term)
  const head: Term[] = [],
    mid: Term[] = [],
    extra: Term[] = []
  for (const { key, term } of items) {
    if (key.startsWith(needle)) head.push(term)
    else if (mid.length < limit && key.includes(needle)) mid.push(term)
    else if (
      extra.length < limit &&
      (term.kind.includes(needle) || normalize(term.description).includes(needle))
    )
      extra.push(term)
    if (head.length >= limit) break
  }
  return [...head, ...mid, ...extra].slice(0, limit)
}
