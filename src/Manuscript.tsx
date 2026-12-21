import { useLayoutEffect, useRef } from 'react'
import { baseKeymap, splitBlock } from 'prosemirror-commands'
import { closeHistory, history, redo, undo } from 'prosemirror-history'
import { keymap } from 'prosemirror-keymap'
import { EditorState, TextSelection, type Transaction } from 'prosemirror-state'
import { EditorView } from 'prosemirror-view'
import { indexDocument, manuscriptDoc, plainSlice } from './editorModel'
import type { Chapter } from './types'
import { attachWritingMotion } from './writingMotion'
import { getMotion } from './motion'
import {
  paragraphCommand,
  rewriteDocument,
  nextHit,
  replaceMatches,
  type EditorCommand,
} from './editorCommands'
import {
  clickSelection,
  deleteGrapheme,
  continueIndent,
  deletePair,
  moveGrapheme,
  pairing,
  restoredSelection,
} from './editorInput'
import { EditorMarks, paragraphView, visibleLine } from './editorWindow'
import './manuscript.css'
import { QuickWords, type WordMenuAPI } from './QuickWords'
import type { Term } from './prose'

export type EditorAPI = {
  range: () => { from: number; to: number }
  quickWords: () => void
  read: () => string
  rewrite: (text: string) => void
  selectRange: (from: number, to: number) => void
  command: (kind: EditorCommand) => void
  undo: () => void
  redo: () => void
  insert: (s: string) => void
  move: (dir: -1 | 1) => void
  focus: () => void
  find: (q: string, back?: boolean) => boolean
  replace: (q: string, replacement: string, all: boolean) => void
}

// Keep only the current chapter undo stack when the writer yields to another page.
// A change from another window, recovery or chapter navigation invalidates it.
export type SessionHistory = { key: string; text: string; state: EditorState }
type Props = {
  memory?: { current: SessionHistory | null }
  projectId?: string
  chapter: Chapter
  onChange: (text: string, delta: number, change: { from: number; to: number; rebuild: boolean }) => void
  entries?: Term[]
  onSelection: (quote: string) => void
  onReady: (api: EditorAPI | null) => void
  highlights: string[]
  search: string
}

function restorePosition(key: string) {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || 'null')
    if ([saved?.anchor, saved?.head, saved?.top].every(Number.isSafeInteger)) return saved
  } catch {
    /* A blocked storage area must never prevent editing. */
  }
  return { anchor: 0, head: 0, top: 0 }
}

export default function Manuscript(props: Props) {
  const menu = useRef<WordMenuAPI>(null)
  const host = useRef<HTMLDivElement>(null)
  const callbacks = useRef(props)
  const update = useRef<(() => void) | null>(null)
  const { chapter, projectId } = props
  const key = 'ocera:cursor:' + [projectId, chapter.bookId, chapter.id].join(':')
  const names = JSON.stringify(props.highlights)
  useLayoutEffect(() => {
    callbacks.current = props
  })

  useLayoutEffect(() => {
    const element = host.current!
    const scroll = element.closest<HTMLElement>('.paper-scroll')
    const saved = restorePosition(key)
    if (saved.version !== chapter.modified)
      Object.assign(saved, restoredSelection(chapter.text, saved.anchor, saved.head))
    const plugins = [
      history(),
      keymap({
        'Mod-z': undo,
        'Shift-Mod-z': redo,
        'Mod-y': redo,
        'Ctrl-z': undo,
        'Shift-Ctrl-z': redo,
        'Ctrl-y': redo,
        'Shift-Enter': splitBlock,
      }),
      keymap(baseKeymap),
    ]
    const memory = props.memory
    const previous = memory?.current
    const session = previous?.key === key && previous.text === chapter.text ? previous.state : undefined
    if (memory) memory.current = null
    let doc = session?.doc ?? manuscriptDoc(chapter.text)
    let index = indexDocument(doc)
    const marks = new EditorMarks()
    let motion: ReturnType<typeof attachWritingMotion> | undefined
    let previousQuote: string | undefined
    let lastIncoming = chapter.text
    let saveTimer = 0,
      composeTimer = 0,
      scrollFrame = 0,
      restoreFrame = 0
    let composingUntil = 0
    let suggest = 0
    function cancelSuggestion() {
      clearTimeout(suggest)
      suggest = 0
      menu.current?.cancel()
    }
    function maybeSuggest() {
      if (!getMotion().suggestions || !view.hasFocus() || !view.state.selection.empty) return
      clearTimeout(suggest)
      suggest = window.setTimeout(() => {
        suggest = 0
        menu.current?.open(view, false)
      }, 165)
    }
    let selectedByClicks = 0
    let pendingRestore: string | undefined
    let large = largeDoc()
    element.classList.toggle('oc-large', large)
    let width = 0

    function sizeWindow() {
      const next = largeDoc()
      if (next !== large) {
        large = next
        element.classList.toggle('oc-large', large)
      }
      if (!large) return
      const style = getComputedStyle(view.dom)
      const unit = parseFloat(style.fontSize) + (parseFloat(style.letterSpacing) || 0)
      const columns = Math.max(1, Math.floor(view.dom.clientWidth / unit))
      if (columns !== width) {
        width = columns
        element.style.setProperty('--oc-cols', String(width))
      }
    }
    function largeDoc() {
      return doc.childCount >= 160 || index.text.length >= 10000
    }
    function visibleOffset() {
      if (!scroll || !large || doc.childCount <= 1) return index.offset(view.state.selection.head)
      const rect = scroll.getBoundingClientRect()
      const n = visibleLine(view.dom, rect.top + rect.height / 2)
      return index.start(n)
    }

    function refreshWindow() {
      scrollFrame = 0
      if (view.composing || index.text.length < 10000 || !scroll) return
      const rect = scroll.getBoundingClientRect()
      let center = visibleOffset()
      const line = index.line(center)
      const length = index.start(line + 1) - index.start(line)
      if (length > 4000) {
        const box = view.dom.getBoundingClientRect()
        const hit = view.posAtCoords({ left: box.left + box.width / 2, top: rect.top + rect.height / 2 })
        if (hit) center = index.offset(hit.pos)
      }
      if (marks.show(view.state, index, center)) view.updateState(view.state)
    }
    function onScroll() {
      scheduleSave()
      if (large && !scrollFrame) scrollFrame = requestAnimationFrame(refreshWindow)
    }
    function inputAction(kind: string, data?: string | null) {
      const config = getMotion()
      if (kind === 'insertText' && data && config.pairs) return pairing(view.state, data)
      if ((kind === 'deleteContentBackward' || kind === 'deleteContentForward') && config.pairs)
        return deletePair(view.state)
      if ((kind === 'insertParagraph' || kind === 'insertLineBreak') && config.autoIndent)
        return continueIndent(view.state)
    }

    function runCommand(kind: EditorCommand) {
      if (view.composing) return
      const tx = paragraphCommand(view.state, index, kind, getMotion().tabStyle)
      if (tx) {
        view.dispatch(closeHistory(tx).scrollIntoView())
        view.dispatch(closeHistory(view.state.tr))
      }
      view.focus()
    }

    function reportSelection(state: EditorState) {
      const { from, to } = state.selection
      const quote = from === to ? '' : index.text.slice(index.offset(from), index.offset(to))
      if (quote !== previousQuote) callbacks.current.onSelection(quote)
      previousQuote = quote
    }

    function persist() {
      clearTimeout(saveTimer)
      const { anchor, head } = view.state.selection
      const line =
        large && scroll && element.isConnected ? visibleLine(view.dom, scroll.getBoundingClientRect().top) : -1
      const cursor = {
        version: callbacks.current.chapter.modified,
        line,
        gap:
          line >= 0 && scroll
            ? view.dom.children[line]?.getBoundingClientRect().top - scroll.getBoundingClientRect().top
            : 0,
        anchor: index.offset(anchor),
        head: index.offset(head),
        top: Math.round(scroll?.scrollTop ?? 0),
      }
      try {
        localStorage.setItem(key, JSON.stringify(cursor))
      } catch {
        /* Storage is optional. */
      }
    }
    function scheduleSave() {
      clearTimeout(saveTimer)
      saveTimer = window.setTimeout(persist, 160)
    }

    const state =
      session ?? EditorState.create({ doc, plugins, selection: index.selection(saved.anchor, saved.head) })
    marks.configure(callbacks.current, state, index, saved.head)
    const view = new EditorView(element, {
      state,
      attributes: {
        dir: document.documentElement.dataset.direction || 'auto',
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': chapter.title,
        spellcheck: 'false',
      },
      decorations: () => marks.set,
      nodeViews: { paragraph: paragraphView },
      handleScrollToSelection: () => motion?.handleScroll() ?? false,
      handleKeyDown(editor, event) {
        if (
          editor.composing ||
          event.isComposing ||
          event.keyCode === 229 ||
          event.ctrlKey ||
          event.metaKey ||
          event.altKey ||
          performance.now() < composingUntil
        )
          return false
        if (event.key === 'Tab') {
          runCommand(event.shiftKey ? 'outdent' : 'indent')
          return true
        }
        if (event.key === 'Delete' && event.shiftKey) return false
        const command =
          event.key === 'Enter'
            ? 'insertParagraph'
            : event.key === 'Backspace'
              ? 'deleteContentBackward'
              : event.key === 'Delete'
                ? 'deleteContentForward'
                : ''
        const tx =
          command &&
          (inputAction(command) ??
            (event.key === 'Enter'
              ? undefined
              : deleteGrapheme(editor.state, event.key === 'Backspace' ? -1 : 1)))
        if (!tx) return false
        if (event.repeat && event.key !== 'Enter') tx.setMeta('oc-repeat-delete', true)
        editor.dispatch(tx.scrollIntoView())
        return true
      },
      clipboardTextParser: (text) => plainSlice(text),
      clipboardTextSerializer: (slice) => slice.content.textBetween(0, slice.content.size, '\n'),
      handlePaste(editor, event) {
        const data = event.clipboardData
        const text = data?.getData('text/plain') || data?.getData('text/uri-list')
        if (!text) return !!event.clipboardData
        editor.dispatch(
          editor.state.tr
            .replaceSelection(plainSlice(text))
            .setMeta('paste', true)
            .setMeta('uiEvent', 'paste')
            .scrollIntoView(),
        )
        return true
      },
      handleDOMEvents: {
        compositionstart() {
          cancelSuggestion()
          return false
        },
        mousedown(editor, event) {
          cancelSuggestion()
          selectedByClicks = 0
          if (
            event.button !== 0 ||
            event.detail < 2 ||
            editor.composing ||
            event.shiftKey ||
            event.altKey ||
            event.ctrlKey ||
            event.metaKey
          )
            return false
          const hit = editor.posAtCoords({ left: event.clientX, top: event.clientY })
          if (!hit) return false
          const caret = editor.coordsAtPos(hit.pos)
          const p = editor.state.doc.resolve(hit.pos)
          const previous =
            p.parentOffset > 0 &&
            event.clientX < caret.left &&
            event.clientY >= caret.top &&
            event.clientY <= caret.bottom
          const tx = clickSelection(editor.state, hit.pos - (previous ? 1 : 0), event.detail)
          if (!tx) return false
          selectedByClicks = event.detail
          event.preventDefault()
          editor.focus()
          editor.dispatch(tx)
          return true
        },
        mouseup(editor, event) {
          // A sequence begun on selected text can still collapse a newly
          // dispatched range on release in Chromium. Keep ordinary drag intact.
          const count = selectedByClicks
          selectedByClicks = 0
          if (!count || event.detail !== count || event.button !== 0 || editor.composing) return false
          event.preventDefault()
          return true
        },
        beforeinput(editor, event) {
          if (editor.composing || event.isComposing || !event.cancelable || performance.now() < composingUntil)
            return false
          const tr = inputAction(event.inputType, event.data)
          if (!tr) return false
          event.preventDefault()
          editor.dispatch(tr.scrollIntoView())
          return true
        },
        compositionend() {
          composingUntil = performance.now() + 35
          // Wait for ProseMirror to reconcile the IME's final DOM mutations.
          clearTimeout(composeTimer)
          composeTimer = window.setTimeout(() => {
            if (view.composing) return
            if (pendingRestore !== undefined) restoreText(pendingRestore)
            else {
              if (largeDoc() !== large) sizeWindow()
              marks.configure(callbacks.current, view.state, index, index.offset(view.state.selection.head))
              view.updateState(view.state)
              reportSelection(view.state)
              maybeSuggest()
            }
          }, 20)
          return false
        },
      },
      dispatchTransaction(tr: Transaction) {
        const next = view.state.apply(tr)
        const change = index.apply(tr)
        doc = next.doc
        marks.update(tr, next, index, change, view.composing)
        view.updateState(next)
        if (tr.docChanged && largeDoc() !== large && !view.composing) sizeWindow()
        motion?.update(tr)
        if (tr.docChanged && pendingRestore === undefined)
          callbacks.current.onChange(index.text, change.delta, change)
        if (tr.docChanged || tr.selectionSet) {
          cancelSuggestion()
          if (
            !view.composing &&
            change.delta > 0 &&
            change.delta < 32 &&
            !tr.getMeta('paste') &&
            !tr.getMeta('oc-word') &&
            !tr.getMeta('oc-rewrite')
          )
            maybeSuggest()
        }
        if (!view.composing) reportSelection(next)
        scheduleSave()
      },
    })

    motion = attachWritingMotion(view, scroll)
    sizeWindow()
    const resize =
      typeof ResizeObserver === 'function'
        ? new ResizeObserver(() => {
            if (!view.composing) sizeWindow()
          })
        : null
    resize?.observe(view.dom)
    function restoreText(text: string) {
      cancelSuggestion()
      pendingRestore = undefined
      const { anchor, head } = view.state.selection
      const safe = restoredSelection(text, index.offset(anchor), index.offset(head), index.text)
      doc = manuscriptDoc(text)
      index = indexDocument(doc)
      const next = EditorState.create({ doc, plugins, selection: index.selection(safe.anchor, safe.head) })
      const center = index.offset(next.selection.head)
      if (!marks.configure(callbacks.current, next, index, center)) marks.refresh(next, index, center)
      view.updateState(next)
      sizeWindow()
      motion?.refresh()
      reportSelection(next)
      scheduleSave()
    }

    update.current = () => {
      const incoming = callbacks.current.chapter
      const changed = incoming.text !== lastIncoming
      lastIncoming = incoming.text
      if (changed && incoming.text !== index.text) {
        if (view.composing) pendingRestore = incoming.text
        else restoreText(incoming.text)
      } else if (
        !view.composing &&
        marks.configure(callbacks.current, view.state, index, index.offset(view.state.selection.head))
      ) {
        view.updateState(view.state)
        if (large && !scrollFrame) scrollFrame = requestAnimationFrame(refreshWindow)
      }
      if (view.dom.getAttribute('aria-label') !== incoming.title)
        view.dom.setAttribute('aria-label', incoming.title)
    }

    function reveal(pos: number) {
      if (!scroll) return
      const cursor = view.coordsAtPos(pos)
      const bounds = scroll.getBoundingClientRect()
      if (cursor.top < bounds.top || cursor.bottom > bounds.bottom) {
        scroll.scrollTop += cursor.top - bounds.top - scroll.clientHeight / 3
      }
    }

    function step(q: string, back = false, includeCurrent = false) {
      const { from, to } = view.state.selection
      return nextHit(index, q, index.offset(back || includeCurrent ? from : to), back)
    }

    const api: EditorAPI = {
      range: () => ({
        from: index.offset(view.state.selection.from),
        to: index.offset(view.state.selection.to),
      }),
      quickWords() {
        if (view.isDestroyed || view.composing) return
        clearTimeout(suggest)
        // Shift+Arrow can update the DOM just before the selectionchange event.
        // Read it once while focus is still here, before opening the search field.
        const sel = view.hasFocus() && view.dom.ownerDocument.getSelection()
        if (
          sel &&
          sel.rangeCount === 1 &&
          sel.anchorNode &&
          sel.focusNode &&
          view.dom.contains(sel.anchorNode) &&
          view.dom.contains(sel.focusNode)
        ) {
          const { doc, selection } = view.state
          const anchor = view.posAtDOM(sel.anchorNode, sel.anchorOffset)
          const head = view.posAtDOM(sel.focusNode, sel.focusOffset)
          if (anchor !== selection.anchor || head !== selection.head) {
            view.dispatch(
              view.state.tr.setSelection(TextSelection.between(doc.resolve(anchor), doc.resolve(head))),
            )
          }
        }
        menu.current?.open(view, true)
      },
      read: () => index.text,
      selectRange(from, to) {
        if (view.composing || !Number.isFinite(from) || !Number.isFinite(to)) return
        view.dispatch(view.state.tr.setSelection(index.selection(Math.trunc(from), Math.trunc(to))))
        view.focus()
        reveal(view.state.selection.head)
      },
      command: runCommand,
      rewrite(text) {
        if (view.composing || pendingRestore !== undefined || performance.now() < composingUntil) return
        const result = rewriteDocument(view.state, index, text)
        if (!result) return
        const anchor = scroll ? visibleLine(view.dom, scroll.getBoundingClientRect().top) : 0
        const before = view.dom.children[anchor]?.getBoundingClientRect().top
        const offset = result.map(index.start(anchor))
        motion?.cancelFollow()
        view.dispatch(closeHistory(result.tx).setMeta('oc-rewrite', true))
        view.dispatch(closeHistory(view.state.tr))
        if (scroll && before !== undefined) {
          const after = view.dom.children[index.line(offset)]?.getBoundingClientRect().top
          if (after !== undefined) scroll.scrollTop += after - before
        }
        motion?.refresh()
      },
      undo() {
        if (!view.composing) undo(view.state, view.dispatch)
      },
      redo() {
        if (!view.composing) redo(view.state, view.dispatch)
      },
      move(dir) {
        if (view.composing) return
        view.dispatch(moveGrapheme(view.state, dir))
        view.focus()
      },
      focus() {
        view.focus()
      },
      insert(text) {
        if (view.composing) return
        const tx = inputAction(text === '\n' ? 'insertParagraph' : 'insertText', text)
        view.dispatch((tx ?? view.state.tr.replaceSelection(plainSlice(text))).scrollIntoView())
        view.focus()
      },
      find(q, back) {
        if (view.composing || !q) return false
        const m = step(q, back)
        if (!m) return false
        view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, m.from, m.to)))
        reveal(m.from)
        return true
      },
      replace(q, replacement, all) {
        if (view.composing || !q) return
        const hit = all ? undefined : step(q, false, true)
        const tr = all
          ? replaceMatches(view.state, index, q, replacement)
          : hit
            ? view.state.tr.replace(hit.from, hit.to, plainSlice(replacement))
            : undefined
        if (!tr) return
        if (hit) tr.setSelection(TextSelection.create(tr.doc, tr.mapping.map(hit.to)))
        const after = tr.selection.head
        view.dispatch(closeHistory(tr))
        view.dispatch(closeHistory(view.state.tr))
        reveal(after)
      },
    }
    if (scroll) {
      scroll.scrollTop = saved.top
      const restoreAnchor = () => {
        if (
          !large ||
          saved.top <= 0 ||
          !Number.isInteger(saved.line) ||
          !Number.isFinite(saved.gap) ||
          view.hasFocus()
        )
          return
        const node = view.dom.children[saved.line]
        if (node)
          scroll.scrollTop += node.getBoundingClientRect().top - scroll.getBoundingClientRect().top - saved.gap
      }
      restoreAnchor()
      restoreFrame = requestAnimationFrame(() => {
        restoreAnchor()
        onScroll()
      })
    }
    scroll?.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('pagehide', persist)
    document.addEventListener('visibilitychange', persist)
    callbacks.current.onReady(api)
    reportSelection(state)
    return () => {
      persist()
      clearTimeout(composeTimer)
      clearTimeout(suggest)
      cancelAnimationFrame(scrollFrame)
      cancelAnimationFrame(restoreFrame)
      resize?.disconnect()
      motion?.destroy()
      scroll?.removeEventListener('scroll', onScroll)
      window.removeEventListener('pagehide', persist)
      document.removeEventListener('visibilitychange', persist)
      update.current = null
      callbacks.current.onReady(null)
      if (memory) memory.current = { key, text: index.text, state: view.state }
      view.destroy()
    }
  }, [key])

  useLayoutEffect(() => {
    update.current?.()
  }, [chapter.text, chapter.title, names, props.search])
  return (
    <>
      <div className="oc-manuscript" ref={host} />
      {props.entries && <QuickWords key={key} ref={menu} entries={props.entries} />}
    </>
  )
}
