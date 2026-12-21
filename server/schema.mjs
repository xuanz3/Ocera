// Both adapters use the same tables. Each runtime manages its own schema version.
export const schema = `
  CREATE TABLE IF NOT EXISTS account (id TEXT PRIMARY KEY, secret TEXT UNIQUE NOT NULL, profile TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS vault (
    owner TEXT NOT NULL, id TEXT NOT NULL, rev INTEGER NOT NULL, bytes INTEGER NOT NULL, body TEXT,
    PRIMARY KEY (owner, id)
  );
  CREATE TABLE IF NOT EXISTS hub_meta (name TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS device (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
    digest TEXT UNIQUE NOT NULL, label TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS device_owner ON device(owner, expires);
  CREATE TABLE IF NOT EXISTS rotation (
    owner TEXT PRIMARY KEY REFERENCES account(id) ON DELETE CASCADE, digest TEXT NOT NULL, expires INTEGER NOT NULL
  );
`

export function atomic(db, work, readOnly = false) {
  if (db.transactionSync) return db.transactionSync(work)
  db.exec(readOnly ? 'BEGIN' : 'BEGIN IMMEDIATE')
  try {
    const result = work()
    db.exec('COMMIT')
    return result
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
}
