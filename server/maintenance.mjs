import { DatabaseSync } from 'node:sqlite'
import { existsSync, chmodSync, linkSync, mkdtempSync, rmSync, writeFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { validateProject } from '../src/storage.ts'
import { readKey } from './config.mjs'
import { openDatabase, outsideWebRoot } from './database.mjs'
import { profileRef, projectRef, recordStore } from './records.mjs'

export function generateKey(path) {
  outsideWebRoot(path)
  writeFileSync(path, randomBytes(32).toString('hex') + '\n', { mode: 0o600, flag: 'wx' })
}

function inspect(db, key) {
  if (
    db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' ||
    db.prepare('PRAGMA foreign_key_check').get()
  )
    throw Error('Database integrity check failed')
  const codec = recordStore(db, key, { verifyOnly: true })
  let accounts = 0,
    projects = 0,
    withdrawn = 0
  for (const row of db.prepare('SELECT id,profile FROM account').iterate()) {
    const profile = JSON.parse(codec.open(profileRef(row.id), row.profile))
    if (profile.id !== row.id) throw Error('Account profile mismatch')
    accounts++
  }
  for (const row of db
    .prepare('SELECT v.*,a.id AS userId FROM vault v LEFT JOIN account a ON v.owner=a.id')
    .iterate()) {
    if (!row.userId || row.rev < 1 || (row.body === null && row.bytes !== 0)) throw Error('Invalid sync index')
    if (row.body === null) {
      withdrawn++
      continue
    }
    const json = codec.open(projectRef(row.owner, row.id, row.rev), row.body)
    const project = validateProject(JSON.parse(json))
    if (project.id !== row.id || project.private || Buffer.byteLength(json) !== row.bytes)
      throw Error('Synced content mismatch')
    projects++
  }
  return { accounts, projects, withdrawn }
}

function sourceDatabase(source) {
  outsideWebRoot(source)
  if (!statSync(source).isFile()) throw Error('An existing database file is required')
  return new DatabaseSync(source, { readOnly: true })
}

export function verify(source, key) {
  const db = sourceDatabase(source)
  try {
    db.exec('BEGIN')
    return inspect(db, key)
  } finally {
    db.close()
  }
}

export async function copyDatabase(operation, source, target, key) {
  if (!['backup', 'restore', 'encrypt'].includes(operation)) throw Error('Unsupported operation')
  if (operation === 'encrypt' && !key) throw Error('OCERA_KEY_FILE is required')
  outsideWebRoot(target)
  if (existsSync(target)) throw Error('The destination file already exists')
  const folder = mkdtempSync(join(dirname(target), '.ocera-'))
  const temp = join(folder, 'copy.sqlite')
  try {
    const origin = sourceDatabase(source)
    try {
      if (!origin.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='account'").get())
        throw Error('Expected an Ocera account database')
      origin.prepare('VACUUM INTO ?').run(temp)
    } finally {
      origin.close()
    }
    const db = openDatabase(temp)
    try {
      if (operation === 'encrypt') recordStore(db, key, { migrate: true })
      // Never bring old device sessions or pending key changes back after a restore.
      if (operation !== 'backup') db.exec('DELETE FROM device; DELETE FROM rotation; VACUUM')
      const report = inspect(db, key)
      db.close()
      // Link into place only after checking every record, without replacing an existing library.
      chmodSync(temp, 0o600)
      linkSync(temp, target)
      return report
    } finally {
      if (db.isOpen) db.close()
    }
  } finally {
    rmSync(folder, { force: true, recursive: true })
  }
}

async function main() {
  process.umask(0o077)
  const [operation, source, target] = process.argv.slice(2)
  if (operation === 'keygen' && source && !target) return generateKey(source)
  if (process.env.OCERA_KEY_FILE) outsideWebRoot(process.env.OCERA_KEY_FILE)
  const key = readKey(process.env.OCERA_KEY_FILE)
  if (operation === 'verify' && source && !target) return verify(source, key)
  if (source && target) return copyDatabase(operation, source, target, key)
  throw Error('Usage: npm run db -- keygen <file> | verify <db> | backup|restore|encrypt <source> <new-file>')
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const report = await main()
    if (report) console.log(JSON.stringify(report))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
