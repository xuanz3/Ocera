import assert from 'node:assert/strict'
import { test } from 'node:test'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer, request } from 'node:http'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { generateKey } from '../server/maintenance.mjs'

async function portNumber() {
  const server = createServer()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address()
  await new Promise((resolve) => server.close(resolve))
  return port
}

test('self-hosted process serves the configured host, rejects cross-origin writes and restarts with sealed data', async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'ocera-host-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  for (const file of ['src', 'server', 'hub.mjs', 'serve.mjs'])
    cpSync(file, join(cwd, file), { recursive: true })
  mkdirSync(join(cwd, 'dist'))
  writeFileSync(join(cwd, 'dist/index.html'), 'test entry')
  const key = join(cwd, 'key')
  generateKey(key)
  const config = {
    OCERA_KEY_FILE: key,
    OCERA_DB: join(cwd, 'vault.sqlite'),
    OCERA_INVITE: 'local-fixture-invitation',
    OCERA_PUBLIC_ORIGIN: 'https://write.example',
  }
  const port = await portNumber()
  const send = (path, body, headers = {}) =>
    new Promise((resolve, reject) => {
      const req = request(
        {
          host: '127.0.0.1',
          port,
          path,
          method: body ? 'POST' : 'GET',
          headers: {
            Host: 'write.example',
            Origin: config.OCERA_PUBLIC_ORIGIN,
            'Content-Type': 'application/json',
            ...headers,
          },
        },
        (res) => {
          let text = ''
          res.setEncoding('utf8')
          res.on('data', (chunk) => (text += chunk))
          res.on('end', () => resolve({ status: res.statusCode, body: text }))
        },
      )
      req.on('error', reject)
      req.end(body ? JSON.stringify(body) : undefined)
    })
  async function withServer(fn) {
    const child = spawn(process.execPath, ['serve.mjs', '--port', String(port)], {
      cwd,
      env: { ...process.env, ...config },
      stdio: ['ignore', 'pipe', 'inherit'],
    })
    const done = once(child, 'exit')
    try {
      await Promise.race([
        once(child.stdout, 'data'),
        done.then(() => {
          throw Error('Could not start service')
        }),
      ])
      return await fn()
    } finally {
      child.kill('SIGTERM')
      const [exit] = await done
      assert.equal(exit, 0)
    }
  }
  const token = await withServer(async () => {
    for (const path of ['/healthz', '/readyz']) assert.equal((await send(path)).status, 200)
    assert.equal((await send('/0.8.1.html')).body, 'test entry')
    assert.equal((await send('/', null, { Host: 'other.example' })).status, 403)
    const data = { action: 'register', invite: config.OCERA_INVITE, name: 'fixture author' }
    assert.equal((await send('/api/ocera', data, { Origin: 'https://other.example' })).status, 403)
    const registered = await send('/api/ocera', data)
    assert.equal(registered.status, 200)
    return JSON.parse(registered.body).token
  })
  const db = readFileSync(config.OCERA_DB)
  assert.ok(!db.includes(token) && !db.includes('fixture author'))
  await withServer(async () => {
    const result = await send('/api/ocera', { action: 'state' }, { Authorization: 'Bearer ' + token })
    assert.equal(JSON.parse(result.body).me.name, 'fixture author')
  })
})
