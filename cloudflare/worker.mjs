import { DurableObject } from 'cloudflare:workers'
import { Buffer } from 'node:buffer'
import { cloudDatabase } from './storage.mjs'
import { accountActions, service } from '../server/service.mjs'
import { RequestError, requireInput } from '../server/errors.mjs'
import { windowLimit } from '../server/limits.mjs'

const MiB = 1024 * 1024
function reply(data, status = 200) {
  const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
  if (status === 429) headers['Retry-After'] = '60'
  if (status === 405) headers.Allow = 'POST'
  return Response.json(data, { status, headers })
}
const unavailable = () => reply({ error: '账号服务暂不可用', code: 'unavailable' }, 503)
async function read(request, key, authenticate) {
  const declared = Number(request.headers.get('Content-Length') ?? Infinity)
  if (declared > 16384 && key) authenticate(key)
  const limit = key ? 7 * MiB : 16384
  const check = (size) => requireInput(size <= limit, '请求过大', 'body_limit', 413)
  if (Number.isFinite(declared)) check(declared)
  requireInput(request.body)
  let size = 0
  const chunks = []
  for await (const bytes of request.body) {
    size += bytes.byteLength
    check(size)
    chunks.push(bytes)
  }
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, size)))
  } catch {
    throw new RequestError(400, 'invalid_json', '请求内容不正确')
  }
}

export class OceraHub extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    const code = env.OCERA_CREATOR_CODE?.trim()
    if (!code || code.length < 8 || code.length > 128 || !/^[a-f0-9]{64}$/i.test(env.OCERA_STORAGE_KEY ?? ''))
      return
    this.api = service(cloudDatabase(ctx.storage), {
      creatorCode: code,
      joinCode: env.OCERA_REQUIRE_INVITE === 'false' ? '' : code,
      encryptionKey: Buffer.from(env.OCERA_STORAGE_KEY, 'hex'),
      quota: 64 * MiB,
      projectLimit: 6 * MiB,
      totalLimit: 512 * MiB,
      maxAccounts: 100,
    })
    this.requests = windowLimit({ budget: 300 })
    this.attempts = windowLimit({ budget: 12 })
    this.busy = false
  }
  async fetch(request) {
    if (!this.api) return unavailable()
    if (new URL(request.url).pathname === '/readyz') return reply({ ok: true })
    const ip = request.headers.get('CF-Connecting-IP') || 'local'
    if (!this.requests(ip)) return reply({ error: '操作频繁，请稍后再试', code: 'rate_limit' }, 429)
    const key = /^Bearer ([A-Za-z0-9_-]{1,128})$/.exec(request.headers.get('Authorization') || '')?.[1] || ''
    // Bound concurrent body buffers. Small device and index requests remain independent.
    const large = Number(request.headers.get('Content-Length') ?? Infinity) > 16384
    if (large && this.busy) return reply({ error: '服务暂不可用', code: 'busy' }, 503)
    if (large) this.busy = true
    try {
      const data = await read(request, key, this.api.authenticate)
      if (accountActions.has(data?.action) && !this.attempts(ip))
        throw new RequestError(429, 'rate_limit', '操作频繁，请稍后再试')
      return reply(this.api.call(key, data))
    } catch (err) {
      if (err instanceof RequestError) return reply({ error: err.message, code: err.code }, err.status)
      return unavailable()
    } finally {
      if (large) this.busy = false
    }
  }
}

export default {
  async fetch(request, env) {
    const { pathname, origin } = new URL(request.url)
    if (pathname === '/healthz') return reply({ ok: true })
    if (pathname === '/api/ocera') {
      if (request.method !== 'POST') return reply({ error: '请使用 POST', code: 'method' }, 405)
      const h = request.headers
      if (
        (h.has('Origin') && h.get('Origin') !== origin) ||
        !['same-origin', 'none', null].includes(h.get('Sec-Fetch-Site'))
      )
        return reply({ error: '请使用同源客户端', code: 'origin' }, 403)
      if (
        !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(h.get('Content-Type') || '') ||
        h.has('Content-Encoding')
      )
        return reply({ error: '需要 JSON 请求', code: 'media_type' }, 415)
    } else if (pathname !== '/readyz') return env.ASSETS.fetch(request)
    else if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405 })
    try {
      // One SQLite-backed object serializes the invitation pool and revision checks.
      return await env.HUB.getByName('ocera-v1').fetch(request)
    } catch {
      return unavailable()
    }
  },
}
