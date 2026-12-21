import { atomic } from './schema.mjs'
import { requireInput } from './errors.mjs'
import { accounts } from './accounts.mjs'
import { recordStore } from './records.mjs'
import { vault } from './vault.mjs'

const files = new Set(['index', 'pull', 'push', 'revoke'])
const reads = new Set(['state', 'dashboard', 'sessions', 'index', 'pull'])
export const accountActions = new Set([
  'register',
  'redeem',
  'connect',
  'prepareRotation',
  'confirmRotation',
  'deleteAccount',
])

export function service(db, options = {}) {
  const codec = recordStore(db, options.encryptionKey)
  const users = accounts(db, codec, options)
  const access = vault(db, codec, options)
  function call(key, data) {
    requireInput(data && typeof data === 'object' && !Array.isArray(data) && typeof data.action === 'string')
    if (data.action === 'registration') return { required: !!options.joinCode, rewards: !!options.creatorCode }
    const run = () => {
      if (data.action === 'register') return users.register(data)
      const user = users.authenticate(key)
      if (data.action === 'dashboard') {
        const { quota, files } = access(user.id, { action: 'index' }, user.author.creator)
        return {
          me: user.me,
          author: user.author,
          quota,
          used: files.reduce((sum, f) => sum + f.bytes, 0),
          projects: files.filter((f) => !f.gone).length,
          devices: users.manage(user, { action: 'sessions' }).devices.length,
          rewards: !!options.creatorCode,
        }
      }
      return files.has(data.action) ? access(user.id, data, user.author.creator) : users.manage(user, data)
    }
    // Keep version comparison, quota accounting and the write under the same lock.
    return atomic(db, run, reads.has(data.action))
  }
  return { call, authenticate: users.authenticate }
}
