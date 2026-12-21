import { TextSelection, type EditorState } from 'prosemirror-state'
import { plainSlice } from './editorModel.ts'

const pairs = new Map([
  ['“', '”'],
  ['‘', '’'],
  ['「', '」'],
  ['『', '』'],
  ['《', '》'],
  ['〈', '〉'],
  ['（', '）'],
  ['【', '】'],
  ['〔', '〕'],
  ['〖', '〗'],
  ['［', '］'],
  ['｛', '｝'],
  ['(', ')'],
  ['[', ']'],
  ['{', '}'],
  ['"', '"'],
  ["'", "'"],
])
const closers = new Set(pairs.values())
const segmenter =
  typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null

// Old offsets alone can select unrelated words after replacing a chapter.
export function restoredSelection(text: string, anchor: number, head: number, original?: string) {
  const low = Math.min(anchor, head)
  const high = Math.max(anchor, head)
  if (
    low < high &&
    low >= 0 &&
    high <= text.length &&
    original !== undefined &&
    text.slice(low, high) === original.slice(low, high)
  )
    return { anchor, head }
  const clamp = Math.max(0, Math.min(head, text.length))
  const part = segmenter?.segment(text).containing(clamp)
  const pos = part?.index ?? (/^[\uDC00-\uDFFF]$/.test(text[clamp] ?? '') && clamp ? clamp - 1 : clamp)
  return { anchor: pos, head: pos }
}

export function pairing(state: EditorState, ch: string) {
  if (ch.length !== 1) return
  const { selection } = state
  const { empty, $from } = selection
  const offset = $from.parentOffset
  const line = $from.parent.textContent
  const closing = pairs.get(ch)
  if (empty && closers.has(ch) && line[offset] === ch) {
    return state.tr.setSelection(TextSelection.create(state.doc, selection.from + 1))
  }
  if (!closing) return
  // Keep contractions and measurements literal, e.g. don't, 6'2".
  if (empty && (ch === "'" || ch === '"') && /[\p{Script=Latin}\p{Number}]/u.test(line[offset - 1] ?? ''))
    return
  const from = Math.max(1, selection.from)
  const to = Math.min(state.doc.content.size - 1, selection.to)
  const tx = state.tr
  if (empty) tx.insertText(ch + closing, from)
  else tx.insertText(closing, to).insertText(ch, from)
  const backward = selection.anchor > selection.head
  return tx.setSelection(TextSelection.create(tx.doc, (backward ? to : from) + 1, (backward ? from : to) + 1))
}

export function deletePair(state: EditorState) {
  const { empty, $from, from } = state.selection
  if (!empty || !$from.parentOffset) return
  const text = $from.parent.textContent
  const i = $from.parentOffset
  if (i >= text.length || pairs.get(text[i - 1]) !== text[i]) return
  return state.tr.delete(from - 1, from + 1)
}

export function continueIndent(state: EditorState) {
  const { $from } = state.selection
  if (!$from.depth || !$from.parentOffset) return
  const indent = $from.parent.textContent.match(/^[\t \u3000]+/)?.[0]
  if (!indent) return
  // A CSS first-line indent never becomes part of the manuscript.
  return state.tr.replaceSelection(plainSlice('\n' + indent.slice(0, $from.parentOffset)))
}

export function moveGrapheme(state: EditorState, direction: -1 | 1) {
  const { empty, from, to, $head } = state.selection
  let target = direction === -1 ? Math.max(1, from) : Math.min(to, state.doc.content.size - 1)
  if (empty) {
    const text = $head.parent.textContent,
      i = $head.parentOffset
    if (direction === -1 && i === 0) target = Math.max(1, from - 2)
    else if (direction === 1 && i === text.length) target = Math.min(state.doc.content.size - 1, to + 2)
    else {
      const [left, right] = bounds(text, direction < 0 ? i - 1 : i)
      target = $head.start() + (direction < 0 ? left : right)
    }
  }
  return state.tr.setSelection(TextSelection.create(state.doc, target)).scrollIntoView()
}

// One physical repeat deletes exactly one grapheme, or one paragraph break.
// Common adjacent CJK/ASCII characters never need to allocate a Segments view.
function simple(code: number) {
  return (
    code <= 127 ||
    (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0x3000 && code <= 0x301f) ||
    (code >= 0xff01 && code <= 0xff60)
  )
}
function bounds(text: string, i: number) {
  const code = text.charCodeAt(i)
  if (
    simple(code) &&
    (i === 0 || simple(text.charCodeAt(i - 1))) &&
    (i + 1 === text.length || simple(text.charCodeAt(i + 1)))
  )
    return [i, i + 1]
  const cluster = segmenter?.segment(text).containing(i)
  if (cluster) return [cluster.index, cluster.index + cluster.segment.length]
  const start = code >= 0xdc00 && code <= 0xdfff && i > 0 ? i - 1 : i
  return [start, start + ((text.codePointAt(start) ?? 0) > 0xffff ? 2 : 1)]
}

export function deleteGrapheme(state: EditorState, dir: -1 | 1) {
  const { empty, $head, head } = state.selection
  if (!empty) return state.tr.deleteSelection()
  if (!$head.depth) return
  const i = $head.parentOffset + (dir < 0 ? -1 : 0)
  const text = $head.parent.textContent
  if (i < 0 || i >= text.length) {
    const next = head + dir * 2
    if (next < 1 || next >= state.doc.content.size) return
    return state.tr.delete(Math.min(head, next), Math.max(head, next))
  }
  const [a, b] = bounds(text, i)
  return state.tr.delete($head.start() + a, $head.start() + b)
}

const delimiter = /[\p{P}\p{Zl}\p{Zp}]/u
export function clickSelection(state: EditorState, pos: number, count: number) {
  const p = state.doc.resolve(pos)
  if (count < 2 || !p.depth) return
  const text = p.parent.textContent
  if (!text) return
  let [a, b] = bounds(text, Math.min(text.length - 1, p.parentOffset))
  if (count === 3) {
    if (delimiter.test(text.slice(a, b))) {
      // Prefer the clause immediately before a closing punctuation mark,
      // or the one after an opening mark.
      if (a > 0 && !delimiter.test(text[a - 1])) b = a
      else if (b < text.length && !delimiter.test(text[b])) a = b
    }
    while (a > 0 && !delimiter.test(text[a - 1])) a--
    while (b < text.length && !delimiter.test(text[b])) b++
    while (a + 1 < b && /\s/.test(text[a])) a++
    while (b - 1 > a && /\s/.test(text[b - 1])) b--
  } else if (count >= 4) {
    a = 0
    b = text.length
  }
  return state.tr.setSelection(TextSelection.create(state.doc, p.start() + a, p.start() + b))
}

export type InputPace = 'slow' | 'normal' | 'fast' | 'rapid' | 'ime'
export function recentPace(interval: number, ime = false): InputPace {
  if (ime) return 'ime'
  return interval < 46 ? 'rapid' : interval < 95 ? 'fast' : interval < 210 ? 'normal' : 'slow'
}
