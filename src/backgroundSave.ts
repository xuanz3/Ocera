import { saveProject } from './storage'
import { saveJob, type Saved, type SaveReply } from './storageJobs'
import type { Project } from './types'

let worker: Worker | undefined
let base: Saved | undefined
let unavailable = typeof Worker === 'undefined'
let tail = Promise.resolve()

export function backgroundSave(project: Project, rev: number, checkpoint?: string, importing = false) {
  const result = tail.then(async () => {
    try {
      return await commit(project, rev, checkpoint)
    } finally {
      // Avoid retaining full imported manuscripts in the comparison baseline.
      if (importing) releaseWriter()
    }
  })
  tail = result.then(
    () => {},
    () => {},
  )
  return result
}

export function releaseWriter() {
  worker?.terminate()
  worker = undefined
  base = undefined
}

/** Called serially by the library queue. A failed worker can be retried through
 * the same revision guard, even if it died just after committing. */
async function commit(project: Project, rev: number, checkpoint?: string) {
  if (unavailable) return saveProject(project, rev, checkpoint)
  let reply: SaveReply
  try {
    const writer = (worker ??= new Worker(new URL('./storage.worker.ts', import.meta.url), { type: 'module' }))
    reply = await new Promise<SaveReply>((resolve, reject) => {
      writer.onmessage = (event) => resolve(event.data)
      writer.onerror = (event) => {
        event.preventDefault()
        reject(event.error)
      }
      writer.onmessageerror = () => reject(Error('无法读取保存状态'))
      writer.postMessage(saveJob(project, rev, checkpoint, base))
    })
  } catch {
    releaseWriter()
    unavailable = true
    return saveProject(project, rev, checkpoint)
  }
  if ('error' in reply) throw Object.assign(Error(reply.error), { name: reply.name })
  base = { project, rev: reply.rev }
  return reply.rev
}
