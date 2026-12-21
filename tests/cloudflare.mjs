// Run against a local Wrangler instance with disposable credentials only.
import assert from 'node:assert/strict'
import { project } from '../src/story.ts'
const home = 'http://127.0.0.1:42828'
const invite = process.env.OCERA_TEST_INVITE || 'test-only-code'
const send = async (action, data = {}, key = '', status = 200, origin = home) => {
  const res = await fetch(home + '/api/ocera', {
    method: 'POST',
    headers: {
      Origin: origin,
      'Content-Type': 'application/json',
      ...(key ? { Authorization: 'Bearer ' + key } : {}),
    },
    body: JSON.stringify({ action, ...data }),
  })
  const body = await res.json()
  assert.equal(res.status, status, action + ' ' + res.status + ' ' + (body.code || ''))
  return body
}
assert.equal((await fetch(home + '/readyz')).status, 200)
await send('register', { name: 'fixture' }, '', 403, 'https://example.com')
await send('register', { name: 'fixture', invite: 'invalid' }, '', 403)
const { token: master, me } = await send('register', { name: 'fixture', invite })
const { token } = await send('connect', { label: 'ios' }, master)
try {
  const a = await send('dashboard', {}, token)
  assert.ok(a.author.creator)
  assert.equal(a.quota, 128 * 1024 * 1024)
  await send('profile', { name: 'test', bio: 'Lighthouse', color: 'sky' }, token)
  const draft = project('harbor', 'tides')
  draft.chapters[0].text = '海风吹过灯塔。'.repeat(110000)
  const id = draft.id
  const uploaded = await send('push', { project: draft, base: 0, id }, token)
  assert.equal(uploaded.rev, 1)
  assert.deepEqual((await send('pull', { id }, master)).project, draft)
  await send('push', { project: draft, id, base: 0 }, token, 409)
  await send('revoke', { id }, token)
  await send('pull', { id }, master, 410)
  const b = await send('dashboard', {}, master)
  assert.equal(b.used, 0)
  assert.equal(b.author.bio, 'Lighthouse')
  const { replacement } = await send('prepareRotation', { master }, token)
  await send('confirmRotation', { master, replacement }, token)
  await send('state', {}, master, 401)
  await send('deleteAccount', { master: replacement, confirm: me.id }, token)
  await send('state', {}, token, 401)
  console.log(
    'Worker: invitation, profile, 2 MiB+ encrypted project, conflict, withdrawal, rotation and deletion passed',
  )
} catch (e) {
  await send('deleteAccount', { master, confirm: me.id }, master).catch(() => {})
  throw e
}
