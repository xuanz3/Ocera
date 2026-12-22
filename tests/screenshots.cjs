// Exercise the production build in an empty profile. Only write screenshots
// after all views have loaded and passed their English-language checks.
const { chromium } = require('playwright')
const { build } = require('esbuild')
const assert = require('node:assert/strict')
const { writeFileSync } = require('node:fs')

async function capture() {
  const seed = await build({
    entryPoints: ['tests/fixtures/harbor.ts'],
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'harbor',
  })
  const { preview } = await import('vite')
  const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0, open: false } })
  const home = 'http://127.0.0.1:' + server.httpServer.address().port + '/'
  let browser
  try {
    browser = await chromium.launch(
      process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
    )
    const p = await browser.newPage({
      locale: 'en-US',
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
      reducedMotion: 'reduce',
      serviceWorkers: 'block',
    })
    p.setDefaultTimeout(9000)
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('request', (request) => {
      if (request.url().startsWith(home + 'images/')) errors.push('Unexpected sample artwork request')
    })
    await p.route(home + 'fixture', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Fixture</title>' }),
    )
    await p.goto(home + 'fixture')
    await p.addScriptTag({ content: seed.outputFiles[0].text })
    await p.evaluate(() => window.harbor.seed())
    const files = []
    for (const dark of [false, true]) {
      if (dark) {
        await p.goto(home + 'fixture')
        await p.evaluate(() => localStorage.setItem('ocera:style', JSON.stringify({ dark: true })))
      }
      for (const [name, route, selector] of [
        ['writing', 'write', '.primary-writer .ProseMirror'],
        ['planet', 'world/map', '.map-pane canvas'],
        ['people', 'world/person', '.oa-person'],
      ]) {
        await p.goto(home + '#/' + route)
        await p.locator(selector).first().waitFor()
        await p.evaluate(async () => {
          await document.fonts.ready
          await Promise.all(Array.from(document.images).map((i) => i.decode()))
          await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        })
        const visible = await p.locator('body').innerText()
        const foreign = visible
          .split('\n')
          .filter((text) =>
            /[\p{Script=Han}\p{Script=Hangul}\p{Script=Katakana}\p{Script=Hiragana}]/u.test(text),
          )
        if (foreign.length) errors.push(name + ' ' + JSON.stringify(foreign))
        assert.equal(await p.locator('html').getAttribute('lang'), 'en')
        assert.ok(visible.includes('Tidemarch'))
        files.push([
          name + (dark ? '-dark' : ''),
          await p.screenshot({ type: 'jpeg', quality: 94, animations: 'disabled', caret: 'hide' }),
        ])
      }
    }
    assert.deepEqual(errors, [])
    for (const [name, buffer] of files) writeFileSync('docs/screenshots/' + name + '.jpg', buffer)
    console.log('English writing, map and character views captured at 1440 x 900.')
  } finally {
    await browser?.close()
    await server.close()
  }
}
capture().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
