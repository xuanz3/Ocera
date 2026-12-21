import type { Project } from './types.ts'
import { changedSpan } from './historyDiff.ts'

// These values live exclusively in the device database. They are never added
// to project objects, backups, the peer protocol or localStorage.
export type JournalKey = { project: string; chapter: string; owner: string; batch: number }
export type JournalMark = JournalKey & { recover?: boolean }
export type JournalEntry = JournalKey & { date: number; baseRev: number; seed?: string }
export type JournalEdit = { step: number; start: number; cut: number; add: string; length: number }
export type EditHint = { from: number; to: number; rebuild: boolean }
export type Rescue = JournalKey & {
  date: number
  saved: string
  text: string
  title: string
  name: string
  bookTitle: string
}

const marks = new WeakMap<Project, JournalMark>()
export const journalMark = (project: Project) => marks.get(project)
export function markJournal(project: Project, mark?: JournalMark) {
  if (mark) marks.set(project, mark)
}
export const logKey = (key: JournalKey) => [key.project, key.chapter, key.owner, key.batch]
export const logRange = (path: (string | number)[]) => IDBKeyRange.bound(path, [...path, []], false, true)

export function editDelta(previous: string, text: string, step: number, hint?: EditHint): JournalEdit {
  const length = previous.length
  if (hint && !hint.rebuild) {
    const { from, to } = hint
    const cut = length - text.length + to - from
    if (
      Number.isSafeInteger(from) &&
      Number.isSafeInteger(to) &&
      from >= 0 &&
      to >= from &&
      to <= text.length &&
      cut >= 0 &&
      from + cut <= length
    )
      return { step, start: from, cut, add: text.slice(from, to), length }
  }
  const { start, before, after } = changedSpan(previous, text)
  return { step, start, cut: before.length, add: after, length }
}

export function replayEdits(seed: string, events: JournalEdit[]): string | undefined {
  let text = seed,
    seq = 0
  for (const edit of events) {
    const { start, cut, add, length, step } = edit
    if (
      step !== ++seq ||
      text.length !== length ||
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(cut) ||
      start < 0 ||
      cut < 0 ||
      start + cut > length ||
      typeof add !== 'string'
    )
      return
    text = text.slice(0, start) + add + text.slice(start + cut)
  }
  return text
}
