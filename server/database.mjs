import { atomic, schema } from './schema.mjs'
import { DatabaseSync } from 'node:sqlite'
import { realpathSync, existsSync, lstatSync } from 'node:fs'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../dist/', import.meta.url))

export function outsideWebRoot(file) {
  if (file === ':memory:') return
  const absolute = resolve(file)
  try {
    if (lstatSync(absolute).isSymbolicLink()) throw Error('The database path cannot be a symbolic link')
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  const name = join(realpathSync(dirname(absolute)), basename(absolute))
  const web = resolve(existsSync(root) ? realpathSync(root) : root)
  if (name === web || name.startsWith(web + sep)) throw Error('Keep the database outside the web root')
}

// Version zero includes both empty databases and the original account/vault schema.
// Migrate in place without replacing identities or resetting any replica revision.
export function openDatabase(file) {
  outsideWebRoot(file)
  const db = new DatabaseSync(file)
  try {
    db.exec(
      'PRAGMA busy_timeout=3000; PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON; PRAGMA trusted_schema=OFF',
    )
    atomic(db, () => {
      const version = db.prepare('PRAGMA user_version').get().user_version
      if (
        !version &&
        db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").get() &&
        !db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='account'").get()
      )
        throw Error('This file belongs to another application')
      if (version > 1) throw Error('The database requires a newer version of Ocera')
      if (!version)
        db.exec(`
        ${schema}
        PRAGMA user_version=1;
      `)
      db.prepare(
        'SELECT account.profile, vault.rev FROM account LEFT JOIN vault ON account.id=vault.owner LIMIT 0',
      ).all()
    })
    return db
  } catch (err) {
    db.close()
    throw err
  }
}
