import type { Book, Chapter, Clue, EventRecord, Person, Place, Project, Relation } from './types.ts'
import { shots, type Panel, type Sheet, type Episode, type Excerpt } from './types.ts'
import { chapterWords, isLoaded, rememberWords } from './chapterCount.ts'
import { changedSpan } from './historyDiff.ts'
import {
  journalMark,
  logKey,
  logRange,
  replayEdits,
  type JournalEntry,
  type JournalEdit,
  type JournalKey,
  type JournalMark,
  type Rescue,
} from './storageJournal.ts'

type Snapshot = { date: number; title: string; text: string }
const revisionKey = 'revision'
const snapshotInterval = 60_000
const historyLimit = 30
const assetMark = 'ocera:local-image'

type Header = Omit<Project, 'chapters'> & { chapterIds: string[] }
type ChapterRow = {
  projectId: string
  chapter: Chapter
  checkpoint?: number
  bodyRev?: number
  edits?: number
  life?: number
}
type AssetRow = { projectId: string; slot: string; data: string }
type Parts = { chapters: Map<string, ChapterRow>; assets: Map<string, AssetRow> }

// The revision check in the write transaction is authoritative. Reuse only the
// last committed project's rows, so typing doesn't read the entire book again.
let recent: { id: string; rev: number; parts: Parts } | undefined
const emptyParts = (): Parts => ({ chapters: new Map(), assets: new Map() })
const projectKeys = (id: string) => IDBKeyRange.bound([id], [id, []], false, true)

// Keep the lightweight index and the original chapter row in the same transaction.
// A zero-word chapter is still distinguished from an unloaded chapter.
function indexRow(row: ChapterRow): ChapterRow {
  const { projectId, chapter, bodyRev = 0 } = row
  if (!isLoaded(chapter)) throw Error('无法为未载入的正文建立索引')
  const deferred = { projectId, id: chapter.id, words: chapterWords(chapter), revision: bodyRev }
  return { ...row, chapter: { ...chapter, text: '', deferred } }
}

function pictures(header: Header, map: (slot: string, src: string) => string): Header {
  return {
    ...header,
    ...(header.cover && { cover: map('cover', header.cover) }),
    ...(header.atlas && {
      atlas: {
        ...header.atlas,
        ...(header.atlas.base && { base: map('world', header.atlas.base) }),
        entries: header.atlas.entries.map((e) =>
          e.picture ? { ...e, picture: map('lore/' + e.id, e.picture) } : e,
        ),
      },
    }),
    people: header.people.map((p) => (p.avatar ? { ...p, avatar: map('person/' + p.id, p.avatar) } : p)),
    places: header.places.map((p) => (p.image ? { ...p, image: map('place/' + p.id, p.image) } : p)),
    ...(header.panelImages && {
      panelImages: header.panelImages.map((item) => ({
        id: item.id,
        data: map('panel/' + item.id, item.data),
      })),
    }),
  }
}

function splitProject(project: Project) {
  const { chapters, ...metadata } = project
  const rows = emptyParts()
  const projectId = project.id
  for (const chapter of chapters) {
    if (rows.chapters.has(chapter.id)) throw new Error('项目中存在重复章节编号')
    // Keep a stable copy of the mutable fields for future comparisons.
    rows.chapters.set(chapter.id, { projectId, chapter: { ...chapter, people: chapter.people.slice() } })
  }
  const header = pictures({ ...metadata, chapterIds: [...rows.chapters.keys()] }, (slot, data) => {
    if (!data.startsWith('data:')) return data
    rows.assets.set(slot, { projectId, slot, data })
    return assetMark
  })
  return { header, rows }
}

function hydrate(header: Header, parts: Parts): Project {
  const { chapterIds, ...metadata } = pictures(header, (slot, value) => {
    if (value !== assetMark) return value
    const asset = parts.assets.get(slot)
    if (!asset) throw new Error('本地项目缺少图片附件')
    return asset.data
  })
  const chapters = chapterIds.map((id) => {
    const row = parts.chapters.get(id)
    if (!row) throw new Error('本地项目缺少章节')
    return row.chapter
  })
  return { ...metadata, chapters }
}

let connection: Promise<IDBDatabase> | undefined

function openDatabase(): Promise<IDBDatabase> {
  if (connection) return connection
  const opening = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('ocera', 4)
    let blocked = false
    request.onblocked = () => {
      blocked = true
      reject(new Error('请先关闭其他旧版 Ocera 窗口，再重新打开'))
    }
    request.onupgradeneeded = (event) => {
      const database = request.result
      const journal = database.createObjectStore('recovery')
      journal.createIndex('owner', ['project', 'owner', 'batch'])
      journal.createIndex('source', ['project', 'chapter'])
      if (event.oldVersion >= 3) return
      if (!event.oldVersion) {
        database.createObjectStore('projects', { keyPath: 'id' })
        database.createObjectStore('meta')
        database.createObjectStore('history') // Compound key [project ID, chapter ID].
      }
      const tx = request.transaction!
      const keyPath = ['projectId', 'chapter.id']
      const index = database.createObjectStore('chapterIndex', { keyPath })
      if (event.oldVersion < 2) {
        database.createObjectStore('chapters', { keyPath })
        database.createObjectStore('attachments', { keyPath: ['projectId', 'slot'] })
      }
      const chapters = tx.objectStore('chapters')
      if (event.oldVersion === 1) {
        // Upgrade in one transaction: quota failure rolls the old layout back intact.
        const assets = tx.objectStore('attachments')
        const scan = tx.objectStore('projects').openCursor()
        scan.onsuccess = () => {
          const cursor = scan.result
          if (!cursor) return
          const { header, rows } = splitProject(cursor.value)
          for (const row of rows.chapters.values()) {
            chapters.add(row)
            index.add(indexRow(row))
          }
          for (const asset of rows.assets.values()) assets.add(asset)
          cursor.update(header)
          cursor.continue()
        }
      } else if (event.oldVersion === 2) {
        const scan = chapters.openCursor()
        scan.onsuccess = () => {
          const cursor = scan.result
          if (!cursor) return
          index.add(indexRow(cursor.value))
          cursor.continue()
        }
      }
    }
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const database = request.result
      if (blocked) return database.close()
      database.onversionchange = database.onclose = () => {
        database.close()
        if (connection === opening) {
          connection = undefined
          recent = undefined
        }
      }
      resolve(database)
    }
  })
  connection = opening
  opening.catch(() => {
    if (connection === opening) connection = undefined
  })
  return opening
}

function read<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

// Inside a transaction await only IDB requests. Signal success only after commit,
// since a successful put can still be followed by a quota error or an abort.
async function transact<T>(
  mode: IDBTransactionMode,
  work: (tx: IDBTransaction) => Promise<T>,
  stores = ['meta', 'projects', 'history', 'chapters', 'chapterIndex', 'attachments', 'recovery'],
): Promise<T> {
  const database = await openDatabase()
  const tx = database.transaction(stores, mode, mode === 'readwrite' ? { durability: 'strict' } : undefined)
  const committed = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error ?? new Error('本地存储操作已中止'))
  })
  try {
    const result = await work(tx)
    await committed
    return result
  } catch (error) {
    try {
      tx.abort()
    } catch {
      /* The browser already ended the transaction. */
    }
    await committed.catch(() => {})
    throw error
  }
}

// A batch normally points at the chapter already committed to IndexedDB.
// Only a racing pending write needs its own seed. Every subsequent keystroke
// writes one splice, never a fresh copy of the accumulated manuscript.
export function appendJournal(
  key: JournalKey,
  edit: JournalEdit,
  first?: { seed: string; revision: number; clean: boolean },
) {
  return transact(
    'readwrite',
    async (tx) => {
      const log = tx.objectStore('recovery')
      const path = logKey(key)
      if (first) {
        const [index, rev]: [ChapterRow | undefined, number] = await Promise.all([
          read(tx.objectStore('chapterIndex').get([key.project, key.chapter])),
          read(tx.objectStore('meta').get(revisionKey)),
        ])
        if (!index || index.chapter.deleted || (index.life ?? 0) > first.revision) return false
        const entry: JournalEntry = { ...key, date: Date.now(), baseRev: index.bodyRev ?? 0 }
        if (!first.clean || rev !== first.revision) {
          // An in-flight save can belong to the other pane. Pin only an
          // actual difference, not a whole chapter on every focus switch.
          const prior: ChapterRow | undefined = await read(
            tx.objectStore('chapters').get([key.project, key.chapter]),
          )
          if (!prior || prior.chapter.deleted) return false
          if (prior.chapter.text !== first.seed) entry.seed = first.seed
        }
        log.add(entry, [...path, 0])
      } else if (!(await read(log.getKey([...path, 0])))) return false
      log.add(edit, [...path, edit.step])
      return true
    },
    first ? ['recovery', 'chapterIndex', 'chapters', 'meta'] : ['recovery'],
  )
}

function batchRange(key: JournalKey) {
  const path = [key.project, key.chapter, key.owner]
  return IDBKeyRange.bound(path, [...path, key.batch, []], false, true)
}

// Never clear an unacknowledged batch. Cleanup and the corresponding chapter
// or rescue copy are committed (or rolled back) in the same transaction.
async function acknowledge(tx: IDBTransaction, mark: JournalMark) {
  const store = tx.objectStore('recovery')
  if (mark.recover) {
    if (!(await read(store.getKey([...logKey(mark), 0])))) throw Error('这份暂存稿已处理或原章节已删除')
    store.delete(batchRange(mark))
    return
  }
  const keys = await read(
    store
      .index('owner')
      .getAllKeys(IDBKeyRange.bound([mark.project, mark.owner, 0], [mark.project, mark.owner, mark.batch])),
  )
  for (const key of keys) store.delete(logRange((key as IDBValidKey[]).slice(0, 4) as (number | string)[]))
}

async function preserveOtherWriters(tx: IDBTransaction, row: ChapterRow) {
  const store = tx.objectStore('recovery')
  const headers: JournalEntry[] = await read(store.index('source').getAll([row.projectId, row.chapter.id]))
  for (const header of headers) {
    if (header.seed !== undefined || header.baseRev !== (row.bodyRev ?? 0)) continue
    store.put({ ...header, seed: row.chapter.text }, [...logKey(header), 0])
  }
}

export function discardRecovery(key: JournalKey) {
  return transact(
    'readwrite',
    async (tx) => {
      tx.objectStore('recovery').delete(batchRange(key))
    },
    ['recovery'],
  )
}

export function listRecovery(activeOwners: ReadonlySet<string>) {
  return transact(
    'readonly',
    async (tx) => {
      const log = tx.objectStore('recovery')
      const keys = await read(log.index('owner').getAllKeys())
      const latest = new Map<string, JournalKey>()
      for (const raw of keys) {
        const [project, chapter, owner, batch] = raw as [string, string, string, number]
        if (activeOwners.has(owner)) continue
        latest.set(JSON.stringify([project, chapter, owner]), { project, chapter, owner, batch })
      }
      const rescues = await Promise.all(
        [...latest.values()].map(async (key): Promise<Rescue | undefined> => {
          const [project, row, records]: [
            Header | undefined,
            ChapterRow | undefined,
            [JournalEntry, ...JournalEdit[]],
          ] = await Promise.all([
            read(tx.objectStore('projects').get(key.project)),
            read(tx.objectStore('chapters').get([key.project, key.chapter])),
            read(log.getAll(logRange(logKey(key)))) as Promise<[JournalEntry, ...JournalEdit[]]>,
          ])
          if (!row || row.chapter.deleted || !project || records.length < 2) return
          const [header, ...edits] = records
          const saved = row.chapter.text
          if (header.seed === undefined && header.baseRev !== (row.bodyRev ?? 0)) return
          const text = replayEdits(header.seed ?? saved, edits)
          if (text === undefined || text === saved) return
          return {
            ...key,
            date: header.date,
            saved,
            text,
            title: row.chapter.title,
            name: project.name,
            bookTitle: project.books.find((b) => b.id === row.chapter.bookId)?.title ?? project.name,
          }
        }),
      )
      return rescues.filter((item): item is Rescue => !!item).sort((a, b) => b.date - a.date)
    },
    ['recovery', 'projects', 'chapters'],
  )
}

async function readParts(tx: IDBTransaction, range?: IDBKeyRange, indexOnly = false) {
  const [chapters, assets]: [ChapterRow[], AssetRow[]] = await Promise.all([
    read(tx.objectStore(indexOnly ? 'chapterIndex' : 'chapters').getAll(range)),
    read(tx.objectStore('attachments').getAll(range)),
  ])
  const byProject = new Map<string, Parts>()
  const group = (id: string) => {
    if (!byProject.has(id)) byProject.set(id, emptyParts())
    return byProject.get(id)!
  }
  for (const row of chapters) group(row.projectId).chapters.set(row.chapter.id, row)
  for (const row of assets) group(row.projectId).assets.set(row.slot, row)
  return byProject
}

export async function readRevision(): Promise<number> {
  return transact('readonly', async (tx) => (await read(tx.objectStore('meta').get(revisionKey))) ?? 0)
}

export function loadAll(indexOnly = false): Promise<{ projects: Project[]; rev: number }> {
  return transact('readonly', async (tx) => {
    const [headers, rev, parts] = await Promise.all([
      read(tx.objectStore('projects').getAll()),
      read(tx.objectStore('meta').get(revisionKey)),
      readParts(tx, undefined, indexOnly),
    ])
    const projects = headers.map((header: Header) => hydrate(header, parts.get(header.id) ?? emptyParts()))
    return { projects, rev: rev ?? 0 }
  })
}

function checkSource(projectId: string, chapter: Chapter) {
  const marker = chapter.deferred
  if (!marker || marker.id !== chapter.id || marker.projectId !== projectId || chapter.text !== '') {
    throw Error('章节尚未完整载入，已停止写入')
  }
  return marker
}

async function readBody(tx: IDBTransaction, projectId: string, chapter: Chapter): Promise<ChapterRow> {
  const marker = checkSource(projectId, chapter)
  const row: ChapterRow | undefined = await read(tx.objectStore('chapters').get([projectId, chapter.id]))
  if (!row || !isLoaded(row.chapter) || typeof row.chapter.text !== 'string')
    throw Error('本地项目缺少章节正文')
  if ((row.bodyRev ?? 0) !== marker.revision) throw Error('另一个窗口已修改章节，请重新打开后再试')
  rememberWords(row.chapter, marker.words)
  return row
}

// Resolve only the requested bodies. Preserve in-memory metadata, including a
// recently reordered chapter or an outline edited while its text was still cold.
export async function materialize(
  project: Project,
  include: (ch: Chapter) => boolean = () => true,
): Promise<Project> {
  const cold = project.chapters.filter((ch) => !isLoaded(ch) && include(ch))
  if (!cold.length) return project
  const bodies = await transact('readonly', async (tx) => {
    const rows = await Promise.all(cold.map((ch) => readBody(tx, project.id, ch)))
    return new Map(rows.map((row) => [row.chapter.id, row.chapter.text]))
  })
  return {
    ...project,
    chapters: project.chapters.map((ch) => {
      if (!ch.deferred || !bodies.has(ch.id)) return ch
      const { deferred, ...loaded } = ch
      loaded.text = bodies.get(ch.id)!
      rememberWords(loaded, deferred.words)
      return loaded
    }),
  }
}

// An imported manuscript is already in memory. Replace unused bodies with
// the persisted index after commit so a first import behaves like a reopen.
export async function indexedCopy(project: Project, revision: number, keep: (ch: Chapter) => boolean) {
  if (recent?.id === project.id) recent = undefined
  if (project.chapters.every(keep)) return project
  const rows: ChapterRow[] = await transact('readonly', (tx) =>
    read(tx.objectStore('chapterIndex').getAll(projectKeys(project.id))),
  )
  const index = new Map(rows.map((row) => [row.chapter.id, row.chapter]))
  return {
    ...project,
    chapters: project.chapters.map((ch) => {
      const record = index.get(ch.id)
      if (!record?.deferred || record.deferred.revision !== revision) return ch
      if (!keep(ch)) return record
      rememberWords(ch, record.deferred.words)
      return ch
    }),
  }
}

export function getHistory(projectId: string, chapterId: string): Promise<Snapshot[]> {
  return transact(
    'readonly',
    async (tx) => (await read(tx.objectStore('history').get([projectId, chapterId]))) ?? [],
  )
}

function change(expectedRev: number, apply: (tx: IDBTransaction) => Promise<void>): Promise<number> {
  return transact('readwrite', async (tx) => {
    const meta = tx.objectStore('meta')
    const current = (await read(meta.get(revisionKey))) ?? 0
    if (current !== expectedRev) throw new Error('conflict')
    await apply(tx)
    meta.put(current + 1, revisionKey)
    return current + 1
  })
}

async function snapshot(store: IDBObjectStore, projectId: string, chapter: Chapter, force: boolean) {
  const key = [projectId, chapter.id]
  const versions: Snapshot[] = (await read(store.get(key))) ?? []
  const last = versions[0]
  const date = Date.now()
  if (!force && last && date >= last.date && date - last.date < snapshotInterval) return last.date
  const { text, title } = chapter
  if (last?.text === text && last.title === title) {
    if (!force) return last.date
    versions.shift()
  }
  store.put([{ date, text, title }, ...versions].slice(0, historyLimit), key)
  return date
}

function sameChapter(a: Chapter, b: Chapter) {
  return (
    Object.keys(a).length === Object.keys(b).length &&
    (Object.keys(a) as (keyof Chapter)[]).every((key) =>
      key === 'people'
        ? a.people.length === b.people.length && a.people.every((id, index) => b.people[index] === id)
        : key === 'deferred'
          ? a.deferred?.revision === b.deferred?.revision && a.deferred?.words === b.deferred?.words
          : Object.hasOwn(b, key) && a[key] === b[key],
    )
  )
}

async function writeChapter(
  tx: IDBTransaction,
  row: ChapterRow,
  revision: number,
  prior?: ChapterRow,
  forceId?: string,
) {
  const { projectId } = row
  let { chapter } = row
  row.life = !prior || !!prior.chapter.deleted !== !!chapter.deleted ? revision : prior.life
  row.checkpoint = prior?.checkpoint
  row.bodyRev = prior?.bodyRev
  row.edits = prior?.edits ?? 0
  if (chapter.deferred) {
    const marker = checkSource(projectId, chapter)
    if (!prior || (prior.bodyRev ?? 0) !== marker.revision) throw Error('未能确认章节正文，已停止写入')
  }
  if (prior && forceId !== chapter.id && sameChapter(chapter, prior.chapter)) return
  if (prior?.chapter.deferred) prior = await readBody(tx, projectId, prior.chapter)
  const old = prior?.chapter
  if (chapter.deferred) {
    if (!old) throw Error('未找到原章节，已停止写入')
    const { deferred, ...pending } = chapter
    chapter = row.chapter = { ...pending, text: old.text }
    rememberWords(chapter, deferred.words)
  }
  if (old && forceId !== chapter.id && sameChapter(chapter, old)) return
  if (old && !old.deleted && chapter.deleted)
    tx.objectStore('recovery').delete(logRange([projectId, chapter.id]))
  else if (prior && prior.chapter.text !== chapter.text) await preserveOtherWriters(tx, prior)
  const edited = old && (old.text !== chapter.text || old.title !== chapter.title)
  const manual = forceId === '*' ? edited : forceId === chapter.id
  if (!old || old.text !== chapter.text) row.bodyRev = revision
  const history = tx.objectStore('history')
  if (!old) {
    row.checkpoint = await snapshot(history, projectId, chapter, true)
  } else if (manual || (!old.deleted && chapter.deleted)) {
    row.checkpoint = await snapshot(history, projectId, old, true)
    row.edits = 0
  } else if (edited) {
    const elapsed = Date.now() - (row.checkpoint ?? 0)
    const span = changedSpan(old.text, chapter.text)
    // Above 1,000 UTF-16 units even all supplementary characters pass
    // the threshold. Avoid allocating huge arrays on large pastes or cuts.
    const count = (s: string) => (s.length >= 1000 ? 500 : Array.from(s).length)
    const removed = count(span.before)
    row.edits += Math.max(removed, count(span.after))
    const protect = row.edits >= 500 || removed >= 100 || (!!old.text && !chapter.text)
    if (protect || !row.checkpoint || elapsed < 0 || elapsed >= snapshotInterval) {
      row.checkpoint = await snapshot(history, projectId, old, protect)
      row.edits = 0
    }
  }
  tx.objectStore('chapters').put(row)
  tx.objectStore('chapterIndex').put(indexRow(row))
}

async function eraseChapter(tx: IDBTransaction, removed: ChapterRow) {
  const { projectId, chapter } = removed
  const prior = chapter.deferred ? await readBody(tx, projectId, chapter) : removed
  await snapshot(tx.objectStore('history'), projectId, prior.chapter, true)
  tx.objectStore('chapters').delete([projectId, chapter.id])
  tx.objectStore('chapterIndex').delete([projectId, chapter.id])
  tx.objectStore('recovery').delete(logRange([projectId, chapter.id]))
}

export async function saveProject(
  project: Project,
  expectedRev: number,
  forceChapterId?: string,
  mark = journalMark(project),
): Promise<number> {
  const { header, rows } = splitProject(project)
  const id = header.id
  const rev = await change(expectedRev, async (tx) => {
    if (mark) await acknowledge(tx, mark)
    const before =
      recent?.id === id && recent.rev === expectedRev
        ? recent.parts
        : ((await readParts(tx, projectKeys(id), true)).get(id) ?? emptyParts())
    const pending: Promise<void>[] = []
    for (const [key, row] of rows.chapters) {
      pending.push(writeChapter(tx, row, expectedRev + 1, before.chapters.get(key), forceChapterId))
    }
    for (const [key, removed] of before.chapters) {
      if (!rows.chapters.has(key)) pending.push(eraseChapter(tx, removed))
    }
    const attachments = tx.objectStore('attachments')
    for (const [slot, asset] of rows.assets) {
      if (asset.data !== before.assets.get(slot)?.data) attachments.put(asset)
    }
    for (const slot of before.assets.keys()) {
      if (!rows.assets.has(slot)) attachments.delete([id, slot])
    }
    tx.objectStore('projects').put(header)
    await Promise.all(pending)
  })
  recent = { id, rev, parts: rows }
  return rev
}

export async function removeProject(id: string, expectedRev: number): Promise<number> {
  const rev = await change(expectedRev, async (tx) => {
    tx.objectStore('projects').delete(id)
    for (const name of ['chapters', 'chapterIndex', 'history', 'attachments', 'recovery'])
      tx.objectStore(name).delete(projectKeys(id))
  })
  recent = undefined
  return rev
}

// Backups and direct transfers share a schema. Private projects may only use
// the transfer path. Reject extra fields rather than silently losing newer data.
type Check = (value: unknown) => boolean
const string = (v: unknown): v is string => typeof v === 'string'
const id: Check = (v) => string(v) && v.trim().length > 0 && !Object.hasOwn(Object.prototype, v)
const blankOrId: Check = (v) => v === '' || id(v)
const bool: Check = (v) => typeof v === 'boolean'
const timestamp: Check = (v) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
const optional =
  (check: Check): Check =>
  (v) =>
    v === undefined || check(v)
const list =
  (check: Check): Check =>
  (v) =>
    Array.isArray(v) && v.every((item) => check(item))

function shape<T>(fields: Record<keyof T, Check>) {
  return (v: unknown): v is T => {
    if (v === null || typeof v !== 'object' || Array.isArray(v)) return false
    const data = v as Record<string, unknown>
    return (
      Object.keys(data).every((key) => Object.hasOwn(fields, key)) &&
      (Object.keys(fields) as (keyof T & string)[]).every((key) => fields[key](data[key]))
    )
  }
}

// Keep bundled illustrations portable by their stable app paths. User images
// are embedded raster data only, never third-party links or executable markup.
export function image(value: unknown): boolean {
  if (!string(value)) return false
  if (!value || /^\/images\/[\w-]+\.(?:svg|png|jpe?g|webp|gif|avif)$/i.test(value)) return true
  const prefix = /^data:image\/(png|jpeg|gif|webp);base64,/i.exec(value)
  if (!prefix) return false
  const encoded = value.slice(prefix[0].length)
  try {
    const bytes = atob(encoded)
    if (btoa(bytes) !== encoded) return false
    switch (prefix[1].toLowerCase()) {
      case 'png':
        return bytes.startsWith('\x89PNG\r\n\x1a\n\0\0\0\rIHDR') && bytes.endsWith('IEND\xae\x42\x60\x82')
      case 'jpeg':
        return bytes.startsWith('\xff\xd8\xff') && bytes.includes('\xff\xd9', 3)
      case 'gif':
        return bytes.length > 13 && /^GIF8[79]a/.test(bytes) && bytes.endsWith(';')
      case 'webp':
        return bytes.length > 20 && bytes.startsWith('RIFF') && /^WEBPVP8[ LX]/.test(bytes.slice(8))
    }
  } catch {
    return false
  }
  return false
}

const book = shape<Book>({
  id,
  title: string,
  synopsis: optional(string),
  notes: optional(string),
  volumeNotes: optional(
    (value) =>
      !!value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      Object.entries(value).every(
        ([key, note]) => !['__proto__', 'prototype', 'constructor'].includes(key) && string(note),
      ),
  ),
  terms: optional(
    list(
      shape<{ name: string; kind: string; description: string }>({
        name: string,
        kind: string,
        description: string,
      }),
    ),
  ),
})
const chapter = shape<Omit<Chapter, 'deferred'>>({
  id,
  bookId: id,
  volume: string,
  title: string,
  text: string,
  outline: string,
  time: string,
  day: optional(Number.isFinite),
  people: list(id),
  placeId: blankOrId,
  modified: timestamp,
  deleted: optional(timestamp),
  bookmark: optional(bool),
})
const profileField = shape<NonNullable<Person['profile']>[number]>({
  group: (v) => string(v) && !!v.trim() && v.length <= 40,
  label: (v) => string(v) && !!v.trim() && v.length <= 60,
  unlisted: optional(bool),
  value: (v) => string(v) && !!v.trim() && v.length <= 4000,
})
const person = shape<Person>({
  id,
  name: string,
  role: string,
  bio: string,
  avatar: optional(image),
  aliases: optional(string),
  profile: optional(
    (v) =>
      Array.isArray(v) &&
      v.length <= 600 &&
      v.every(profileField) &&
      new Set(v.map((row) => JSON.stringify([row.group, row.label]))).size === v.length,
  ),
})
const place = shape<Place>({
  id,
  name: string,
  bio: string,
  x: Number.isFinite,
  y: Number.isFinite,
  image: optional(image),
  mapKind: optional(string),
  district: optional(bool),
  heightM: optional((v) => Number.isFinite(v) && Number(v) > 0 && Number(v) <= 2000),
})
const event = shape<EventRecord>({
  id,
  chapterId: blankOrId,
  title: string,
  personId: blankOrId,
  field: string,
  value: string,
  quote: string,
  time: optional(Number.isFinite),
  reveals: optional(
    list(shape<NonNullable<EventRecord['reveals']>[number]>({ personId: blankOrId, chapterId: id })),
  ),
})
const clue = shape<Clue>({
  id,
  title: string,
  note: string,
  chapterId: id,
  quote: string,
  resolvedId: optional(blankOrId),
})
const relation = shape<Relation>({ id, a: id, b: id, label: string, chapterId: optional(blankOrId) })
const branch = shape<NonNullable<Project['branch']>>({
  name: string,
  originId: id,
  chapterId: blankOrId,
  point: optional(string),
})
const source = shape<Excerpt>({
  quote: (v) => string(v) && !!v,
  offset: timestamp,
  before: string,
  after: string,
  repeated: bool,
})
const panel = shape<Panel>({
  id,
  shot: (v) => shots.some((s) => v === s),
  action: string,
  dialogue: string,
  cast: list(id),
  speakerId: blankOrId,
  placeId: blankOrId,
  blocking: string,
  expression: string,
  costume: string,
  notes: string,
  source: optional(source),
})
const nonempty =
  (test: Check): Check =>
  (v) =>
    Array.isArray(v) && v.length > 0 && v.every(test)
const sheet = shape<Sheet>({ id, panels: nonempty(panel) })
const episode = shape<Episode>({
  id,
  chapterId: id,
  title: string,
  layout: (v) => v === 'strip' || v === 'pages',
  pages: nonempty(sheet),
})
type Atlas = NonNullable<Project['atlas']>
const atlas = shape<Atlas>({
  base: optional(image),
  seed: optional(timestamp),
  planet: optional(
    shape<NonNullable<Atlas['planet']>>({
      name: string,
      circumference: (v) => Number.isFinite(v) && Number(v) >= 100 && Number(v) <= 1000000,
    }),
  ),
  paths: list(
    shape<Atlas['paths'][number]>({
      id,
      type: string,
      label: string,
      chapter: blankOrId,
      biome: optional(string),
      heightM: optional((v) => Number.isFinite(v) && Number(v) > 0 && Number(v) <= 2000),
      detail: optional((v) => Number.isFinite(v) && Number(v) >= 0 && Number(v) <= 17),
      rough: optional(bool),
      rotation: optional((v) => Number.isFinite(v) && Math.abs(Number(v)) <= 180),
      radius: optional((v) => Number.isFinite(v) && Number(v) >= 3 && Number(v) <= 32),
      points: (v) =>
        Array.isArray(v) &&
        v.length <= 3000 &&
        v.every(
          (pt) =>
            Array.isArray(pt) && pt.length === 2 && pt.every((x) => Number.isFinite(x) && Math.abs(x) <= 5000),
        ),
    }),
  ),
  pins: list(shape<Atlas['pins'][number]>({ id, x: Number.isFinite, y: Number.isFinite })),
  links: list(shape<Atlas['links'][number]>({ id, group: string, secret: bool, directed: bool })),
  entries: list(
    shape<Atlas['entries'][number]>({
      id,
      kind: string,
      name: string,
      body: string,
      refs: list(id),
      origin: optional(string),
      terms: optional(string),
      picture: optional(image),
    }),
  ),
})
const projectShape = shape<Project>({
  atlas: optional(atlas),
  id,
  name: string,
  books: list(book),
  chapters: list(chapter),
  people: list(person),
  places: list(place),
  events: list(event),
  clues: list(clue),
  relations: list(relation),
  episodes: optional(list(episode)),
  panelImages: optional(list(shape<{ id: string; data: string }>({ id, data: (v) => !!v && image(v) }))),
  modified: timestamp,
  private: optional(bool),
  cover: optional(image),
  branch: optional(branch),
})

function ids(items: { id: string }[]) {
  const set = new Set(items.map((item) => item.id))
  if (set.size !== items.length) throw new Error('项目中存在重复编号')
  return set
}

export function validateProject(input: unknown): Project {
  if (!projectShape(input)) throw new Error('项目格式或图片内容无效')
  const books = ids(input.books)
  const chapters = ids(input.chapters)
  const people = ids(input.people)
  const places = ids(input.places)
  ids(input.events)
  ids(input.clues)
  ids(input.relations)
  if (input.atlas)
    for (const rows of [input.atlas.paths, input.atlas.entries, input.atlas.pins, input.atlas.links]) ids(rows)
  const missingChapter = (key?: string) => !!key && !chapters.has(key)
  const episodes = input.episodes ?? []
  ids(episodes)
  const pages = episodes.flatMap((e) => e.pages)
  ids(pages)
  const panels = pages.flatMap((pg) => pg.panels)
  const panelIds = ids(panels)
  ids(input.panelImages ?? [])
  if (
    episodes.some((e) => missingChapter(e.chapterId)) ||
    panels.some(
      (x) =>
        (x.placeId && !places.has(x.placeId)) ||
        (x.speakerId && !x.cast.includes(x.speakerId)) ||
        x.cast.some((k) => !people.has(k)) ||
        new Set(x.cast).size !== x.cast.length,
    ) ||
    input.panelImages?.some((i) => !panelIds.has(i.id))
  )
    throw Error('分镜缺少关联的章节、人物、地点或画格')
  if (
    input.chapters.some(
      (ch) =>
        !books.has(ch.bookId) ||
        (ch.placeId && !places.has(ch.placeId)) ||
        ch.people.some((key) => !people.has(key)),
    ) ||
    input.events.some(
      (e) =>
        missingChapter(e.chapterId) ||
        (e.personId && !people.has(e.personId)) ||
        (e.reveals &&
          (e.reveals.some((r) => missingChapter(r.chapterId) || (r.personId && !people.has(r.personId))) ||
            new Set(e.reveals.map((r) => JSON.stringify([r.personId, r.chapterId]))).size !==
              e.reveals.length)),
    ) ||
    input.clues.some((c) => missingChapter(c.chapterId) || missingChapter(c.resolvedId)) ||
    input.relations.some((r) => !people.has(r.a) || !people.has(r.b) || missingChapter(r.chapterId))
  )
    throw new Error('项目缺少关联的作品、章节、人物或地点')
  return input
}

type Backup = { format: 'Ocera'; version: 1; project: Project; sha256: string }
const backupShape = shape<Backup>({
  format: (v) => v === 'Ocera',
  version: (v) => v === 1,
  project: (v) => !!v && typeof v === 'object',
  sha256: (v) => string(v) && /^[a-f0-9]{64}$/.test(v),
})

async function checksum(project: Project) {
  if (!globalThis.crypto?.subtle) throw new Error('请在 HTTPS 或本机环境下校验备份')
  const bytes = new TextEncoder().encode(JSON.stringify(project))
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

function publicProject(input: unknown) {
  const project = validateProject(input)
  if (project.private) throw new Error('私密项目仅支持设备直连迁移')
  return project
}

export async function pack(project: Project): Promise<string> {
  if (project.private) throw new Error('私密项目仅支持设备直连迁移')
  const copy = structuredClone(publicProject(await materialize(project)))
  const backup: Backup = { format: 'Ocera', version: 1, project: copy, sha256: await checksum(copy) }
  return JSON.stringify(backup)
}

export async function unpack(source: string): Promise<Project> {
  let data: unknown
  try {
    data = JSON.parse(source)
  } catch {
    throw new Error('备份无法读取，请检查文件是否完整')
  }
  if (!backupShape(data)) throw new Error('备份格式或版本不支持')
  const project = publicProject(data.project)
  if ((await checksum(project)) !== data.sha256) throw new Error('备份校验失败，文件可能已损坏')
  // Deliberately no database writes. The caller imports a copy with a fresh ID.
  return project
}
