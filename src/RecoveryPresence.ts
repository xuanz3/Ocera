// Volatile, per-document identifier. No title, content, project identifier or
// device identifier travels through the liveness channel.
export const owner = crypto.getRandomValues(new Uint32Array(4)).join('-')
const prefix = 'ocera-draft-'
let channel: BroadcastChannel | undefined
try {
  channel = new BroadcastChannel('ocera:recovery')
  channel.onmessage = (event) => {
    if (event.data === 'list') channel?.postMessage(owner)
  }
} catch {}
try {
  if (navigator.locks)
    void navigator.locks.request(prefix + owner, () => new Promise<void>(() => {})).catch(() => {})
} catch {}

export async function activeOwners() {
  const result = new Set([owner])
  try {
    const current = await navigator.locks.query()
    for (const lock of current.held ?? [])
      if (lock.name?.startsWith(prefix)) result.add(lock.name.slice(prefix.length))
    if (current.held?.some((lock) => lock.name === prefix + owner)) return result
  } catch {}
  if (channel) {
    const collect = (e: MessageEvent) => {
      if (typeof e.data === 'string' && e.data !== 'list') result.add(e.data)
    }
    channel.addEventListener('message', collect)
    channel.postMessage('list')
    await new Promise((resolve) => setTimeout(resolve, 180))
    channel.removeEventListener('message', collect)
  }
  return result
}
