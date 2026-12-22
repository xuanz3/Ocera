import { spawn } from 'node:child_process'
import { createReadStream } from 'node:fs'
import { realpath, stat } from 'node:fs/promises'
import { createServer, request } from 'node:http'
import { dirname, extname, isAbsolute, join, relative, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import { mkdir } from 'node:fs/promises'
import { settings } from './server/config.mjs'

// Local launchers can load private settings without putting them in the web bundle.
if (process.env.OCERA_DB !== ':memory:') {
  try {
    process.loadEnvFile(new URL('./.env.local', import.meta.url))
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
}
const { local, site: home, launch, port, database, hub: enabled, options } = settings()
const root = fileURLToPath(new URL('./dist/', import.meta.url))
const marker = 'Ocera-local-v1'
let hub
if (enabled) {
  process.umask(0o077)
  const { outsideWebRoot } = await import('./server/database.mjs')
  if (process.env.OCERA_KEY_FILE) outsideWebRoot(process.env.OCERA_KEY_FILE)
  if (database !== ':memory:') await mkdir(dirname(database), { recursive: true, mode: 0o700 })
  const { openHub } = await import('./hub.mjs')
  hub = openHub(database, options)
}
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.apk': 'application/vnd.android.package-archive',
  '.zip': 'application/zip',
  '.txt': 'text/plain; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
}

function openBrowser() {
  const [tool, ...options] =
    process.platform === 'win32'
      ? ['rundll32.exe', 'url.dll,FileProtocolHandler']
      : [process.platform === 'darwin' ? 'open' : 'xdg-open']
  const child = spawn(tool, [...options, home.href], { stdio: 'ignore' })
  child.on('error', () => console.warn('Open this address in your browser', home.href))
}

// Never direct the user's browser to an unrelated process occupying this port.
function alreadyRunning() {
  return new Promise((resolve) => {
    const check = request(local, { method: 'HEAD', signal: AbortSignal.timeout(2000) }, (res) => {
      res.resume()
      resolve(res.statusCode === 200 && res.headers['x-ocera-server'] === marker)
    })
    check.on('error', () => resolve(false))
    check.end()
  })
}

const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-cache')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
  res.setHeader('X-Frame-Options', 'DENY')
  // WebKit sends a null Origin for same-site POSTs under no-referrer.
  res.setHeader('Referrer-Policy', 'same-origin')
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "base-uri 'none'",
      "object-src 'none'",
      "frame-ancestors 'none'",
      "form-action 'self'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "worker-src 'self' blob:",
      "connect-src 'self' data: blob: http://127.0.0.1:11434",
    ].join('; '),
  )
  if (req.headers.host !== home.host) return res.writeHead(403).end()
  if (req.url === '/healthz' || req.url === '/readyz') {
    if (!['GET', 'HEAD'].includes(req.method)) return res.writeHead(405, { Allow: 'GET, HEAD' }).end()
    let ok = req.url === '/healthz'
    if (!ok) {
      try {
        ok = (await stat(join(root, 'index.html'))).isFile() && (!hub || hub.ready())
      } catch {
        ok = false
      }
    }
    return res
      .writeHead(ok ? 200 : 503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      .end(JSON.stringify({ ok }))
  }
  if (req.url === '/api/ocera' && hub) return hub.handle(req, res)
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405, { Allow: 'GET, HEAD' }).end()
  try {
    const path = decodeURIComponent(req.url.split(/[?#]/, 1)[0])
    if (
      !path.startsWith('/') ||
      path.startsWith('//') ||
      path.includes('\\') ||
      path.includes('\0') ||
      path.split('/').some((part) => part.startsWith('.'))
    ) {
      return res.writeHead(400).end()
    }
    // Keep previously shared deep links on the same browser origin and library.
    const entry = path === '/' || path === '/0.8.1.html' || path === '/0.9.0.html' || path === '/0.9.1.html'
    const target = path === '/download' || path === '/download/' ? '/download/index.html' : path
    const file = await realpath(join(root, entry ? 'index.html' : target))
    const rel = relative(await realpath(root), file)
    if (isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep)) return res.writeHead(403).end()
    const info = await stat(file)
    if (!info.isFile()) return res.writeHead(404).end()
    res.writeHead(200, {
      'Content-Type': mime[extname(file).toLowerCase()] ?? 'application/octet-stream',
      'Content-Length': info.size,
      'X-Ocera-Server': marker,
    })
    if (req.method === 'HEAD') return res.end()
    await pipeline(createReadStream(file), res)
  } catch (error) {
    if (!res.headersSent) res.writeHead(error instanceof URIError ? 400 : 404).end()
  }
})

server.headersTimeout = 15000
server.requestTimeout = 60000
server.keepAliveTimeout = 5000
server.maxRequestsPerSocket = 500
let stopping = false
function shutdown() {
  if (stopping) return
  stopping = true
  const deadline = setTimeout(() => server.closeAllConnections(), 15000)
  deadline.unref()
  server.close(() => {
    clearTimeout(deadline)
    hub?.close()
  })
}
process.once('SIGINT', shutdown)
process.once('SIGTERM', shutdown)

server.once('error', async (error) => {
  hub?.close()
  if (error.code === 'EADDRINUSE' && home.origin === local.origin && launch && (await alreadyRunning())) {
    console.log('Ocera is running at', home.href)
    openBrowser()
    return
  }
  console.error(
    error.code === 'EADDRINUSE' ? `Port ${port} is in use. Check for another running instance.` : error.message,
  )
  process.exitCode = 1
})

if (
  await stat(join(root, 'index.html')).then(
    (info) => info.isFile(),
    () => false,
  )
) {
  server.listen(port, local.hostname, () => {
    console.log('Local Ocera address', home.href)
    if (launch) openBrowser()
  })
} else {
  hub?.close()
  console.error('Missing dist/index.html. Run npm run build first.')
  process.exitCode = 1
}
