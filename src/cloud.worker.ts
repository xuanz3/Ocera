import { sendRequest, ServiceError } from './hubClient'
import { loadAll, materialize, validateProject } from './storage'
import type { Project } from './types'

async function thumbnail(url?: string) {
  if (!url?.startsWith('data:')) return url
  const bitmap = await createImageBitmap(await (await fetch(url)).blob())
  try {
    const ratio = Math.min(1, 480 / Math.max(bitmap.width, bitmap.height))
    const canvas = new OffscreenCanvas(
      Math.max(1, Math.round(bitmap.width * ratio)),
      Math.max(1, Math.round(bitmap.height * ratio)),
    )
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const reader = new FileReader()
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.78 })
    const small = await new Promise<string>((resolve, reject) => {
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = reject
      reader.readAsDataURL(blob)
    })
    return small.length < url.length ? small : url
  } finally {
    bitmap.close()
  }
}
async function reduce(p: Project) {
  p.cover = await thumbnail(p.cover)
  for (const u of p.people) u.avatar = await thumbnail(u.avatar)
  for (const u of p.places) u.image = await thumbnail(u.image)
  for (const u of p.panelImages ?? []) u.data = (await thumbnail(u.data))!
  if (p.atlas?.base) p.atlas.base = await thumbnail(p.atlas.base)
  for (const row of p.atlas?.entries ?? []) if (row.picture) row.picture = await thumbnail(row.picture)
}
async function work({
  token,
  id,
  base,
  action,
  revision,
  modified,
}: {
  token: string
  id: string
  base: number
  action: string
  revision: number
  modified: number
}) {
  if (action === 'pull') {
    const result = await sendRequest('pull', { id }, token)
    const project = validateProject(result.project)
    if (project.private || project.id !== id) throw Error('同步范围不一致')
    return { ...result, project }
  }
  const send = (project: Project) => sendRequest('push', { id, base, project }, token)
  const db = await loadAll(true)
  const p = db.projects.find((q) => q.id === id)
  if (db.rev !== revision || !p || p.private || p.modified !== modified) throw Error('本机已变化，稍后重试')
  const body = await materialize(p)
  try {
    return await send(body)
  } catch (e) {
    if (
      !(e instanceof ServiceError) ||
      (e.code !== 'quota_exceeded' &&
        e.code !== 'project_too_large' &&
        e.code !== 'body_limit' &&
        e.message !== '空间不足')
    )
      throw e
    await reduce(body)
    return { ...(await send(body)), preview: true }
  }
}
self.onmessage = (e) =>
  void work(e.data)
    .then((x) => self.postMessage(x))
    .catch((e) => self.postMessage({ error: e.message }))
