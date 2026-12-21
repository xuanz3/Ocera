import { useSyncExternalStore } from 'react'
import { recordWriting } from './statsLocal'
import { chapterWords, current, putText, registerDraftGuard, peerState } from './library'
import { appendJournal } from './storage'
import { editDelta, type EditHint, type JournalKey } from './storageJournal'
import { owner } from './RecoveryPresence'
type Draft = { project: string; chapter: string; text: string; words: number; log: JournalKey; step: number }
let batch = 0
let draft: Draft | undefined,
  idle = 0,
  force = 0,
  statusTimer = 0
let counter: Pick<Draft, 'chapter' | 'words'> | undefined
registerDraftGuard(() => !!draft)
const subs = new Set<() => void>()
function listen(fn: () => void) {
  subs.add(fn)
  return () => {
    subs.delete(fn)
  }
}
function publish() {
  subs.forEach((f) => f())
}
export const usePending = () => useSyncExternalStore(listen, () => !!draft)
export const useDraftWords = (chapterId: string) =>
  useSyncExternalStore(listen, () => (counter?.chapter === chapterId ? counter.words : undefined))
export function commitDraft() {
  if (!draft) return
  clearTimeout(force)
  force = 0
  clearTimeout(idle)
  const { project, chapter, text, words, log } = draft
  putText(project, chapter, text, words, undefined, log)
  draft = undefined
  counter = undefined
  clearTimeout(statusTimer)
  statusTimer = 0
  publish()
}
export function stage(project: string, chapter: string, text: string, delta: number, hint?: EditHint) {
  if (draft && (draft.project !== project || draft.chapter !== chapter)) commitDraft()
  const base = draft ? undefined : current(project).chapters.find((c) => c.id === chapter)
  const previous = draft?.text ?? base!.text
  const words = (draft?.words ?? chapterWords(base!)) + delta
  const started = !draft
  const log = draft?.log ?? { project, chapter, owner, batch: ++batch }
  const step = (draft?.step ?? 0) + 1
  const state = started ? peerState() : undefined
  draft = { project, chapter, text, words, log, step }
  const first = state
    ? { seed: previous, revision: state.revision, clean: !state.error && !state.pending }
    : undefined
  const edit = editDelta(previous, text, step, hint)
  void appendJournal(log, edit, first)
    .then((ok) => {
      // A new chapter may still be queued for its first durable write.
      if (!ok && draft?.log === log) commitDraft()
    })
    .catch(() => {
      window.dispatchEvent(new Event('ocera-recovery-unavailable'))
      if (draft?.log === log) commitDraft()
    })
  recordWriting(project, chapter, delta)
  // Mark as unsaved immediately. Animate the latest counter outside the input event.
  if (started) publish()
  if (!statusTimer)
    statusTimer = window.setTimeout(() => {
      statusTimer = 0
      if (draft) {
        counter = { chapter: draft.chapter, words: draft.words }
        publish()
      }
    }, 70)
  clearTimeout(idle)
  idle = window.setTimeout(commitDraft, 95)
  if (!force) force = window.setTimeout(commitDraft, 320)
}
// Commit before a different command can read or fork a project. No input delay.
window.addEventListener('pointerdown', commitDraft, true)
window.addEventListener('click', commitDraft, true)
window.addEventListener(
  'keydown',
  (e) => {
    if (!e.isComposing && (e.metaKey || e.ctrlKey || e.altKey || e.key === 'Tab' || e.key === 'Escape'))
      commitDraft()
  },
  true,
)
window.addEventListener('focusout', commitDraft, true)
document.addEventListener('visibilitychange', commitDraft, true)
window.addEventListener('pagehide', commitDraft, true)
window.addEventListener('beforeunload', commitDraft, true)
