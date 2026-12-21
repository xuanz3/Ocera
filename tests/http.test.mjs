import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { openHub } from '../hub.mjs'
import { settings } from '../server/config.mjs'
import { windowLimit } from '../server/limits.mjs'
import { project } from '../src/story.ts'

async function fixture(t, config = {}) {
  const hub = openHub(':memory:', config)
  const server = createServer(hub.handle)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve))
    hub.close()
  })
  const base = 'http://127.0.0.1:' + server.address().port
  return async (data, token = '', options = {}) => {
    const r = await fetch(base + '/api/ocera', {
      method: 'POST',
      headers: {
        'content-type': 'application/json; charset=utf-8',
        origin: base,
        ...(token ? { authorization: 'Bearer ' + token } : {}),
        ...options,
      },
      body: typeof data === 'string' ? data : JSON.stringify(data),
    })
    assert.equal(r.headers.get('cache-control'), 'no-store')
    return { status: r.status, body: await r.json(), retry: r.headers.get('retry-after') }
  }
}
test('reject foreign origins, invalid JSON and oversized anonymous bodies before any writes', async (t) => {
  const send = await fixture(t)
  const payload = { action: 'register', name: 'tester' }
  assert.equal((await send(payload, '', { origin: 'https://example.com' })).status, 403)
  assert.equal((await send(payload, '', { 'content-type': 'text/plain' })).status, 415)
  assert.equal((await send('{')).status, 400)
  assert.equal((await send(null)).status, 400)
  assert.equal((await send('a'.repeat(18000))).status, 413)
  assert.equal((await send({ action: 'state' }, 'invalid')).status, 401)
  const { body } = await send(payload)
  assert.equal((await send({ action: 'index' }, body.token)).status, 200)
})
test('JSON errors distinguish stale revisions, revoked records, bad content and quota', async (t) => {
  const send = await fixture(t, { quota: 2048 })
  const {
    body: { token },
  } = await send({ action: 'register', name: 'tester' })
  const item = project('workspace', 'book')
  const push = { action: 'push', id: item.id, base: 0, project: item }
  assert.equal((await send({ ...push, project: { ...item, secret: 'invalid' } }, token)).status, 422)
  assert.equal(
    (await send({ ...push, project: { ...item, name: 'x'.repeat(3000) } }, token)).body.code,
    'quota_exceeded',
  )
  assert.equal((await send(push, token)).status, 200)
  assert.equal((await send(push, token)).status, 409)
  await send({ action: 'revoke', id: item.id }, token)
  assert.equal((await send(push, token)).status, 410)
})
test('limit repeated account operations and expire unused windows', async (t) => {
  let time = 0
  const now = () => time
  const send = await fixture(t, { accountLimit: 1, now })
  const payload = { action: 'register', name: 'tester' }
  await send(payload)
  const r = await send(payload)
  assert.equal(r.status, 429)
  assert.equal(r.retry, '60')
  const allow = windowLimit({ budget: 2, period: 10, maxKeys: 1, now })
  assert.ok(allow('a') && allow('a') && !allow('a') && !allow('b'))
  time = 60000
  assert.ok(allow('b'))
  assert.equal((await send(payload)).status, 200)
})
test('reject incomplete public settings and invalid numeric options', () => {
  const args = ['--hub']
  const origin = { OCERA_PUBLIC_ORIGIN: 'https://write.example' }
  assert.throws(() => settings(args, origin))
  assert.throws(() => settings(args, { ...origin, OCERA_PUBLIC_ORIGIN: 'http://write.example' }))
  for (const invalid of ['0', '17.5', '-1', '65536', '']) assert.throws(() => settings(['--port', invalid], {}))
  const config = settings(args, { OCERA_DB: ':memory:', OCERA_QUOTA_MIB: '32' })
  assert.equal(config.options.quota, 32 * 1024 * 1024)
  assert.equal(config.local.hostname, '127.0.0.1')
})

test('competing devices cannot overwrite the accepted draft or revive a withdrawn revision', async (t) => {
  const send = await fixture(t)
  const { body: owner } = await send({ action: 'register', name: 'writer' })
  const devices = await Promise.all(
    ['laptop', 'phone'].map(async (label) => {
      const session = await send({ action: 'connect', label }, owner.token)
      assert.equal(session.status, 200)
      return session.body.token
    }),
  )
  const draft = project('harbour', 'letters')
  const id = draft.id
  const push = (token, base, project) => send({ action: 'push', id, project, base }, token)
  assert.equal((await push(devices[0], 0, draft)).body.rev, 1)

  // Use distinct snapshots above the anonymous request limit so both uploads require authentication.
  const edits = devices.map((_, i) => {
    const copy = structuredClone(draft)
    copy.chapters[0].text = String(i) + '雾港'.repeat(4000)
    return copy
  })
  const results = await Promise.all(devices.map((token, i) => push(token, 1, edits[i])))
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409])
  const winner = results.findIndex((r) => r.status === 200)
  const other = 1 - winner
  assert.equal(results[other].body.code, 'revision_conflict')
  const pull = () => send({ action: 'pull', id }, devices[other])
  assert.deepEqual((await pull()).body, { rev: 2, project: edits[winner] })

  const revoke = () => send({ action: 'revoke', id }, devices[winner])
  const [late, withdrawn] = await Promise.all([push(devices[other], 2, edits[other]), revoke()])
  // Both interleavings are valid. The final state must be the same in either case.
  assert.ok([200, 410].includes(late.status))
  assert.equal(withdrawn.status, 200)
  const rev = late.status === 200 ? 4 : 3
  assert.equal(withdrawn.body.rev, rev)
  assert.equal((await revoke()).body.rev, rev)
  assert.equal((await pull()).status, 410)
  assert.equal((await push(devices[other], rev, draft)).status, 410)
  const index = await send({ action: 'index' }, devices[other])
  assert.deepEqual(index.body.files, [{ id, bytes: 0, rev, gone: 1 }])
})
