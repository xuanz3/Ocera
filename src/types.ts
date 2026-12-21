export type ProfileField = { group: string; label: string; value: string; unlisted?: boolean }
export type Person = {
  id: string
  name: string
  role: string
  bio: string
  avatar?: string
  aliases?: string
  profile?: ProfileField[]
}
export type Place = {
  id: string
  name: string
  bio: string
  x: number
  y: number
  image?: string
  mapKind?: string
  heightM?: number
  district?: boolean
}
export type Clue = {
  id: string
  title: string
  note: string
  chapterId: string
  quote: string
  resolvedId?: string
}
export type EventRecord = {
  id: string
  chapterId: string
  title: string
  personId: string
  field: string
  value: string
  quote: string
  time?: number
  /** Missing uses the chapter's default reader disclosure. Empty list means author only. */
  reveals?: { personId: string; chapterId: string }[]
}
export type Relation = { id: string; a: string; b: string; label: string; chapterId?: string }
/** UTF-16 source excerpt plus enough context to distinguish repeated dialogue. */
export type Excerpt = { quote: string; offset: number; before: string; after: string; repeated: boolean }
export const shots = ['远景', '全景', '中景', '近景', '特写', '空镜'] as const
export type Panel = {
  id: string
  shot: (typeof shots)[number]
  action: string
  dialogue: string
  cast: string[]
  speakerId: string
  placeId: string
  blocking: string
  expression: string
  costume: string
  notes: string
  source?: Excerpt
}
export type Sheet = { id: string; panels: Panel[] }
export type Episode = {
  id: string
  chapterId: string
  title: string
  layout: 'pages' | 'strip'
  pages: Sheet[]
}
export type Chapter = {
  id: string
  bookId: string
  volume: string
  title: string
  text: string
  /** IndexedDB-only placeholder. The editor and portable formats require a loaded chapter. */
  deferred?: { projectId: string; id: string; words: number; revision: number }
  outline: string
  time: string
  day?: number
  people: string[]
  placeId: string
  modified: number
  deleted?: number
  bookmark?: boolean
}
export type Book = {
  id: string
  title: string
  synopsis?: string
  volumeNotes?: Record<string, string>
  notes?: string
  terms?: { name: string; kind: string; description: string }[]
}
export type Project = {
  atlas?: {
    base?: string
    seed?: number
    planet?: { name: string; circumference: number }
    paths: {
      id: string
      type: string
      label: string
      chapter: string
      points: number[][]
      biome?: string
      heightM?: number
      detail?: number
      rough?: boolean
      rotation?: number
      radius?: number
    }[]
    pins: { id: string; x: number; y: number }[]
    links: { id: string; group: string; secret: boolean; directed: boolean }[]
    entries: {
      id: string
      kind: string
      name: string
      body: string
      refs: string[]
      origin?: string
      terms?: string
      picture?: string
    }[]
  }
  id: string
  name: string
  books: Book[]
  chapters: Chapter[]
  people: Person[]
  places: Place[]
  events: EventRecord[]
  clues: Clue[]
  relations: Relation[]
  episodes?: Episode[]
  /** Keep references out of every autosave message for panel text edits. */
  panelImages?: { id: string; data: string }[]
  modified: number
  branch?: { name: string; originId: string; chapterId: string; point?: string }
  private?: boolean
  cover?: string
}
export const uid = () => crypto.randomUUID() as string
