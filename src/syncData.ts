import type { Project, Chapter } from './types.ts'
import { validateProject } from './storage.ts'
import { saveJob } from './storageJobs.ts'

export function syncPacket(p: Project, seq: number, base?: Project) {
  if (p.private || base?.private) throw Error('私密项目不参与同步')
  if (!base) return { seq, full: validateProject(p) }
  const { content } = saveJob(p, seq, undefined, { project: base, rev: seq })
  if ('full' in content) throw Error('项目已更换')
  const removed = Object.keys(content.fields).filter((k) => content.fields[k as keyof Project] === undefined)
  return { seq, changes: content.fields, removed, chapters: content.chapters }
}

export function syncProject(input: unknown, id: string, seq: number, base?: Project): Project {
  if (!input || typeof input !== 'object') throw Error('同步格式错误')
  const packet = input as {
    seq: number
    full?: unknown
    changes?: Partial<Project>
    removed?: string[]
    chapters?: (Chapter | string)[]
  }
  if (packet.seq !== seq) throw Error('版本次序不一致')
  let p: Project
  if (!base) {
    p = validateProject(packet.full)
  } else {
    const { changes, removed, chapters } = packet
    if (!changes || !Array.isArray(removed) || !Array.isArray(chapters) || base.private || 'full' in packet)
      throw Error('增量内容不完整')
    const index = new Map(base.chapters.map((ch) => [ch.id, ch]))
    const next = { ...base, ...changes }
    for (const key of removed) {
      if (typeof key !== 'string' || !Object.hasOwn(next, key)) throw Error('字段不正确')
      delete next[key as keyof Project]
    }
    p = validateProject({
      ...next,
      chapters: chapters.map((ch) => (typeof ch === 'string' ? index.get(ch) : ch)),
    })
  }
  if (p.private) throw Error('私密项目不参与同步')
  return { ...p, id }
}
