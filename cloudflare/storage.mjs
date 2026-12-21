import { schema } from '../server/schema.mjs'

// The account protocol is shared with the local server. Workers own the
// transaction boundary and cap the amount of data that fits in a single row.
export function cloudDatabase(storage) {
  const { sql } = storage
  const transactionSync = (fn) => storage.transactionSync(fn)
  transactionSync(() => {
    sql.exec(schema)
    sql.exec(`CREATE TABLE IF NOT EXISTS vault_parts (
      owner TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
      id TEXT NOT NULL, part INTEGER NOT NULL, content TEXT NOT NULL,
      PRIMARY KEY(owner, id, part)
    )`)
  })
  const removeChunks = (owner, id) => {
    if (id === undefined) sql.exec('DELETE FROM vault_parts WHERE owner=?', owner)
    else sql.exec('DELETE FROM vault_parts WHERE owner=? AND id=?', owner, id)
  }
  return {
    transactionSync,
    prepare(text) {
      return {
        get: (...args) => sql.exec(text, ...args).toArray()[0],
        all: (...args) => sql.exec(text, ...args).toArray(),
        run: (...args) => sql.exec(text, ...args),
      }
    },
    removeChunks,
    writeChunks(owner, id, sealed) {
      // Ciphertext is base64, so slicing here cannot split a Unicode character.
      const size = 512 * 1024
      removeChunks(owner, id)
      for (let from = 0; from < sealed.length; from += size)
        sql.exec(
          'INSERT INTO vault_parts(owner,id,part,content) VALUES(?,?,?,?)',
          owner,
          id,
          from / size,
          sealed.slice(from, from + size),
        )
    },
    readChunks(owner, id) {
      return sql
        .exec('SELECT content FROM vault_parts WHERE owner=? AND id=? ORDER BY part', owner, id)
        .toArray()
        .map((row) => row.content)
        .join('')
    },
  }
}
