import { Buffer } from 'node:buffer'
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { requireAccount, requireInput, text } from './errors.mjs'
import { profileRef } from './records.mjs'

const digest = (value) => createHash('sha256').update(value).digest('hex')
const secret = () => randomBytes(32).toString('base64url')
const equal = (input, hash) =>
  typeof input === 'string' &&
  input.length <= 256 &&
  timingSafeEqual(Buffer.from(digest(input)), Buffer.from(hash))
const day = 86400000

export function accounts(db, codec, { maxAccounts = 200, joinCode = '', creatorCode = '', now = Date.now }) {
  const sql = (statement) => db.prepare(statement)
  const granted = (input) => !!creatorCode && equal(input, digest(creatorCode))
  const save = (id, profile) =>
    sql('UPDATE account SET profile=? WHERE id=?').run(codec.seal(profileRef(id), JSON.stringify(profile)), id)
  function register(data) {
    const creator = granted(data.invite)
    if (!joinCode && data.invite) requireInput(creator, '邀请码无效', 'invalid_invite', 403)
    requireInput(!joinCode || equal(data.invite, digest(joinCode)), '邀请码无效', 'invite_required', 403)
    requireInput(
      sql('SELECT count(*) AS n FROM account').get().n < maxAccounts,
      '注册名额已满',
      'registration_closed',
      403,
    )
    const token = secret()
    const me = { id: randomUUID(), name: text(data.name, 36) }
    sql('INSERT INTO account(id,secret,profile) VALUES(?,?,?)').run(
      me.id,
      digest(token),
      codec.seal(profileRef(me.id), JSON.stringify({ ...me, created: now(), creator })),
    )
    return { token, me }
  }

  function authenticate(key) {
    requireAccount(typeof key === 'string' && key.length > 0 && key.length <= 128)
    const hash = digest(key)
    const row =
      sql('SELECT id,secret,profile,NULL AS device FROM account WHERE secret=?').get(hash) ??
      sql(`SELECT a.id,a.secret,a.profile,d.id AS device FROM device d
        JOIN account a ON a.id=d.owner WHERE d.digest=? AND d.expires>?`).get(hash, now())
    requireAccount(row)
    const profile = JSON.parse(codec.open(profileRef(row.id), row.profile))
    // Only server-issued fields confer benefits. Legacy profiles have no membership.
    const author = {
      creator: profile.creator === true,
      created: Number.isSafeInteger(profile.created) ? profile.created : null,
      color: profile.color ?? 'tide',
      bio: profile.bio ?? '',
    }
    return { author, id: row.id, device: row.device, hash: row.secret, me: { id: row.id, name: profile.name } }
  }

  function manage(user, data) {
    const { id, me, hash, device, author } = user
    const timestamp = now()
    switch (data.action) {
      case 'state':
        return { me }
      case 'profile':
        me.name = text(data.name, 36)
        if (data.bio !== undefined) author.bio = data.bio === '' ? '' : text(data.bio, 96)
        if (data.color !== undefined) {
          requireInput(['tide', 'sky', 'coral', 'iris', 'ink'].includes(data.color))
          author.color = data.color
        }
        save(id, { ...me, ...author })
        return { me }
      case 'redeem':
        requireInput(granted(data.invite), '邀请码无效', 'invalid_invite', 403)
        if (!author.creator) save(id, { ...me, ...author, creator: true })
        return { ok: true }
      case 'connect': {
        requireAccount(!device)
        const label = text(data.label, 64)
        sql('DELETE FROM device WHERE owner=? AND expires<=?').run(id, timestamp)
        // A saved login key must still work after the author loses all registered devices.
        sql(
          'DELETE FROM device WHERE id IN (SELECT id FROM device WHERE owner=? ORDER BY created DESC, rowid DESC LIMIT -1 OFFSET 23)',
        ).run(id)
        const token = secret()
        const expires = timestamp + 90 * day
        sql('INSERT INTO device(id,owner,digest,label,created,expires) VALUES(?,?,?,?,?,?)').run(
          randomUUID(),
          id,
          digest(token),
          label,
          timestamp,
          expires,
        )
        return { token, me, expires }
      }
      case 'sessions': {
        const devices = sql(
          'SELECT id,label,created,expires FROM device WHERE owner=? AND expires>? ORDER BY created DESC',
        ).all(id, timestamp)
        return { devices, current: device }
      }
      case 'removeSession': {
        const target = text(data.device, 64)
        requireInput(target !== device, '请使用退出登录')
        sql('DELETE FROM device WHERE owner=? AND id=?').run(id, target)
        return { ok: true }
      }
      case 'disconnect':
        sql('DELETE FROM device WHERE owner=? AND id=?').run(id, device)
        return { ok: true }
      case 'prepareRotation': {
        requireAccount(equal(data.master, hash))
        const replacement = secret()
        const expires = timestamp + 10 * 60000
        sql('INSERT OR REPLACE INTO rotation(owner,digest,expires) VALUES(?,?,?)').run(
          id,
          digest(replacement),
          expires,
        )
        return { replacement, expires }
      }
      case 'confirmRotation': {
        // The client receives the replacement before the old key can be invalidated.
        const pending = sql('SELECT digest,expires FROM rotation WHERE owner=?').get(id)
        requireAccount(equal(data.master, hash))
        requireInput(
          pending && pending.expires > timestamp && equal(data.replacement, pending.digest),
          '新密钥已失效，请重新生成',
          'rotation_expired',
          409,
        )
        sql('UPDATE account SET secret=? WHERE id=?').run(pending.digest, id)
        sql('DELETE FROM rotation WHERE owner=?').run(id)
        sql('DELETE FROM device WHERE owner=? AND id IS NOT ?').run(id, device)
        return { ok: true }
      }
      case 'deleteAccount':
        requireAccount(equal(data.master, hash))
        requireInput(data.confirm === id, '账号确认不匹配')
        db.removeChunks?.(id)
        // The legacy vault has no foreign key. Remove its rows within this transaction.
        sql('DELETE FROM vault WHERE owner=?').run(id)
        sql('DELETE FROM account WHERE id=?').run(id)
        return { ok: true }
      default:
        requireInput(false, '操作不可用', 'unknown_action')
    }
  }
  return { register, authenticate, manage }
}
