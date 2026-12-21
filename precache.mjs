import { createHash } from 'node:crypto'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const dist = fileURLToPath(new URL('./dist/', import.meta.url))
// A release-specific entry can load the new shell while an older tab keeps its own offline cache.
// It uses the same origin and the same local library as the main entry.
const { version } = JSON.parse(await readFile(new URL('./package.json', import.meta.url), 'utf8'))
await writeFile(join(dist, version + '.html'), await readFile(join(dist, 'index.html')))
const digest = (data) => createHash('sha256').update(data).digest('base64')
const files = []

// Only built application files are eligible. Never cache project data or
// arbitrary requests made by the author while using the app.
async function collect(directory, prefix) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || (prefix === '/' && entry.name === 'downloads')) continue
    const path = join(directory, entry.name)
    const url = prefix + encodeURIComponent(entry.name)
    if (entry.isDirectory()) await collect(path, url + '/')
    else if (
      entry.isFile() &&
      url !== '/sw.js' &&
      /\.(?:html|m?js|css|webmanifest|wasm|woff2?|ttf|otf|ico|svg|png|jpe?g|webp|gif|avif)$/i.test(url)
    ) {
      files.push([url, 'sha256-' + digest(await readFile(path))])
    }
  }
}

await collect(dist, '/')
if (!files.some(([url]) => url === '/index.html')) throw new Error('Missing dist/index.html')
files.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
const manifest = JSON.stringify(files)
const worker = `// Close all open app windows to apply updates safely.
const prefix = 'ocera-shell-'
const cacheName = prefix + '${digest(manifest)}'
const assets = new Map(${manifest})

self.addEventListener('install', event => {
  // Keep the previous worker active if even one file fails to load or verify.
  const requests = Array.from(assets, ([url, integrity]) => new Request(url, { cache: 'reload', integrity }))
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(requests)))
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== cacheName) await caches.delete(key)
    }
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', event => {
  const request = event.request
  if (request.method !== 'GET' || request.headers.has('range')) return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  const path = url.pathname.endsWith('/') ? url.pathname + 'index.html' : url.pathname
  if (!assets.has(path)) return
  event.respondWith((async () => {
    const cache = await caches.open(cacheName)
    const stored = await cache.match(path)
    if (!stored) return fetch(request)
    // Static hosts may redirect /index.html to /. Navigations cannot reuse a redirected response.
    if (request.mode === 'navigate' && stored.redirected)
      return new Response(stored.body, { headers: stored.headers, status: stored.status })
    return stored
  })())
})
`

await writeFile(join(dist, 'sw.js'), worker)
console.log(`Offline manifest generated for ${files.length} files.`)
