import { Buffer } from 'node:buffer'
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { atomic } from './schema.mjs'

// Bind each ciphertext to its destination so a copied row cannot change owners or revisions.
export const profileRef = (id) => JSON.stringify(['account', id])
export const projectRef = (owner, id, rev) => JSON.stringify(['vault', owner, id, rev])
const plain = { seal: (_, v) => v, open: (_, v) => v }

function encrypted(key) {
  if (!Buffer.isBuffer(key) || key.length !== 32) throw Error('需要 32 字节的数据库密钥')
  return {
    seal(ref, value) {
      const iv = randomBytes(12)
      const cipher = createCipheriv('aes-256-gcm', key, iv)
      cipher.setAAD(Buffer.from(ref))
      const body = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()])
      return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64')
    },
    open(ref, value) {
      const bytes = Buffer.from(value, 'base64')
      const cipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12))
      cipher.setAAD(Buffer.from(ref))
      cipher.setAuthTag(bytes.subarray(12, 28))
      return Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString('utf8')
    },
  }
}

export function recordStore(db, key, { migrate = false, verifyOnly = false } = {}) {
  const marker = db.prepare("SELECT value FROM hub_meta WHERE name='key-check'").get()
  if (marker) {
    if (!key) throw Error('打开此数据库需要密钥文件')
    const codec = encrypted(key)
    try {
      if (codec.open('key-check', marker.value) !== 'Ocera/1') throw Error()
    } catch {
      throw Error('密钥不匹配或数据库已损坏')
    }
    return codec
  }
  if (!key) return plain
  if (verifyOnly) throw Error('文件未加密，请检查密钥设置')
  const codec = encrypted(key)
  atomic(db, () => {
    if (db.prepare('SELECT 1 FROM account UNION ALL SELECT 1 FROM vault LIMIT 1').get()) {
      if (!migrate) throw Error('请先离线转换已有明文库')
      const profile = db.prepare('UPDATE account SET profile=? WHERE id=?')
      for (const { id, value } of db.prepare('SELECT id,profile AS value FROM account').all())
        profile.run(codec.seal(profileRef(id), value), id)
      const fetch = db.prepare('SELECT body FROM vault WHERE owner=? AND id=?')
      const change = db.prepare('UPDATE vault SET body=? WHERE owner=? AND id=?')
      for (const { owner, id, rev } of db
        .prepare('SELECT owner,id,rev FROM vault WHERE body IS NOT NULL')
        .all()) {
        const { body } = fetch.get(owner, id)
        change.run(codec.seal(projectRef(owner, id, rev), body), owner, id)
      }
    }
    db.prepare("INSERT INTO hub_meta VALUES ('key-check',?)").run(codec.seal('key-check', 'Ocera/1'))
  })
  return codec
}
