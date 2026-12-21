// Shared by the account UI and the sync worker. Never follow redirects with a credential.
export class ServiceError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
  ) {
    super(message)
  }
}

export type Profile = { me: { id: string; name: string } }
export type Devices = {
  current: string | null
  devices: Array<{ id: string; label: string; created: number; expires: number }>
}
export type Index = { quota: number; files: Array<{ id: string; rev: number; bytes: number; gone: number }> }
export type Dashboard = Profile & {
  author: { creator: boolean; created: number | null; color: string; bio: string }
  quota: number
  used: number
  devices: number
  projects: number
  rewards: boolean
}
type Results = {
  registration: { required: boolean; rewards: boolean }
  dashboard: Dashboard
  redeem: { ok: true }
  register: Profile & { token: string }
  connect: Profile & { token: string; expires: number }
  state: Profile
  profile: Profile
  sessions: Devices
  removeSession: { ok: true }
  disconnect: { ok: true }
  prepareRotation: { replacement: string; expires: number }
  confirmRotation: { ok: true }
  deleteAccount: { ok: true }
  index: Index
  revoke: { rev: number }
  push: { rev: number }
  pull: { rev: number; project: unknown }
}
export type Operation = keyof Results
export async function sendRequest<K extends Operation>(
  action: K,
  data: object,
  key: string,
): Promise<Results[K]> {
  const result = await fetch('/api/ocera', {
    method: 'POST',
    redirect: 'error',
    credentials: 'omit',
    mode: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : {}) },
    body: JSON.stringify({ ...data, action }),
    cache: 'no-store',
    signal: AbortSignal.timeout(action === 'pull' || action === 'push' ? 40000 : 20000),
  })
  if ([404, 405, 501].includes(result.status)) throw Error('当前入口只支持本机写作。请用账号服务启动器打开。')
  if (!result.headers.get('content-type')?.includes('application/json')) throw Error('服务暂不可用')
  const value = await result.json()
  if (!result.ok || value.error)
    throw new ServiceError(value.error || '服务暂不可用', value.code || 'internal_error', result.status)
  return value
}
