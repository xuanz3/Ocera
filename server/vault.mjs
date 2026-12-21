import { validateProject } from '../src/storage.ts'
import { requireInput, RequestError, text } from './errors.mjs'
import { projectRef } from './records.mjs'
import { MiB } from './config.mjs'

function snapshot(project, id) {
  requireInput(project && project.id === id && !project.private, '私密项目不可上传', 'project_scope', 403)
  try {
    validateProject(project)
  } catch {
    throw new RequestError(422, 'invalid_project', '同步项目格式无效')
  }
  return JSON.stringify(project)
}

export function vault(db, codec, { quota = 64 * MiB, maxProjects = 500 }) {
  const list = db.prepare('SELECT id,rev,bytes,body IS NULL AS gone FROM vault WHERE owner=? ORDER BY id')
  const meta = db.prepare('SELECT rev,body IS NULL AS gone FROM vault WHERE owner=? AND id=?')
  const bodyFor = db.prepare('SELECT body FROM vault WHERE owner=? AND id=?')
  const totals = db.prepare(
    'SELECT count(*) AS items, coalesce(sum(bytes),0) AS bytes FROM vault WHERE owner=? AND id<>?',
  )
  const write = db.prepare(`INSERT INTO vault(owner,id,rev,bytes,body) VALUES(?,?,?,?,?)
      ON CONFLICT(owner,id) DO UPDATE SET rev=excluded.rev,bytes=excluded.bytes,body=excluded.body`)
  return function execute(owner, data) {
    const { action } = data
    if (action === 'index') return { quota, files: list.all(owner) }
    const id = text(data.id, 256)
    requireInput(id === data.id)
    const row = meta.get(owner, id)
    if (action === 'pull') {
      requireInput(row && !row.gone, '项目已撤回', 'withdrawn', 410)
      const body = codec.open(projectRef(owner, id, row.rev), bodyFor.get(owner, id).body)
      return { rev: row.rev, project: JSON.parse(body) }
    }
    if (action === 'revoke') {
      // An acknowledgement may have been lost. Keep the first deletion revision.
      if (row?.gone) return { rev: row.rev }
      // Reserve the ID even if a first upload is still in flight.
      if (!row)
        requireInput(totals.get(owner, id).items < maxProjects, '项目数量已达上限', 'project_limit', 409)
      const rev = (row?.rev ?? 0) + 1
      write.run(owner, id, rev, 0, null)
      return { rev }
    }
    requireInput(action === 'push')
    requireInput(!row?.gone, '项目已撤回，请另建普通副本', 'withdrawn', 410)
    requireInput(data.base === (row?.rev ?? 0), '版本冲突', 'revision_conflict', 409)
    const usage = totals.get(owner, id)
    requireInput(usage.items < maxProjects, '项目数量已达上限', 'project_limit', 409)
    const body = snapshot(data.project, id)
    const bytes = Buffer.byteLength(body)
    requireInput(bytes + usage.bytes <= quota, '空间不足', 'quota_exceeded', 413)
    const rev = (row?.rev ?? 0) + 1
    write.run(owner, id, rev, bytes, codec.seal(projectRef(owner, id, rev), body))
    return { rev }
  }
}
