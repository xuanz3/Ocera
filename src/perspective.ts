import { facts, ordered, position } from './story.ts'
import type { Chapter, EventRecord, Project } from './types.ts'

export type Viewpoint = 'author' | 'reader' | { personId: string }

// Reading order and story time are separate. A reveal in one book never
// assumes the reader has already read another book in the same world.
export function canSeeEvent(p: Project, at: Chapter | undefined, e: EventRecord, who: Viewpoint): boolean {
  if (who === 'author') return ordered(p, at, e.chapterId, e.time) === true
  if (!at || at.deleted) return false
  const audience = who === 'reader' ? '' : who.personId
  if (who !== 'reader' && (!audience || position(p.people, audience) < 0)) return false
  const current = position(p.chapters, at.id)
  if (current < 0 || p.chapters[current].deleted) return false
  const here = p.chapters[current]

  function reached(chapterId: string) {
    if (!chapterId) return false
    const index = position(p.chapters, chapterId)
    if (index < 0 || p.chapters[index].deleted) return false
    const source = p.chapters[index]
    const sameBook = source.bookId === here.bookId
    if (who === 'reader') return sameBook && index <= current
    if (source.day != null && here.day != null && source.day !== here.day) return source.day < here.day
    // Chapter order breaks ties inside a book only. A tie across books
    // does not establish whether a character has learned the news yet.
    return sameBook && index <= current
  }

  if (e.reveals === undefined) return who === 'reader' && reached(e.chapterId)
  return e.reveals.some((rule) => rule.personId === audience && reached(rule.chapterId))
}

export function viewpointFacts(p: Project, at: Chapter | undefined, person: string, who: Viewpoint) {
  if (who === 'author') return facts(p, at, person)
  // Filter first: a hidden change must neither erase a known value nor put
  // its field name in the uncertainty list.
  const events = p.events.filter((e) => e.personId === person && e.field && canSeeEvent(p, at, e, who))
  const here = at && p.chapters[position(p.chapters, at.id)]
  return facts({ ...p, events }, here, person)
}
