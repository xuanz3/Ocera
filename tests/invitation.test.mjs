import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openHub } from '../hub.mjs'
import { project } from '../src/story.ts'
const creatorCode = 'fixture-only'
test('a valid creator code grants double storage, never stacks, and survives profile changes', (t) => {
  const hub = openHub(':memory:', { creatorCode, quota: 2048 })
  t.after(hub.close)
  const request = (action, params = {}) => hub.call('', { action, ...params })
  assert.deepEqual(request('registration'), { required: false, rewards: true })
  assert.throws(() => request('register', { name: 'A', invite: 'error' }), { code: 'invalid_invite' })
  const { token } = request('register', { name: 'A', creator: true })
  const use = (action, params = {}) => hub.call(token, { action, ...params })
  const draft = project('test', 'book')
  draft.chapters[0].text = 'x'.repeat(2200)
  const data = { project: draft, base: 0, id: draft.id }
  assert.throws(() => use('push', data), { code: 'quota_exceeded' })
  use('profile', { name: 'B', creator: true })
  assert.equal(use('dashboard').author.creator, false)
  assert.throws(() => use('redeem', { invite: 'bad' }), { code: 'invalid_invite' })
  use('redeem', { invite: creatorCode })
  use('redeem', { invite: creatorCode })
  use('profile', { name: 'C', bio: 'Sea', color: 'iris' })
  use('push', data)
  const device = use('connect', { label: 'laptop' })
  const result = hub.call(device.token, { action: 'dashboard' })
  assert.equal(result.author.creator, true)
  assert.equal(result.author.bio, 'Sea')
  assert.equal(result.devices, 1)
  assert.equal(result.projects, 1)
  assert.equal(result.quota, 4096)
  assert.equal(result.quota, use('index').quota)
  assert.ok(result.used > 2048)
  assert.ok(!JSON.stringify(result).includes(creatorCode))
  const registered = request('register', { name: 'D', invite: creatorCode })
  assert.equal(hub.call(registered.token, { action: 'index' }).quota, 4096)
})
test('a reward cannot bypass a separate registration restriction', (t) => {
  const hub = openHub(':memory:', { creatorCode, joinCode: 'members' })
  t.after(hub.close)
  assert.throws(() => hub.call('', { action: 'register', name: 'D', invite: creatorCode }), {
    code: 'invite_required',
  })
})
