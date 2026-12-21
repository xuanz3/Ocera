import { Schema, Slice, type Node as PMNode } from 'prosemirror-model'
import { TextSelection, type Transaction } from 'prosemirror-state'

const schema = new Schema({
  nodes: {
    doc: { content: 'paragraph+' },
    paragraph: {
      content: 'text*',
      parseDOM: [
        { tag: 'p', preserveWhitespace: 'full' },
        { tag: 'div', preserveWhitespace: 'full' },
      ],
      toDOM: () => ['p', 0],
    },
    text: { inline: true },
  },
})

export function manuscriptDoc(text: string) {
  return schema.node(
    'doc',
    null,
    text.split('\n').map((line) => schema.node('paragraph', null, line ? schema.text(line) : undefined)),
  )
}

export function plainSlice(text: string) {
  if (!text) return Slice.empty
  return new Slice(manuscriptDoc(text.replace(/\r\n?/g, '\n')).content, 1, 1)
}

function count(text: string) {
  let n = 0
  for (const ch of text) if (!/\s/.test(ch)) n++
  return n
}

export function literalPattern(terms: string[], caseSensitive = false) {
  const list = [...new Set(terms.filter(Boolean))].sort((a, b) => b.length - a.length)
  if (!list.length) return null
  const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(list.map(escape).join('|'), caseSensitive ? 'gu' : 'giu')
}

// A paragraph break occupies two ProseMirror positions but one plain-text offset.
// Update only the edited text and the affected paragraph starts while typing.
export function indexDocument(doc: PMNode) {
  let text = doc.textBetween(0, doc.content.size, '\n')
  let starts: number[] = []
  doc.forEach((_, offset, index) => starts.push(offset - index))

  function line(point: number, pm = false) {
    let lo = 0,
      hi = starts.length
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (starts[mid] + (pm ? mid + 1 : 0) <= point) lo = mid
      else hi = mid
    }
    return lo
  }

  function pos(offset: number) {
    const clamped = Math.max(0, Math.min(offset, text.length))
    return clamped + line(clamped) + 1
  }
  function offset(position: number) {
    return Math.min(text.length, Math.max(0, position - line(position, true) - 1))
  }
  function selection(anchor: number, head: number) {
    return TextSelection.create(doc, pos(anchor), pos(head))
  }
  function scan(pattern: RegExp | null, from = 0, to = text.length) {
    if (!pattern) return []
    return Array.from(text.slice(from, to).matchAll(pattern), (match) => ({
      from: pos(from + match.index!),
      to: pos(from + match.index! + match[0].length),
    }))
  }
  function matches(terms: string[], caseSensitive = false) {
    return scan(literalPattern(terms, caseSensitive))
  }

  function rebuild(next: PMNode) {
    const old = text
    doc = next
    text = doc.textBetween(0, doc.content.size, '\n')
    starts = []
    doc.forEach((_, offset, index) => starts.push(offset - index))
    return { from: 0, to: text.length, delta: count(text) - count(old), rebuild: true }
  }

  function apply(tr: Transaction) {
    // Complex structural operations and bulk replacements can have many overlapping
    // step maps. Reindex once for those operations rather than once per step.
    if (!tr.docChanged) return { from: 0, to: 0, delta: 0, rebuild: false }
    if (tr.before !== doc || tr.mapping.maps.length !== 1) return rebuild(tr.doc)
    const ranges: number[][] = []
    tr.mapping.maps[0].forEach((a, b, c, d) => ranges.push([a, b, c, d]))
    if (ranges.length !== 1) return rebuild(tr.doc)
    const [a, b, c, d] = ranges[0]
    const from = offset(a),
      oldEnd = offset(b)
    if (a !== c || pos(from) !== a || pos(oldEnd) !== b || !tr.doc.resolve(d).depth) return rebuild(tr.doc)
    const added = tr.doc.textBetween(c, d, '\n')
    const to = from + added.length
    const first = line(from),
      last = line(oldEnd)
    const newLines: number[] = []
    for (let n = added.indexOf('\n'); n !== -1; n = added.indexOf('\n', n + 1)) newLines.push(from + n + 1)
    if (starts.length + newLines.length - (last - first) !== tr.doc.childCount) return rebuild(tr.doc)
    // Include adjacent code units so even replacement inside a surrogate pair
    // yields the same count as iterating the entire new text by code point.
    const x = Math.max(0, from - 1)
    const delta =
      count(text.slice(x, from) + added + text.slice(oldEnd, oldEnd + 1)) - count(text.slice(x, oldEnd + 1))
    const shift = to - oldEnd
    if (shift) for (let i = last + 1; i < starts.length; i++) starts[i] += shift
    if (last !== first || newLines.length) {
      if (newLines.length > 8192) starts = starts.slice(0, first + 1).concat(newLines, starts.slice(last + 1))
      else starts.splice(first + 1, last - first, ...newLines)
    }
    doc = tr.doc
    text = text.slice(0, from) + added + text.slice(oldEnd)
    return { from, to, delta, rebuild: false }
  }
  return {
    get text() {
      return text
    },
    line,
    start: (i: number) => starts[i] ?? text.length,
    pos,
    offset,
    selection,
    scan,
    matches,
    apply,
  }
}

export type DocumentIndex = ReturnType<typeof indexDocument>
