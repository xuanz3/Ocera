import { openDatabase, atomic } from './server/database.mjs'
import { requireInput } from './server/errors.mjs'
import { accounts } from './server/accounts.mjs'
import { recordStore } from './server/records.mjs'
import { vault } from './server/vault.mjs'
import { transport } from './server/http.mjs'

const files = new Set(['index', 'pull', 'push', 'revoke'])
const reads = new Set(['state', 'sessions', 'index', 'pull'])

export function openHub(file, options = {}) {
  const db = openDatabase(file)
  try {
    const codec = recordStore(db, options.encryptionKey)
    const users = accounts(db, codec, options)
    const access = vault(db, codec, options)
    function call(key, data) {
      requireInput(data && typeof data === 'object' && !Array.isArray(data) && typeof data.action === 'string')
      const run = () => {
        if (data.action === 'register') return users.register(data)
        const user = users.authenticate(key)
        return files.has(data.action) ? access(user.id, data) : users.manage(user, data)
      }
      // Keep version comparison, quota accounting and the write under the same lock.
      return atomic(db, run, reads.has(data.action))
    }
    return {
      call,
      handle: transport(call, users.authenticate, options),
      ready: () => db.prepare('SELECT count(*) AS n FROM hub_meta').get().n >= 0,
      close: () => db.close(),
    }
  } catch (error) {
    db.close()
    throw error
  }
}
