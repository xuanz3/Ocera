import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openHub } from '../hub.mjs'
import { project } from '../src/story.ts'

const fails = (code) => (e) => e.code === code
function setup(t, options = {}) {
  let time = 300
  const hub = openHub(':memory:', { now: () => time, ...options })
  t.after(hub.close)
  const call = (key, action, data = {}) => hub.call(key, { ...data, action })
  const register = (name, invite) => call('', 'register', { name, invite })
  const connect = (user, label = 'Browser') => call(user.token, 'connect', { label }).token
  return { call, register, connect, advance: (ms) => (time += ms) }
}

test('invite and account limits apply before any profile is created', (t) => {
  const { register } = setup(t, { joinCode: 'test invite', maxAccounts: 1 })
  assert.throws(() => register('no'), fails('invite_required'))
  assert.throws(() => register(' ', 'test invite'), fails('invalid_request'))
  register('first', 'test invite')
  assert.throws(() => register('second', 'test invite'), fails('registration_closed'))
})
test('a session cannot mint another session or revoke a different account’s device', (t) => {
  const { call, register, connect, advance } = setup(t)
  const a = register('a'),
    b = register('b')
  const first = connect(a),
    second = connect(a),
    third = connect(b)
  const { current, devices } = call(first, 'sessions')
  assert.equal(devices.length, 2)
  assert.equal(JSON.stringify(devices).includes(first), false)
  assert.throws(() => connect({ token: first }), fails('invalid_credentials'))
  call(third, 'removeSession', { device: current })
  call(second, 'removeSession', { device: current })
  assert.throws(() => call(first, 'state'), fails('invalid_credentials'))
  call(third, 'disconnect')
  assert.throws(() => call(third, 'state'), fails('invalid_credentials'))
  advance(90 * 86400000)
  assert.throws(() => call(second, 'state'), fails('invalid_credentials'))
  assert.equal(call(a.token, 'state').me.name, 'a')
})
test('key rotation requires saved credentials and only preserves the confirming device', (t) => {
  const { call, register, connect, advance } = setup(t)
  const user = register('author'),
    master = user.token
  const a = connect(user),
    b = connect(user)
  assert.throws(() => call(a, 'prepareRotation', { master: 'wrong' }), fails('invalid_credentials'))
  const first = call(a, 'prepareRotation', { master })
  advance(600001)
  assert.throws(
    () => call(a, 'confirmRotation', { master, replacement: first.replacement }),
    fails('rotation_expired'),
  )
  const { replacement } = call(a, 'prepareRotation', { master })
  assert.throws(() => call(replacement, 'state'), fails('invalid_credentials'))
  call(master, 'state')
  call(a, 'confirmRotation', { master, replacement })
  assert.throws(() => call(b, 'state'), fails('invalid_credentials'))
  assert.throws(() => call(master, 'state'), fails('invalid_credentials'))
  assert.deepEqual(call(a, 'state'), call(replacement, 'state'))
})
test('deleting an account requires its own key and keeps an unrelated vault intact', (t) => {
  const { call, register, connect } = setup(t)
  const a = register('author'),
    b = register('coauthor')
  const s = connect(a),
    data = project('name', 'book')
  for (const key of [a.token, b.token]) call(key, 'push', { id: data.id, project: data, base: 0 })
  assert.throws(() => call(s, 'deleteAccount', { master: b.token, confirm: a.me.id }))
  assert.throws(() => call(s, 'deleteAccount', { master: a.token, confirm: b.me.id }))
  call(s, 'deleteAccount', { master: a.token, confirm: a.me.id })
  for (const key of [s, a.token]) assert.throws(() => call(key, 'index'), fails('invalid_credentials'))
  assert.deepEqual(call(b.token, 'pull', { id: data.id }).project, data)
})
test('withdrawal wins over in-flight uploads and retries do not grow the deletion log', (t) => {
  const { call, register } = setup(t, { maxProjects: 1 })
  const { token } = register('author'),
    story = project('name', 'book')
  const p = { id: story.id, project: story, base: 0 }
  assert.deepEqual(call(token, 'revoke', { id: story.id }), { rev: 1 })
  assert.deepEqual(call(token, 'revoke', { id: story.id }), { rev: 1 })
  assert.throws(() => call(token, 'push', p), fails('withdrawn'))
  assert.throws(() => call(token, 'revoke', { id: 'extra' }), fails('project_limit'))
})
