// Use an in-memory hub or the test Worker on loopback. Never register against a public host.
const { chromium, webkit } = require('playwright')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { spawn } = require('node:child_process')
const { once } = require('node:events')
const { readFileSync } = require('node:fs')
const catalog = require('../download/catalog.json')
const worker = process.argv.includes('--worker')
const port = worker ? 42828 : 42836
const home = 'http://127.0.0.1:' + port
const invite = process.env.OCERA_TEST_INVITE || 'test-only-code'
function verify(bytes, entry) {
  assert.equal(bytes.length, entry.bytes)
  assert.equal(createHash('sha256').update(bytes).digest('hex'), entry.sha256)
}
async function packages() {
  const root = home + '/downloads/' + catalog.version + '/'
  const sums = await (await fetch(root + 'SHA256SUMS.txt')).text()
  for (const f of Object.values(catalog.files)) {
    const raw = await fetch(root + f.name, { redirect: 'error' })
    assert.equal(raw.status, 200)
    assert.ok(sums.includes(f.sha256 + '  ' + f.name))
    verify(Buffer.from(await raw.arrayBuffer()), f)
  }
  console.log('6 downloads match release checksums')
}
async function fits(page, label) {
  const issues = await page.evaluate(() => {
    const invalid = []
    if (document.documentElement.scrollWidth > innerWidth + 1) invalid.push('page')
    for (const el of document.querySelectorAll(
      '.sp-main, .account-welcome, .signed, .join-form, .platform-list article, .btn, .site-bar .wrap, footer.wrap',
    )) {
      if (el.scrollWidth > el.clientWidth + 2)
        invalid.push(el.className + ' ' + el.scrollWidth + '/' + el.clientWidth)
    }
    return invalid
  })
  assert.deepEqual(issues, [], label + ' ' + JSON.stringify(issues))
}
async function check(engine) {
  const browser = await engine.launch(
    engine === chromium
      ? process.env.CHROME_PATH
        ? { executablePath: process.env.CHROME_PATH }
        : { channel: 'chrome' }
      : {},
  )
  const errors = []
  try {
    // Intercept the first registration check before the offline shell takes control.
    const guest = await browser.newPage({ serviceWorkers: 'block' })
    guest.setDefaultTimeout(10000)
    const endpoint = home + '/api/ocera'
    await guest.route(endpoint, (route) => route.fulfill({ status: 503, json: { code: 'unavailable' } }))
    await guest.goto(home + '/#/account/cloud')
    const notice = guest.locator('.join-form [role=status]')
    await notice.waitFor()
    assert.equal(await guest.locator('.join-form [name=invite]').getAttribute('placeholder'), '输入邀请码')
    await guest.unroute(endpoint)
    await guest.evaluate(() => window.dispatchEvent(new Event('online')))
    await guest.locator('.invitation-hint').waitFor()
    assert.equal(await notice.count(), 0)
    await guest.close()

    const p = await browser.newPage({ viewport: { width: 1366, height: 850 }, reducedMotion: 'reduce' })
    p.on('pageerror', (e) => errors.push(e.message))
    p.setDefaultTimeout(12000)
    const q = (s) => p.locator(s)
    const click = (name) => p.getByRole('button', { name, exact: true }).first().click()
    const resize = async (width) => p.setViewportSize({ width, height: 840 })
    const app = home + '/#/account/cloud'
    await p.goto(home + '/download/')
    // Let WebKit finish the first round of availability checks before reloading.
    await q('[data-platform=linux] a[download]').waitFor()
    for (const lang of ['en', 'ja', 'ko', 'zh-TW', 'zh-CN']) {
      await p.evaluate((code) => localStorage.setItem('ocera:locale', code), lang)
      await p.goto(home + '/download/')
      await q('[data-platform=linux] a[download]').waitFor()
      assert.equal(await q('html').getAttribute('lang'), lang)
      assert.equal(await q('.platform-list a[download]').count(), 4)
      for (const width of [1366, 860, 680, 390, 320]) {
        await resize(width)
        await fits(p, lang + ' downloads ' + width)
      }
      if (lang === 'zh-CN') {
        const preview = await q('.screen img').getAttribute('src')
        await q('button.theme').click()
        await p.waitForFunction(
          (before) => document.querySelector('.screen img')?.getAttribute('src') !== before,
          preview,
        )
        const [saved] = await Promise.all([
          p.waitForEvent('download'),
          q('[data-platform=mac] a[download]').click(),
        ])
        assert.equal(saved.suggestedFilename(), catalog.files.mac.name)
        verify(readFileSync(await saved.path()), catalog.files.mac)
        await q('[data-platform=ios] a').click()
        await q('#ios[open]').waitFor()
        await q('#ios summary').click()
        await q('[data-platform=ios] a').click()
        await q('#ios[open]').waitFor()
      }
      await p.goto(app)
      await q('.join-form').waitFor()
      await fits(p, lang + ' signup')
      assert.equal(await q('.account-welcome img').count(), 0)
      assert.equal(await q('.account-welcome > .join-form').count(), 1)
    }
    await resize(1366)
    await q('.join-form [name=name]').fill('北岸')
    await q('.invitation-hint').waitFor()
    if (worker) await q('.join-form [name=invite]').fill(invite)
    await click('生成登录密钥')
    await q('.sp-secret input').waitFor()
    const master = await q('.sp-secret input').inputValue()
    await click('已妥善保存')
    await q('.author-heading').waitFor()
    if (!worker) {
      assert.equal(await q('.author-space progress').getAttribute('max'), String(64 * 1024 * 1024))
      await q('.redeem input').fill(invite)
      await click('领取')
    }
    await q('.founder').waitFor()
    assert.equal(await q('.author-space progress').getAttribute('max'), String(128 * 1024 * 1024))
    await click('编辑资料')
    await q('input[name=bio]').fill('海边的故事')
    await q('.edit-author input[name=name]').fill('南岸')
    await q('.color-picker label').nth(1).click()
    await q('.edit-author button.primary').click()
    await q('.author-title p').waitFor()
    await p.reload()
    await q('.author-title p').waitFor()
    assert.equal(await q('.author-title p').innerText(), '海边的故事')
    assert.equal(await q('.author-heading .author-avatar').innerText(), '南')
    assert.equal(await q('.author-heading .author-avatar').getAttribute('data-tone'), 'sky')
    for (const width of [1120, 768, 390, 320]) {
      await resize(width)
      await fits(p, 'signed in ' + width)
    }
    if (worker) {
      const request = async (action, body = {}) =>
        (
          await fetch(home + '/api/ocera', {
            method: 'POST',
            headers: { Authorization: 'Bearer ' + master, 'Content-Type': 'application/json' },
            body: JSON.stringify({ action, ...body }),
          })
        ).json()
      const { me } = await request('state')
      assert.ok((await request('deleteAccount', { master, confirm: me.id })).ok)
    }
    assert.deepEqual(errors, [])
    console.log(
      engine.name(),
      '5 languages, download, installation help, invitation, profile persistence and mobile layout passed',
    )
  } finally {
    await browser.close()
  }
}
async function run() {
  await packages()
  for (const engine of [chromium, webkit]) await check(engine)
}
async function main() {
  if (worker) return run()
  const server = spawn(process.execPath, ['serve.mjs', '--port', String(port)], {
    env: {
      ...process.env,
      OCERA_DB: ':memory:',
      OCERA_INVITE: '',
      OCERA_CREATOR_CODE: invite,
      OCERA_PUBLIC_ORIGIN: '',
      OCERA_KEY_FILE: '',
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  try {
    await Promise.race([
      once(server.stdout, 'data'),
      once(server, 'exit').then(() => {
        throw Error('Server did not start')
      }),
    ])
    await run()
  } finally {
    server.kill()
  }
}
main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
