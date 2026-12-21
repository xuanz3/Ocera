import type { EditorState } from 'prosemirror-state'
import { restoredSelection } from './editorInput.ts'
import { indexDocument, plainSlice, literalPattern, type DocumentIndex } from './editorModel.ts'
import { TextSelection } from 'prosemirror-state'

export type EditorCommand = 'duplicate' | 'scene' | 'quote' | 'indent' | 'outdent' | 'up' | 'down'
type TabStyle = 'wide' | 'spaces' | 'tab'
const tabs = { wide: '　　', spaces: '    ', tab: '\t' }

export function nextHit(index: DocumentIndex, query: string, at: number, backward = false) {
  const pattern = literalPattern([query])
  if (!pattern) return
  let best: RegExpExecArray | undefined, wrap: RegExpExecArray | undefined
  let m: RegExpExecArray | null
  while ((m = pattern.exec(index.text))) {
    if (!backward) {
      if (!wrap) wrap = m
      if (m.index >= at) {
        best = m
        break
      }
    } else {
      wrap = m
      if (m.index + m[0].length <= at) best = m
      else if (best) break
    }
  }
  const match = best ?? wrap
  if (match) return { from: index.pos(match.index), to: index.pos(match.index + match[0].length) }
}

// Build one slice for the affected span. A step for each occurrence copies
// the paragraph tree repeatedly and accumulates a mapping for every hit.
export function replaceMatches(state: EditorState, index: DocumentIndex, query: string, replacement: string) {
  const pattern = literalPattern([query])
  if (!pattern) return
  const first = pattern.exec(index.text)
  if (!first) return
  // Normalize edits before joining so a trailing CR cannot consume the next paragraph.
  replacement = replacement.replace(/\r\n?/g, '\n')
  const pieces = [replacement]
  let end = first.index + first[0].length
  let m: RegExpExecArray | null
  while ((m = pattern.exec(index.text))) {
    pieces.push(index.text.slice(end, m.index), replacement)
    end = m.index + m[0].length
  }
  const next = pieces.join('')
  if (next === index.text.slice(first.index, end)) return
  const from = index.pos(first.index)
  const tx = state.tr.replace(from, index.pos(end), plainSlice(next))
  const head = from + plainSlice(replacement).size
  return tx.setSelection(TextSelection.create(tx.doc, head)).setMeta('oc-rewrite', true)
}

export function paragraphCommand(
  state: EditorState,
  idx: DocumentIndex,
  kind: EditorCommand,
  style: TabStyle = 'wide',
) {
  const { anchor, head, empty } = state.selection
  const a = idx.offset(anchor),
    h = idx.offset(head)
  const lo = Math.min(a, h),
    hi = Math.max(a, h)
  const first = idx.line(lo)
  let last = idx.line(hi)
  if (first < last && hi === idx.start(last)) last--
  const end = (line: number) => (line === state.doc.childCount - 1 ? idx.text.length : idx.start(line + 1) - 1)
  const start = idx.start(first),
    stop = end(last)
  const selected = idx.text.slice(start, stop)
  const tx = state.tr
  const replace = (from: number, to: number, text: string, left: number, right: number) => {
    tx.replace(idx.pos(from), idx.pos(to), plainSlice(text))
    const next = indexDocument(tx.doc)
    return tx.setSelection(next.selection(left, right))
  }
  if (kind === 'scene') {
    const at = empty ? lo : stop
    const divider = (at === idx.start(idx.line(at)) ? '' : '\n') + '* * *\n'
    return replace(at, at, divider, at + divider.length, at + divider.length)
  }
  if (kind === 'duplicate') {
    const shift = selected.length + 1
    return replace(stop, stop, '\n' + selected, a + shift, h + shift)
  }
  if (kind === 'up' || kind === 'down') {
    if ((kind === 'up' && first === 0) || (kind === 'down' && last === state.doc.childCount - 1)) return
    const before = kind === 'up'
    const left = before ? idx.start(first - 1) : start
    const right = before ? stop : end(last + 1)
    const neighbor = before ? idx.text.slice(left, start - 1) : idx.text.slice(stop + 1, right)
    const shifted = (offset: number) => Math.min(stop, offset) + (before ? -1 : 1) * (neighbor.length + 1)
    return replace(
      left,
      right,
      before ? selected + '\n' + neighbor : neighbor + '\n' + selected,
      shifted(a),
      shifted(h),
    )
  }
  const lines = selected.split('\n')
  const unquote = kind === 'quote' && lines.every((line) => line.startsWith('> '))
  let left = a,
    right = h
  const changed = lines
    .map((line, i) => {
      const added = kind === 'indent' ? (tabs[style] ?? tabs.wide) : kind === 'quote' && !unquote ? '> ' : ''
      const removed = unquote
        ? 2
        : kind === 'outdent'
          ? (line.match(/^(?:\t|　{1,2}| {1,4})/)?.[0].length ?? 0)
          : 0
      const at = idx.start(first + i)
      const delta = (offset: number) => (offset < at ? 0 : added.length - Math.min(removed, offset - at))
      left += delta(a)
      right += delta(h)
      return added + line.slice(removed)
    })
    .join('\n')
  if (changed !== selected) return replace(start, stop, changed, left, right)
}

// Keep offsets in unchanged runs exact. If the formatter touched both sides,
// seek the nearest surviving context so edits above the viewport do not move it.
export function rewriteMap(before: string, after: string) {
  let start = 0,
    end = 0
  const max = Math.min(before.length, after.length)
  while (start < max && before[start] === after[start]) start++
  while (end < max - start && before[before.length - end - 1] === after[after.length - end - 1]) end++
  return (offset: number) => {
    if (offset === before.length) return after.length
    if (offset <= start) return offset
    if (offset >= before.length - end) return offset + after.length - before.length
    const pivot =
      start + Math.round(((offset - start) * (after.length - start - end)) / (before.length - start - end))
    for (const size of [24, 10, 4]) {
      for (const side of [1, -1]) {
        const left = side === 1 ? offset : offset - size
        if (left < 0 || left + size > before.length) continue
        const sample = before.slice(left, left + size)
        if (!sample.trim()) continue
        const guess = pivot + left - offset
        const l = after.lastIndexOf(sample, guess),
          r = after.indexOf(sample, guess)
        if (l !== -1 || r !== -1)
          return (r === -1 || (l !== -1 && guess - l < r - guess) ? l : r) + offset - left
      }
    }
    return pivot
  }
}

export function rewriteDocument(state: EditorState, idx: DocumentIndex, raw: string) {
  const text = raw.replace(/\r\n?/g, '\n')
  if (text === idx.text) return
  const map = rewriteMap(idx.text, text)
  const tx = state.tr.replace(1, state.doc.content.size - 1, plainSlice(text))
  const next = indexDocument(tx.doc)
  const saved = state.selection
  const beforeHead = idx.offset(saved.head)
  const beforeAnchor = idx.offset(saved.anchor)
  const head = map(beforeHead)
  let anchor = map(beforeAnchor)
  // A replacement can invalidate a selection. Never leave a different passage
  // selected for the next key to overwrite if a context match was ambiguous.
  const selected = (s: string, a: number, b: number) => s.slice(Math.min(a, b), Math.max(a, b))
  if (!saved.empty && selected(text, anchor, head) !== selected(idx.text, beforeAnchor, beforeHead)) {
    const width = beforeAnchor - beforeHead
    const candidate = head + width
    if (
      candidate >= 0 &&
      candidate <= text.length &&
      selected(text, candidate, head) === selected(idx.text, beforeAnchor, beforeHead)
    )
      anchor = candidate
    else anchor = head
  }
  const safe = restoredSelection(text, anchor, head, text)
  tx.setSelection(next.selection(safe.anchor, safe.head))
  return { tx, map }
}
