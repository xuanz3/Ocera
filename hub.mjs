import { openDatabase } from './server/database.mjs'
import { service } from './server/service.mjs'
import { transport } from './server/http.mjs'

export function openHub(file, options = {}) {
  const db = openDatabase(file)
  try {
    const { call, authenticate } = service(db, options)
    return {
      call,
      handle: transport(call, authenticate, options),
      ready: () => db.prepare('SELECT count(*) AS n FROM hub_meta').get().n >= 0,
      close: () => db.close(),
    }
  } catch (error) {
    db.close()
    throw error
  }
}
