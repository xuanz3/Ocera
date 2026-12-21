import { RequestError, requireInput } from './errors.mjs'
import { windowLimit } from './limits.mjs'
import { MiB } from './config.mjs'

const utf8 = new TextDecoder('utf-8', { fatal: true })
async function readJson(req, limit) {
  const chunks = []
  let count = 0
  requireInput(Number(req.headers['content-length'] || 0) <= limit, '请求过大', 'body_limit', 413)
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    count += chunk.length
    requireInput(count <= limit, '请求过大', 'body_limit', 413)
    chunks.push(chunk)
  }
  try {
    return JSON.parse(utf8.decode(Buffer.concat(chunks, count)))
  } catch {
    throw new RequestError(400, 'invalid_json', '请求内容不正确')
  }
}

export function transport(
  call,
  authenticate,
  { origin, now, requestLimit = 300, accountLimit = 12, bodyLimit = 70 * MiB },
) {
  const requests = windowLimit({ budget: requestLimit, now })
  const attempts = windowLimit({ budget: accountLimit, now })
  const denied = () => new RequestError(429, 'rate_limit', '操作频繁，请稍后再试')
  let inFlight = 0
  return async function handle(req, res) {
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    const send = (status, payload) => {
      res.writeHead(status)
      res.end(JSON.stringify(payload))
    }
    inFlight++
    try {
      if (req.method !== 'POST') {
        res.setHeader('Allow', 'POST')
        throw new RequestError(405, 'method', '请使用 POST')
      }
      const expected = origin || 'http://' + req.headers.host
      requireInput(
        (!req.headers.origin || req.headers.origin === expected) &&
          (!req.headers['sec-fetch-site'] || ['same-origin', 'none'].includes(req.headers['sec-fetch-site'])),
        '请使用同源客户端',
        'origin',
        403,
      )
      requireInput(
        /^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type'] || '') &&
          !req.headers['content-encoding'],
        '需要 JSON 请求',
        'media_type',
        415,
      )
      // The listener is loopback-only. A public proxy overwrites X-Real-IP.
      const ip =
        (origin?.startsWith('https:') && req.headers['x-real-ip']?.slice(0, 64)) || req.socket.remoteAddress
      if (inFlight > 8 || !requests(ip)) throw denied()
      const key = /^Bearer ([A-Za-z0-9_-]{1,128})$/.exec(req.headers.authorization || '')?.[1] || ''
      // Do not buffer a manuscript for an anonymous or expired connection.
      const large = Number(req.headers['content-length']) > 16384 || !!req.headers['transfer-encoding']
      if (large && key) authenticate(key)
      const body = await readJson(req, large && key ? bodyLimit : Math.min(bodyLimit, 16384))
      if (
        ['register', 'connect', 'prepareRotation', 'confirmRotation', 'deleteAccount'].includes(body?.action) &&
        !attempts(ip)
      )
        throw denied()
      const result = call(key, body)
      send(200, result)
    } catch (err) {
      if (!req.complete) {
        res.setHeader('Connection', 'close')
        req.resume()
      }
      if (err.status === 429) res.setHeader('Retry-After', '60')
      if (err instanceof RequestError) return send(err.status, { error: err.message, code: err.code })
      console.error('hub request failed', err.code || err.name)
      send(500, { error: '服务暂不可用', code: 'internal_error' })
    } finally {
      inFlight--
    }
  }
}
