import { canSeeEvent, viewpointFacts, type Viewpoint } from './perspective.ts'
import type { Chapter, EventRecord, Project } from './types.ts'

export function replayBook(p: Project, bookId: string, at?: Chapter) {
  const chapters = p.chapters.filter((ch) => ch.bookId === bookId && !ch.deleted)
  const order = new Map(chapters.map((ch, i) => [ch.id, i]))
  const cutoff = at ? (order.get(at.id) ?? -1) : -1
  const entries = p.events.filter((e) => order.has(e.chapterId))
  const names = new Map(p.people.map((h) => [h.id, h.name]))
  return { p, chapters, order, cutoff, entries, names }
}
export type ReplayBook = ReturnType<typeof replayBook>
export type ReplayEvent = {
  id: string
  title: string
  person: string
  source: number
  chapterId: string
  known: string[]
  newlyKnown: string[]
  quote: string
}
export type ReplayFact = {
  id: string
  person: string
  field: string
  before?: string
  after: string
  changed: boolean
  chapterId: string
  source: number
  quote: string
}

function visible(book: ReplayBook, index: number, e: EventRecord, who: Viewpoint) {
  const here = book.chapters[index]
  if (!here || (book.order.get(e.chapterId) ?? Infinity) > index) return false
  // A flashback may have an earlier world date, but revealing it before its
  // chapter was selected would disclose a future scene. Enforce both gates.
  if (who !== 'author' && e.reveals !== undefined) {
    const audience = who === 'reader' ? '' : who.personId
    if (!e.reveals.some((r) => r.personId === audience && (book.order.get(r.chapterId) ?? Infinity) <= index))
      return false
  }
  return canSeeEvent(book.p, here, e, who)
}

function state(book: ReplayBook, index: number, who: Viewpoint) {
  const events = new Map<string, EventRecord>()
  const byPerson = new Map<string, EventRecord[]>()
  const facts = new Map<string, EventRecord>()
  const at = book.chapters[index]
  if (at) {
    for (const e of book.entries) {
      if (!visible(book, index, e, who)) continue
      events.set(e.id, e)
      if (!e.field) continue
      if (!byPerson.has(e.personId)) byPerson.set(e.personId, [])
      byPerson.get(e.personId)!.push(e)
    }
    for (const [person, records] of byPerson) {
      const view = viewpointFacts({ ...book.p, events: records }, at, person, who)
      for (const [field, e] of view.result) facts.set(JSON.stringify([person, field]), e)
    }
  }
  return { events, facts }
}

export function replayFrame(book: ReplayBook, index: number, who: Viewpoint, includePrior = false) {
  const here = book.chapters[index]
  const before = state(book, index - 1, who),
    current = state(book, index, who)
  const events: ReplayEvent[] = [],
    facts: ReplayFact[] = []
  const cast = new Set<string>()
  if (typeof who === 'object' && current.events.size) cast.add(who.personId)
  if (who === 'author')
    for (let i = 0; i <= index && i < book.chapters.length; i++)
      for (const id of book.chapters[i].people) cast.add(id)
  for (const e of current.events.values()) {
    if (e.personId) cast.add(e.personId)
    const known: string[] = []
    const newlyKnown: string[] = []
    const seen = before.events.has(e.id)
    if (who === 'author') {
      if (visible(book, index, e, 'reader')) {
        known.push('读者')
        if (seen && !visible(book, index - 1, e, 'reader')) newlyKnown.push('读者')
      }
      const candidates = new Set(e.reveals?.map((rule) => rule.personId).filter(Boolean))
      for (const personId of candidates) {
        const name = book.names.get(personId)
        if (name && visible(book, index, e, { personId })) {
          known.push(name)
          if (seen && !visible(book, index - 1, e, { personId })) newlyKnown.push(name)
          cast.add(personId)
        }
      }
    }
    if (seen && !newlyKnown.length && !includePrior) continue
    events.push({
      id: e.id,
      title: e.title,
      source: book.order.get(e.chapterId)!,
      chapterId: e.chapterId,
      person: book.names.get(e.personId) ?? '',
      known,
      newlyKnown,
      quote: who === 'author' ? e.quote : '',
    })
  }
  for (const [key, e] of current.facts) {
    const prev = before.facts.get(key)
    facts.push({
      id: e.id,
      field: e.field,
      person: book.names.get(e.personId) ?? '',
      before: prev?.value,
      after: e.value,
      changed: !prev || prev.value !== e.value,
      chapterId: e.chapterId,
      source: book.order.get(e.chapterId)!,
      quote: who === 'author' ? e.quote : '',
    })
  }
  // Only return fields which this viewpoint is allowed to paint, including
  // inside collapsed panels and accessibility labels.
  return {
    title: who === 'author' ? (here?.title ?? '') : '',
    events,
    facts,
    cast: book.p.people.filter((h) => cast.has(h.id)).map(({ id, name }) => ({ id, name })),
  }
}
