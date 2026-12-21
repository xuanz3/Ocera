import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { project } from '../src/story.ts'
import { openHub } from '../hub.mjs'
import { generateKey, verify, copyDatabase } from '../server/maintenance.mjs'
import { readKey } from '../server/config.mjs'

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'ocera-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = (n) => join(dir, n)
  generateKey(path('key'))
  const key = readKey(path('key'))
  return { path, key }
}
test('upgrade a version-zero library, encrypt a copy, back up live data and restore offline', async (t) => {
  const { path, key } = fixture(t)
  const f = path('original')
  const old = new DatabaseSync(f)
  old.exec(
    'CREATE TABLE account(id TEXT PRIMARY KEY, secret TEXT UNIQUE, profile TEXT); CREATE TABLE vault(owner TEXT,id TEXT,rev INTEGER,bytes INTEGER,body TEXT,PRIMARY KEY(owner,id))',
  )
  old.close()
  const db = openHub(f)
  const { token } = db.call('', { action: 'register', name: 'unpublished name' })
  const story = project('unpublished manuscript', 'volume'),
    id = story.id
  db.call(token, { action: 'push', id, project: story, base: 0 })
  db.close()
  assert.throws(() => openHub(f, { encryptionKey: key }))
  const secure = path('encrypted')
  const stats = { accounts: 1, projects: 1, withdrawn: 0 }
  assert.deepEqual(await copyDatabase('encrypt', f, secure, key), stats)
  assert.ok(!readFileSync(secure).includes('unpublished'))
  assert.throws(() => openHub(secure))
  assert.throws(() => openHub(secure, { encryptionKey: Buffer.alloc(32) }))
  const live = openHub(secure, { encryptionKey: key })
  const device = live.call(token, { action: 'connect', label: 'Browser' })
  try {
    assert.deepEqual(await copyDatabase('backup', secure, path('snapshot'), key), stats)
    live.call(token, { action: 'revoke', id })
    assert.equal(verify(secure, key).withdrawn, 1)
  } finally {
    live.close()
  }
  await assert.rejects(copyDatabase('restore', path('snapshot'), f, key))
  assert.deepEqual(await copyDatabase('restore', path('snapshot'), path('restored'), key), stats)
  const copy = openHub(path('restored'), { encryptionKey: key })
  try {
    assert.deepEqual(copy.call(token, { action: 'pull', id }), { rev: 1, project: story })
    assert.throws(() => copy.call(device.token, { action: 'state' }))
  } finally {
    copy.close()
  }
  assert.deepEqual(verify(f), stats)
  assert.throws(() => generateKey(path('key')))
})
test('reject corrupted ciphertext without leaving a usable-looking backup', async (t) => {
  const { path, key } = fixture(t)
  const source = path('library')
  const hub = openHub(source, { encryptionKey: key })
  const { token } = hub.call('', { action: 'register', name: 'name' })
  const story = project('story', 'book')
  hub.call(token, { action: 'push', id: story.id, project: story, base: 0 })
  hub.close()
  const db = new DatabaseSync(source)
  db.exec('UPDATE vault SET rev=rev+1')
  db.close()
  assert.throws(() => verify(source, key))
  await assert.rejects(copyDatabase('backup', source, path('invalid'), key))
  assert.equal(existsSync(path('invalid')), false)
})
