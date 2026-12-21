import { sendRequest, ServiceError, type Operation } from './hubClient'
import { local, peerState, allProjects, insert, remove, applyPeer, put, flush } from './library'
import { uid, type Project } from './types'
import { materialize, readRevision } from './storage'
import { project } from './story'
import { useSyncExternalStore } from 'react'

export function token() {
  return local.read('hub-key')
}
export async function api<K extends Operation>(action: K, data: object = {}, key = token()) {
  if (document.documentElement.dataset.native) throw Error('此应用仅提供本机创作')
  return sendRequest(action, data, key)
}
type Marker = { id: string; rev: number; modified: number; preview?: boolean; gone?: boolean }
const records = () => 'replicas:' + local.read('hub-id')
export function markers(): Marker[] {
  const entries = JSON.parse(local.read(records(), '[]'))
  if (!Array.isArray(entries)) throw Error('无法记录版本，已暂停')
  return entries
}
function remember(marker: Marker) {
  const updated = JSON.stringify([...markers().filter((m) => m.id !== marker.id), marker])
  local.write(records(), updated)
  if (local.read(records()) !== updated) throw Error('无法记录版本，已暂停')
}
let status = { message: '', running: false, used: 0, quota: 0, time: 0 }
const listeners = new Set<() => void>()
function update(patch: Partial<typeof status>) {
  status = { ...status, ...patch }
  listeners.forEach((fn) => fn())
}
export function useCloud() {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    () => status,
  )
}
function transfer(action: string, id: string, base = 0, modified = 0) {
  return new Promise<{ rev: number; project: Project; preview?: boolean }>((resolve, reject) => {
    const w = new Worker(new URL('./cloud.worker.ts', import.meta.url), { type: 'module' })
    w.onmessage = (e) => {
      w.terminate()
      if (e.data.error) reject(Error(e.data.error))
      else resolve(e.data)
    }
    w.onerror = () => {
      w.terminate()
      reject(Error('后台同步未完成'))
    }
    w.postMessage({ action, id, base, modified, token: token(), revision: peerState().revision })
  })
}
export const enabled = () => local.read('cloud-on') === '1' && !!token()
const find = (id: string) => allProjects().find((p) => p.id === id)
function quiet() {
  const s = peerState()
  return !s.error && !s.pending && document.visibilityState === 'visible'
}
async function cycle(manual: boolean) {
  const key = token(),
    account = local.read('hub-id')
  const safe = () => quiet() && enabled() && key === token() && account === local.read('hub-id')
  if (!safe() || (await readRevision()) !== peerState().revision)
    throw Error('本机正在编辑或已由其他窗口更新，请稍后重试')
  const { files, quota } = await api('index', {}, key)
  if (!safe()) return
  update({ quota, used: files.reduce((s, f) => s + f.bytes, 0) })
  const alerts: string[] = []
  let changedServer = false
  const list = markers()
  const remote = new Map(files.map((file) => [file.id, file]))
  const tracked = new Map(list.map((file) => [file.id, file]))
  const scope = new Set([...list.map((x) => x.id), ...files.map((x) => x.id)])
  for (const id of scope) {
    if (!safe()) break
    const f = remote.get(id),
      m = tracked.get(id),
      p = find(id)
    try {
      // A local deletion is not a request to delete an account copy.
      if (!p && m) {
        if (f?.gone && !m.gone) remember({ ...m, gone: true })
        continue
      }
      if (p?.private) {
        if (m && !m.gone && !f?.gone) {
          await api('revoke', { id }, key)
          changedServer = true
        }
        if (m && safe()) remember({ ...m, gone: true })
        continue
      }
      if (m?.gone) continue
      const editing = !!document.querySelector(
        '[contenteditable=true]:focus,dialog[open],.space-body textarea:focus,.space-body input:focus,[data-map-edit]',
      )
      if (f?.gone) {
        if (!p || !m || m.rev === 0) continue
        if (editing && !manual) {
          alerts.push('有已撤回项目，等待结束编辑')
          continue
        }
        // Never remove an unpublished edit. Keep it privately under a fresh ID first.
        const notes = ['sim:', 'ideas:']
          .map((prefix) => ({ prefix, data: local.read(prefix + id) }))
          .filter((x) => x.data && !['null', '[]'].includes(x.data))
        const saved = uid()
        if (p.modified !== m.modified || m.preview) {
          const full = await materialize(p)
          if (!safe() || find(id) !== p) continue
          await insert({ ...full, id: saved, name: p.name + ' · 撤回前本机新稿', private: true })
          alerts.push('未同步的新稿已另存私密副本')
        } else if (notes.length) {
          await insert({ ...project(p.name + ' · 本机手记', '手记'), id: saved, private: true })
          alerts.push('模拟与灵感已另存本机')
        }
        if (!safe() || find(id) !== p) continue
        for (const { prefix, data } of notes) {
          local.write(prefix + saved, data)
          if (local.read(prefix + saved) !== data || local.read(prefix + id) !== data)
            throw Error('请先保留手记，仍未清除本机副本')
        }
        if (allProjects().length === 1) await insert(project('本机书架', '新作品'))
        if (!safe() || find(id) !== p) continue
        await remove(p)
        remember({ ...m, gone: true })
        continue
      }
      if (!m && p) {
        alerts.push('本机有同编号项目，需先确认同步范围')
        continue
      }
      const changed = p && m && (!m.rev || m.modified !== p.modified)
      if (f && (!m || f.rev > m.rev)) {
        if (editing && !manual) {
          alerts.push('等待结束编辑后接收')
          continue
        }
        const result = await transfer('pull', id)
        if (!safe() || find(id) !== p) continue
        if (p && (changed || m?.preview)) {
          const full = await materialize(p)
          if (!safe() || find(id) !== p) continue
          await insert({
            ...full,
            id: uid(),
            name: p.name + (changed ? ' · 同步冲突本机副本' : ' · 原图本机副本'),
            private: true,
          })
          alerts.push(changed ? '两端均有更改，已另存本机私密副本' : '已另存含原图的本机私密副本')
        }
        if (!safe() || find(id) !== p) continue
        if (p) {
          applyPeer(p, result.project)
          await flush()
        } else await insert(result.project)
        if (key === token()) remember({ id, rev: result.rev, modified: result.project.modified })
      } else if (changed && p && m) {
        const r = await transfer('push', id, m.rev, p.modified)
        changedServer = true
        if (key === token()) remember({ id, rev: r.rev, modified: p.modified, preview: r.preview })
        if (r.preview) alerts.push('空间不足，已同步图片预览，本机保留原图')
        if (key === token() && find(id)?.private) await api('revoke', { id }, key)
      }
    } catch (e) {
      alerts.push(e instanceof Error ? e.message : '同步未完成')
    }
  }
  if (key !== token() || !enabled()) return
  const next = changedServer ? await api('index', {}, key) : { files }
  if (key !== token() || !enabled()) return
  update({
    time: Date.now(),
    used: next.files.reduce((n, f) => n + f.bytes, 0),
    message: alerts.join(' · ') || '同步检查完成',
  })
}
let timer = 0
let retryAfter = 0
let failures = 0
export async function synchronize(manual = false) {
  if (!enabled() || status.running || (!manual && (!quiet() || !navigator.onLine || Date.now() < retryAfter)))
    return
  update({ running: true })
  try {
    if (navigator.locks)
      await navigator.locks.request('ocera-vault', { ifAvailable: true }, (lock) =>
        lock ? cycle(manual) : undefined,
      )
    else await cycle(manual)
    failures = retryAfter = 0
  } catch (e) {
    if (e instanceof ServiceError && e.status === 401) stopSync()
    else if (e instanceof ServiceError || e instanceof TypeError || e instanceof DOMException) {
      retryAfter =
        Date.now() +
        (e instanceof ServiceError && e.status === 429
          ? 60000
          : Math.min(300000, 12000 * 2 ** Math.min(++failures, 5)))
    }
    update({ message: e instanceof Error ? e.message : '连接中断，保留本机稿件' })
  } finally {
    update({ running: false })
  }
}
function reconnect() {
  retryAfter = 0
  void synchronize()
}
export function startSync() {
  window.removeEventListener('online', reconnect)
  clearInterval(timer)
  if (!enabled()) return
  window.addEventListener('online', reconnect)
  timer = window.setInterval(() => void synchronize(), 12000)
  void synchronize()
}
export function enableSync(ids: string[]) {
  for (const id of ids)
    if (!markers().some((m) => m.id === id) && !find(id)?.private) remember({ id, rev: 0, modified: 0 })
  local.write('cloud-on', '1')
  startSync()
}
export function stopSync() {
  window.removeEventListener('online', reconnect)
  failures = retryAfter = 0
  clearInterval(timer)
  local.write('cloud-on', '0')
  update({ message: '已暂停自动同步' })
}
export async function restrict(p: Project) {
  const key = token(),
    account = local.read('hub-id')
  if (find(p.id) !== p) throw Error('本机项目已变化，请重试')
  const linked = markers().find((m) => m.id === p.id && !m.gone)
  put({ ...p, private: true })
  await flush()
  if (linked) {
    await api('revoke', { id: p.id }, key)
    if (token() !== key || local.read('hub-id') !== account) return
    remember({ ...linked, gone: true })
    update({ message: '服务端已撤回，其他连接设备下次同步处理' })
  }
}
