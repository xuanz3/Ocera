import type { Node as PMNode } from 'prosemirror-model'
import { Decoration, DecorationSet, type NodeView } from 'prosemirror-view'
import type { EditorState, Transaction } from 'prosemirror-state'
import { literalPattern, type DocumentIndex } from './editorModel.ts'

type Settings = { highlights: string[]; search: string }
const radius = 5000
const margin = 1400

// Keep native document semantics for keyboard, IME, spellcheck and text selection.
// Browsers may skip the layout of offscreen paragraphs, but no text nodes are removed.
export function paragraphView(node: PMNode): NodeView {
  const dom = document.createElement('p')
  let estimate = 0
  function sync(n: PMNode) {
    const text = n.textContent
    dom.classList.toggle('oc-manual-indent', /^[\t \u3000]/.test(text))
    // Measured visible paragraphs do not need an intrinsic height update
    // for every keystroke. Keep estimates close for the next offscreen layout.
    if (!estimate || Math.abs(text.length - estimate) >= 8 || (!text && estimate !== 1)) {
      estimate = Math.max(1, text.length)
      dom.style.setProperty('--oc-length', String(estimate))
    }
  }
  sync(node)
  return {
    dom,
    contentDOM: dom,
    update(next) {
      if (next.type !== node.type) return false
      if (next !== node) sync(next)
      node = next
      return true
    },
  }
}

export function visibleLine(editor: HTMLElement, y: number) {
  const children = editor.children
  let low = 0,
    high = children.length - 1
  while (low < high) {
    const mid = (low + high) >> 1
    if (children[mid].getBoundingClientRect().bottom < y) low = mid + 1
    else high = mid
  }
  return low
}

type Edit = ReturnType<DocumentIndex['apply']>

// Only keep marks near the viewport. Entering an unmarked region creates a
// fresh window. Inside it, typing remaps existing marks and rescans touched lines.
export class EditorMarks {
  set = DecorationSet.empty
  private start = 0
  private end = 0
  private names: RegExp | null = null
  private query: RegExp | null = null
  private context = 0
  private multiline = false
  private matches = DecorationSet.empty
  private needsRefresh = false
  private signature = ''

  private collect(index: DocumentIndex, from: number, to: number) {
    const found: Decoration[] = []
    for (const hit of index.scan(this.names, from, to))
      found.push(Decoration.inline(hit.from, hit.to, { class: 'oc-name' }))
    for (const hit of index.scan(this.query, from, to))
      found.push(Decoration.inline(hit.from, hit.to, { class: 'oc-hit' }, { search: true }))
    return found
  }

  private selected(state: EditorState) {
    const { from, to, empty } = state.selection
    this.set = this.matches
    if (
      this.query &&
      !empty &&
      this.matches.find(from, to, (s) => s.search).some((d) => d.from === from && d.to === to)
    ) {
      this.set = this.matches.add(state.doc, [Decoration.inline(from, to, { class: 'current' })])
    }
  }

  configure(settings: Settings, state: EditorState, index: DocumentIndex, center: number) {
    const signature = JSON.stringify([settings.highlights, settings.search])
    if (this.signature === signature && !this.needsRefresh) return false
    this.signature = signature
    this.names = literalPattern(settings.highlights, true)
    this.query = literalPattern([settings.search])
    this.multiline = settings.search.includes('\n') || settings.highlights.some((value) => value.includes('\n'))
    this.context = settings.highlights.reduce((size, s) => Math.max(size, s.length), settings.search.length)
    this.refresh(state, index, center)
    return true
  }

  refresh(state: EditorState, index: DocumentIndex, center: number) {
    center = Math.max(0, Math.min(center, index.text.length))
    const full = index.text.length <= radius * 2
    const from = full ? 0 : Math.max(0, center - radius - this.context)
    const to = full ? index.text.length : Math.min(index.text.length, center + radius + this.context)
    this.start = index.pos(from)
    this.end = index.pos(to)
    this.matches = DecorationSet.create(state.doc, this.collect(index, from, to))
    this.needsRefresh = false
    this.selected(state)
  }

  show(state: EditorState, index: DocumentIndex, center: number) {
    if (!this.names && !this.query) return false
    if (
      (this.start > 1 && center < index.offset(this.start) + margin) ||
      (this.end < state.doc.content.size - 1 && center > index.offset(this.end) - margin)
    ) {
      this.refresh(state, index, center)
      return true
    }
    return false
  }

  update(tr: Transaction, state: EditorState, index: DocumentIndex, change: Edit, composing: boolean) {
    if (!this.names && !this.query) return
    if (composing) {
      this.needsRefresh = true
      if (tr.docChanged) this.set = this.set.map(tr.mapping, state.doc)
      return
    }
    if (this.needsRefresh || change.rebuild || (tr.docChanged && this.multiline)) {
      this.refresh(state, index, index.offset(state.selection.head))
      return
    }
    if (tr.docChanged) {
      this.start = tr.mapping.map(this.start, -1)
      this.end = tr.mapping.map(this.end, 1)
      const start = index.offset(this.start),
        end = index.offset(this.end)
      if (end - start > radius * 3 + 2 * this.context || change.from < start || change.to > end) {
        this.refresh(state, index, change.from)
        return
      }
      this.matches = this.matches.map(tr.mapping, state.doc)
      // Rescan whole short paragraphs to keep adjacent literal matches stable.
      // A single extremely long paragraph is clipped to the active window.
      const left = Math.max(start, index.start(index.line(Math.max(0, change.from - this.context))))
      const right = Math.min(end, index.start(index.line(change.to + this.context) + 1))
      const a = index.pos(left),
        b = index.pos(right)
      const obsolete = this.matches.find(a, b).filter((d) => d.to > a && d.from < b)
      this.matches = this.matches.remove(obsolete).add(state.doc, this.collect(index, left, right))
    }
    if (!tr.docChanged && !tr.selectionSet) return
    if (
      tr.selectionSet &&
      !state.selection.empty &&
      this.show(state, index, index.offset(state.selection.from))
    )
      return
    this.selected(state)
  }
}
