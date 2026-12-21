// Check the production offline shell, including hosts that redirect /index.html.
const assert = require('node:assert/strict')
const { chromium, webkit } = require('playwright')
const http = require('node:http')
const { once } = require('node:events')
const origin = process.argv.includes('--worker') ? 'http://127.0.0.1:42828/' : 'http://127.0.0.1:4178/'
async function verify(engine) {
  const browser = await engine.launch(engine === chromium ? { channel: 'chrome' } : {})
  // WebKit's offline emulation can cancel navigation before the service worker receives it.
  // Drop the network for a disposable loopback origin instead.
  let connected = true
  const proxy = http.createServer((req, res) => {
    if (!connected || !['GET', 'HEAD'].includes(req.method)) return req.socket.destroy()
    const upstream = http.request(origin, { method: req.method, path: req.url }, (reply) => {
      res.writeHead(reply.statusCode, { ...reply.headers, 'cache-control': 'no-store' })
      reply.pipe(res)
    })
    upstream.on('error', () => res.destroy())
    upstream.end()
  })
  try {
    proxy.listen(0, '127.0.0.1')
    await once(proxy, 'listening')
    const home = 'http://127.0.0.1:' + proxy.address().port + '/'
    const p = await browser.newPage()
    p.setDefaultTimeout(16000)
    await p.goto(home)
    const editor = p.locator('.primary-writer .ProseMirror')
    await editor.waitFor()
    await p.waitForFunction(() => !!navigator.serviceWorker.controller)
    const urls = await p.evaluate(async () =>
      (
        await Promise.all(
          (await caches.keys()).map(async (key) =>
            (await (await caches.open(key)).keys()).map((r) => new URL(r.url).pathname),
          ),
        )
      ).flat(),
    )
    assert.ok(urls.includes('/index.html') && urls.includes('/download/index.html'))
    assert.ok(!urls.some((url) => url.startsWith('/downloads/') || url.startsWith('/api/')))
    connected = false
    await p.reload({ waitUntil: 'domcontentloaded' })
    await editor.waitFor()
    await p.goto(home + 'download/')
    await p.locator('.platform-list').waitFor()
    assert.equal(await p.locator('.platform-list a[download]').count(), 0)
    await p.locator('[data-platform=mac] button:enabled').waitFor()
    connected = true
    await p.locator('[data-platform=mac] button').click()
    await p.locator('[data-platform=mac] a[download]').waitFor()
    console.log(
      engine.name(),
      'offline writing, download availability after reconnect, and cache boundaries passed',
    )
  } finally {
    proxy.close()
    proxy.closeAllConnections()
    await browser.close()
  }
}
async function main() {
  for (const engine of [chromium, webkit]) await verify(engine)
}
main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
