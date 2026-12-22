import { useSyncExternalStore } from 'react'
import { loadAll, saveProject, removeProject, materialize, indexedCopy, readRevision, pack } from './storage'
import { backgroundSave, releaseWriter } from './backgroundSave'
import { chapterWords, countEdit, isLoaded, rememberWords } from './chapterCount'
import { uid, type Chapter, type Project } from './types'
import { example } from './example'
import { retireSampleMedia } from './projectMedia'
import { withoutReveals } from './story'
import { withEpisodes } from './storyboard'
import { journalMark, markJournal, type JournalKey } from './storageJournal'

export { chapterWords, countEdit, isLoaded }

let hasDraft = () => false
export function registerDraftGuard(guard: () => boolean) {
  hasDraft = guard
}

// The last selection in localStorage may be from a different window. Keep
// this tab's own navigation separately, even if localStorage is unavailable.
let view = { project: '', book: '', chapter: '' }
export const local = {
  read(key: string, fallback = '') {
    try {
      return localStorage.getItem('ocera:' + key) ?? fallback
    } catch {
      return fallback
    }
  },
  write(key: string, value: string) {
    if (key === 'project' && value !== view.project) view = { project: value, book: '', chapter: '' }
    if (key === 'book:' + view.project) view = { ...view, book: value, chapter: '' }
    if (key === 'chapter:' + view.project + view.book) view = { ...view, chapter: value }
    try {
      localStorage.setItem('ocera:' + key, value)
    } catch {}
  },
}
let data: { projects: Project[]; saving: boolean; error: string } = { projects: [], saving: false, error: '' }
const listeners = new Set<() => void>()
function emit(patch: Partial<typeof data>) {
  data = { ...data, ...patch }
  listeners.forEach((fn) => fn())
}
function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
export function useLibrary() {
  return useSyncExternalStore(subscribe, () => data)
}

function quoted(project: Project) {
  return new Set(
    [...project.clues, ...project.events].filter((item) => item.quote).map((item) => item.chapterId),
  )
}

export function current(id: string) {
  const project = data.projects.find((p) => p.id === id)
  if (!project) throw Error('项目已移除')
  return project
}

let busy = 0
let refresh: AbortController | undefined
function track<A extends unknown[], R>(operation: (...args: A) => Promise<R>) {
  return async (...args: A) => {
    refresh?.abort()
    busy++
    try {
      return await operation(...args)
    } finally {
      busy--
    }
  }
}

const ensure = track(async (projectId: string, include: (chapter: Chapter) => boolean): Promise<Project> => {
  const initial = current(projectId)
  const quotes = quoted(initial)
  const loaded = await materialize(initial, (ch) => include(ch) || (!ch.deleted && quotes.has(ch.id)))
  const latest = current(projectId)
  if (loaded === initial) return latest
  const bodies = new Map(loaded.chapters.filter(isLoaded).map((ch) => [ch.id, ch]))
  let changed = false
  const chapters = latest.chapters.map((ch) => {
    const body = bodies.get(ch.id)
    if (!ch.deferred || !body) return ch
    changed = true
    const { deferred, ...ready } = ch
    ready.text = body.text
    rememberWords(ready, deferred.words)
    return ready
  })
  if (!changed) return latest
  const next = { ...latest, chapters }
  emit({ projects: data.projects.map((p) => (p.id === projectId ? next : p)) })
  return next
})

export const ensureChapter = (projectId: string, chapterId: string) =>
  ensure(projectId, (ch) => ch.id === chapterId)
export const ensureBook = (projectId: string, bookId: string) => ensure(projectId, (ch) => ch.bookId === bookId)
export const ensureProject = (projectId: string) => ensure(projectId, () => true)

let rev = 0
let hintedRevision = 0
let signal: BroadcastChannel | undefined
try {
  signal = new BroadcastChannel('ocera:revision')
  signal.onmessage = ({ data: next }) => {
    // A notification alone must never change an active editor or its revision.
    if (Number.isSafeInteger(next) && next > hintedRevision) hintedRevision = next
  }
} catch {
  // On resume we also check IndexedDB directly, including after a frozen page.
}

function committed(revision: number) {
  rev = revision
  try {
    signal?.postMessage(revision)
  } catch {
    // Notification failure must not turn a committed write into a failed one.
  }
}

async function readLibrary(indexOnly = false) {
  const library = await loadAll(indexOnly)
  library.projects.forEach(retireSampleMedia)
  return library
}

export async function init(): Promise<void> {
  const db = await readLibrary(true)
  rev = db.rev
  if (!db.projects.length) {
    const demo = example()
    try {
      committed(await saveProject(demo, rev))
    } catch (e) {
      if ((e as Error).message === 'conflict') return await init()
      throw e
    }
    db.projects.push(demo)
  }
  const projects = db.projects.sort((a, b) => b.modified - a.modified)
  const p = projects.find((project) => project.id === local.read('project')) ?? projects[0]
  const book = p.books.find((b) => b.id === local.read('book:' + p.id)) ?? p.books[0]
  const list = p.chapters.filter((ch) => ch.bookId === book?.id && !ch.deleted)
  const selected = local.read('chapter:' + p.id + (book?.id ?? ''), p.id === 'mist-demo' ? 'ch4' : '')
  const chapter = list.find((ch) => ch.id === selected) ?? list[0]
  const references = quoted(p)
  const active = await materialize(p, (ch) => ch === chapter || (!ch.deleted && references.has(ch.id)))
  view = { project: p.id, book: book?.id ?? '', chapter: chapter?.id ?? '' }
  emit({ projects: projects.map((item) => (item === p ? active : item)) })
}
type Work = { p: Project; checkpoint?: string }
const pendingLogs = new Map<string, JournalKey>()
let queue: Work[] = []
let running: Promise<void> | null = null
function reason(e: unknown) {
  return e instanceof Error && e.message === 'conflict'
    ? '另一个窗口保存了新版本'
    : e instanceof Error && e.name === 'QuotaExceededError'
      ? '本机存储空间不足'
      : '写入失败，请检查浏览器存储权限或可用空间'
}
async function drain() {
  while (queue.length) {
    const { p, checkpoint } = queue[0]
    try {
      committed(await backgroundSave(p, rev, checkpoint))
      const mark = journalMark(p)
      if (mark && pendingLogs.get(mark.project) === mark) pendingLogs.delete(mark.project)
      queue.shift()
    } catch (e) {
      emit({ error: reason(e), saving: false })
      return
    }
  }
  emit({ saving: false })
}
function run() {
  if (!running)
    running = drain().finally(() => {
      running = null
      if (queue.length && !data.error) run()
    })
  return running
}
export async function flush() {
  while (running) await running
  if (data.error || queue.length) throw Error(data.error || '尚未保存')
}
export function putText(
  projectId: string,
  chapterId: string,
  text: string,
  words: number,
  checkpoint?: string,
  log?: JournalKey,
) {
  const p = current(projectId)
  const index = p.chapters.findIndex((ch) => ch.id === chapterId)
  if (index < 0 || !isLoaded(p.chapters[index])) throw Error('章节尚未载入，已停止写入')
  const chapters = p.chapters.slice()
  const modified = Date.now()
  const chapter = (chapters[index] = { ...chapters[index], text, modified })
  rememberWords(chapter, words)
  if (log) pendingLogs.set(projectId, log)
  enqueue({ ...p, chapters, modified }, checkpoint)
}

export function put(p: Project, checkpoint?: string) {
  const previous = data.projects.find((t) => t.id === p.id)
  const before = new Map(previous?.chapters.map((ch) => [ch.id, ch]))
  const chapters = p.chapters.map((ch) => {
    const old = before.get(ch.id)
    if (!old || old === ch || !isLoaded(old)) return ch
    // A dialog may have opened before a concurrent chapter read finished.
    if (ch.deferred && !ch.text) {
      const { deferred, ...ready } = ch
      ready.text = old.text
      rememberWords(ready, chapterWords(old))
      return ready
    }
    if (isLoaded(ch)) rememberWords(ch, countEdit(old.text, chapterWords(old), ch.text))
    return ch
  })
  enqueue({ ...p, chapters, modified: Date.now() }, checkpoint)
}

function enqueue(next: Project, checkpoint?: string) {
  markJournal(next, pendingLogs.get(next.id))
  const tail = queue.at(-1)
  if (queue.length > 1 && tail?.p.id === next.id && !checkpoint && !tail.checkpoint) tail.p = next
  else queue.push({ p: next, checkpoint })
  emit({ projects: [next, ...data.projects.filter((t) => t.id !== next.id)], saving: !data.error })
  if (!data.error) void run()
}
export const insert = track(async (p: Project) => {
  await flush()
  if (data.projects.some((t) => t.id === p.id)) throw Error('项目编号重复')
  retireSampleMedia(p)
  committed(await backgroundSave(p, rev, undefined, true))
  const active = p.branch?.chapterId || p.chapters.find((ch) => !ch.deleted)?.id
  const references = quoted(p)
  // A failed cache optimization must not report a successful import as failed.
  const indexed = await indexedCopy(
    p,
    rev,
    (ch) => ch.id === active || (!ch.deleted && references.has(ch.id)),
  ).catch(() => p)
  emit({ projects: [indexed, ...data.projects] })
})
export const remove = track(async (p: Project) => {
  await flush()
  committed(await removeProject(p.id, rev))
  local.write('ideas:' + p.id, '[]')
  local.write('sim:' + p.id, 'null')
  if (!running) releaseWriter()
  emit({ projects: data.projects.filter((t) => t.id !== p.id) })
})
export function retry() {
  emit({ error: '', saving: true })
  void run()
}
export function pendingProjects() {
  return Array.from(new Map(queue.map(({ p }) => [p.id, p])).values())
}

export async function emergencyBackup(id: string) {
  const pending = () => pendingProjects().find((p) => p.id === id)
  const p = pending()
  if (!p || !data.error || data.error.includes('窗口')) throw Error('请先确认待保存版本')
  if (p.private) throw Error('私密项目不能下载备份')
  // pack materializes all deferred bodies with their original revision markers.
  // A concurrently changed privacy flag or draft must invalidate the download.
  const source = await pack(p)
  const storedRevision = await readRevision()
  if (storedRevision !== rev || p !== pending() || !data.error || data.error.includes('窗口'))
    throw Error('项目版本已改变，请先重试保存')
  return source
}

export async function resolveConflict(confirmPartial?: (message: string) => boolean) {
  const fresh = await readLibrary()
  if (!data.error.includes('窗口') || !queue.length) return
  const copies = new Map<string, Project>()
  for (const p of pendingProjects()) {
    const original = fresh.projects.find((t) => t.id === p.id)
    const source = new Map(original?.chapters.map((ch) => [ch.id, ch]))
    // Unopened chapters contain no local text edits. Preserve both sets of
    // actual edits and use the committed text for those untouched chapters.
    const missing = new Set<string>()
    const chapters = p.chapters.flatMap((ch): Chapter[] => {
      if (isLoaded(ch)) return [ch]
      const prior = source.get(ch.id)
      if (!prior) {
        missing.add(ch.id)
        return []
      }
      const { deferred, ...ready } = ch
      return [{ ...ready, text: prior.text }]
    })
    const copy: Project = {
      ...p,
      chapters,
      id: uid(),
      private: p.private || original?.private || !original,
      name: p.name + ' · 本机冲突副本',
    }
    if (missing.size) {
      const titles = p.chapters
        .filter((ch) => missing.has(ch.id))
        .slice(0, 4)
        .map((ch) => ch.title)
        .join('、')
      const warning = `《${p.name}》有 ${missing.size} 章已被另一窗口删除，且本窗口未载入（${titles}${missing.size > 4 ? '等' : ''}）。只能保存其余 ${chapters.length} 章。缺失章节的伏笔及分镜会被移除，相关链接会解除。是否建立私密救援副本？取消会保留此窗口的修改，请勿关闭。`
      if (!confirmPartial) throw Error(warning)
      if (!confirmPartial(warning)) return
      copy.private = true
      if (p.episodes)
        Object.assign(
          copy,
          withEpisodes(
            copy,
            p.episodes.filter((ep) => !missing.has(ep.chapterId)),
          ),
        )
      copy.name = p.name + ' · 私密救援副本（缺 ' + missing.size + ' 章）'
      copy.events = p.events.map((e) =>
        withoutReveals(missing.has(e.chapterId) ? { ...e, chapterId: '' } : e, missing),
      )
      copy.relations = p.relations.map((r) =>
        r.chapterId && missing.has(r.chapterId) ? { ...r, chapterId: '' } : r,
      )
      copy.clues = p.clues
        .filter((c) => !missing.has(c.chapterId))
        .map((c) => (c.resolvedId && missing.has(c.resolvedId) ? { ...c, resolvedId: '' } : c))
      if (p.branch && missing.has(p.branch.chapterId)) copy.branch = { ...p.branch, chapterId: '' }
    }
    markJournal(copy, journalMark(p))
    copies.set(p.id, copy)
  }
  releaseWriter()
  rev = fresh.rev
  const changed = Array.from(copies.values())
  queue = changed.map((p) => ({ p }))
  emit({ projects: [...changed, ...fresh.projects], error: '', saving: true })
  void run()
  await flush()
  return changed[0]
}
function canRefresh() {
  return (
    document.visibilityState === 'visible' &&
    !busy &&
    !running &&
    !queue.length &&
    !data.saving &&
    !data.error &&
    !hasDraft() &&
    !document.querySelector('dialog[open], [aria-modal="true"], [role="dialog"]') &&
    !document.activeElement?.closest('input, textarea, select, [contenteditable], [role="textbox"]')
  )
}

// Resume is the only synchronization point. In particular, receiving a
// notification in the foreground must not let a stale writer skip the CAS.
async function resume() {
  if (!view.project || !canRefresh()) return
  refresh?.abort()
  const controller = (refresh = new AbortController())
  const cancel = () => controller.abort()
  const snapshot = data
  const position = view
  const safe = () => !controller.signal.aborted && snapshot === data && position === view && canRefresh()
  for (const type of ['pointerdown', 'keydown', 'beforeinput', 'compositionstart', 'focusin']) {
    window.addEventListener(type, cancel, { capture: true, signal: controller.signal })
  }
  try {
    if (hintedRevision <= rev && (await readRevision()) <= rev) return
    if (!safe()) return
    const db = await readLibrary(true)
    if (!safe() || db.rev <= rev) return
    const p = db.projects.find((item) => item.id === position.project)
    // Never redirect a reader if a different tab removed their book or chapter.
    if (!p || (position.book ? !p.books.some((b) => b.id === position.book) : p.books.length)) return
    const chapters = (project: Project) =>
      project.chapters.filter((ch) => ch.bookId === position.book && !ch.deleted)
    const list = chapters(p)
    if (position.chapter ? !list.some((ch) => ch.id === position.chapter) : list.length) return
    // React may be showing the first item as a fallback for an empty selection.
    const previous = current(p.id)
    if (previous.books[0]?.id === position.book && p.books[0]?.id !== position.book) return
    if (chapters(previous)[0]?.id === position.chapter && list[0]?.id !== position.chapter) return
    const references = quoted(p)
    const active = await materialize(
      p,
      (ch) => !ch.deleted && (ch.id === position.chapter || references.has(ch.id)),
    )
    if (!safe() || (await readRevision()) !== db.rev || !safe()) return
    releaseWriter()
    rev = db.rev
    const projects = db.projects.sort((a, b) => b.modified - a.modified)
    emit({ projects: projects.map((item) => (item === p ? active : item)) })
  } catch {
    // Keep the old revision and the entire current view on a failed read.
    // A subsequent save still has to pass the original revision guard.
  } finally {
    controller.abort()
    if (refresh === controller) refresh = undefined
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') void resume()
  else refresh?.abort()
})
window.addEventListener('pagehide', () => refresh?.abort())
window.addEventListener('pageshow', (event) => {
  if (event.persisted) void resume()
})
window.addEventListener('beforeunload', (e) => {
  if (queue.length || data.saving || hasDraft()) {
    e.preventDefault()
    e.returnValue = true
  }
})

// The session may send only a committed, ordinary project. A successful
// remote update enters the same version-guarded queue as a manual restore.
export function peerState() {
  return {
    revision: rev,
    error: data.error,
    pending: !!(busy || running || data.saving || queue.length || hasDraft()),
  }
}
export function allProjects() {
  return data.projects
}
export function applyPeer(previous: Project, next: Project) {
  const state = peerState()
  if (
    state.error ||
    state.pending ||
    previous.private ||
    next.private ||
    next.id !== previous.id ||
    current(next.id) !== previous
  )
    throw Error('本机已有更改，已停止同步。两端各自保留原稿。')
  retireSampleMedia(next)
  enqueue(next, '*')
}
