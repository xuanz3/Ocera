import type { Chapter, Project } from './types.ts'
import { journalMark, type JournalMark } from './storageJournal.ts'

export type SaveJob = {
  rev: number
  checkpoint?: string
  mark?: JournalMark
  content: { full: Project } | { id: string; fields: Partial<Project>; chapters: (Chapter | string)[] }
}
export type SaveReply = { rev: number } | { error: string; name: string }
export type Saved = { project: Project; rev: number }

// React reuses unchanged objects. Only send changed fields and chapter order to
// the worker after the first commit, keeping large images and other texts out
// of the structured clone performed on the main thread.
export function saveJob(project: Project, rev: number, checkpoint?: string, base?: Saved): SaveJob {
  const mark = journalMark(project)
  if (!base || base.rev !== rev || base.project.id !== project.id) {
    return { rev, checkpoint, mark, content: { full: project } }
  }
  const previous = base.project
  const before = new Map(previous.chapters.map((chapter) => [chapter.id, chapter]))
  const chapters = project.chapters.map((ch) => (before.get(ch.id) === ch ? ch.id : ch))
  const keys = new Set([...Object.keys(previous), ...Object.keys(project)] as (keyof Project)[])
  const fields: Partial<Project> = {}
  for (const key of keys) {
    if (key !== 'chapters' && previous[key] !== project[key]) Object.assign(fields, { [key]: project[key] })
  }
  return { rev, checkpoint, mark, content: { id: project.id, fields, chapters } }
}

export function applyJob({ content, rev }: SaveJob, base?: Saved): Project {
  if ('full' in content) return content.full
  if (!base || base.rev !== rev || base.project.id !== content.id) throw Error('conflict')
  const previous = new Map(base.project.chapters.map((ch) => [ch.id, ch]))
  const chapters = content.chapters.map((ch) => {
    if (typeof ch !== 'string') return ch
    const row = previous.get(ch)
    if (!row) throw Error('无法恢复未修改的章节')
    return row
  })
  return { ...base.project, ...content.fields, chapters }
}
