// End-to-end checks use a throwaway account server, never the user's library.
const { chromium, webkit } = require('playwright')
const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const { once } = require('node:events')
const port = 42356
const home = 'http://127.0.0.1:' + port
async function run(engine) {
  const browser = await engine.launch(
    engine === chromium
      ? process.env.CHROME_PATH
        ? { executablePath: process.env.CHROME_PATH }
        : { channel: 'chrome' }
      : {},
  )
  const errors = []
  try {
    const open = async (label, width) => {
      const p = await browser.newPage({ viewport: { width, height: 880 }, reducedMotion: 'reduce' })
      p.setDefaultTimeout(6000)
      p.on('pageerror', (e) => errors.push(e.message))
      await p.goto(home + '/#/account/cloud')
      const get = (name) => p.getByRole('button', { name, exact: true }).first()
      const click = (name) => get(name).click()
      const signin = async (key) => {
        if (!(await p.locator('input[name=key]').count())) await click('密钥登录')
        await p.locator('input[name=key]').fill(key)
        await p.locator('input[name=label]').fill(label)
        await click('登录')
        await get('开启自动同步').waitFor()
      }
      const access = async () => {
        const summary = p.locator('.account-access summary')
        if (!(await p.locator('.account-access[open]').count())) await summary.click()
        await p.locator('.account-access ul').waitFor()
        assert.ok(await p.locator('.sp-main').evaluate((n) => n.scrollWidth <= n.clientWidth + 1))
      }
      const status = () =>
        p.evaluate(
          async () =>
            (
              await fetch('/api/ocera', {
                method: 'POST',
                headers: {
                  'content-type': 'application/json',
                  authorization: 'Bearer ' + localStorage.getItem('ocera:hub-key'),
                },
                body: JSON.stringify({ action: 'state' }),
              })
            ).status,
        )
      return { p, click, get, signin, access, status }
    }
    const a = await open('desktop', 1360)
    await a.p.fill('input[name=name]', 'author')
    await a.p.fill('input[name=label]', 'desktop')
    await a.click('生成登录密钥')
    const master = await a.p.locator('.sp-secret input').inputValue()
    await a.click('已妥善保存')
    await a.get('开启自动同步').waitFor()
    assert.ok(!(await a.p.evaluate((key) => JSON.stringify(localStorage).includes(key), master)))
    const b = await open('tablet', 375)
    await b.signin(master)
    await b.access()
    await a.p.bringToFront()
    await a.access()
    await a.click('移除设备')
    await a.get('移除设备').waitFor({ state: 'detached' })
    assert.equal(await b.status(), 401)
    await b.p.bringToFront()
    await b.p.reload()
    await b.signin(master)
    await a.p.bringToFront()
    await a.click('更换密钥')
    await a.p.fill('input[name=master]', master)
    const rotating = a.p.waitForResponse(
      (r) => r.url().endsWith('/api/ocera') && r.request().postDataJSON()?.action === 'prepareRotation',
    )
    await a.click('生成新密钥')
    assert.equal((await rotating).status(), 200)
    const next = await a.p.locator('.account-access input[readonly]').inputValue()
    assert.ok(next && next !== master)
    assert.equal(await b.status(), 200)
    await a.p.locator('.account-access input[type=checkbox]').check()
    await a.click('启用新密钥')
    await a.get('更换密钥').waitFor()
    assert.equal(await b.status(), 401)
    await a.click('退出登录')
    await a.get('登录').waitFor()
    await a.signin(next)
    await a.access()
    await a.click('注销账号')
    await a.p.fill('input[name=master]', next)
    await a.p.locator('.account-access input[type=checkbox]').check()
    a.p.once('dialog', (d) => d.accept())
    await a.click('确认注销')
    await a.get('登录').waitFor()
    await a.click('写作')
    assert.ok((await a.p.locator('.primary-writer .ProseMirror').innerText()).trim().length > 0)
    assert.deepEqual(errors, [])
    console.log(engine.name(), 'device revocation, key confirmation, deletion and local retention OK')
  } finally {
    await browser.close()
  }
}
// Keep authentication budgets independent across browser engines.
async function isolated(engine) {
  const server = spawn(process.execPath, ['serve.mjs', '--port', String(port)], {
    env: {
      ...process.env,
      OCERA_DB: ':memory:',
      OCERA_INVITE: '',
      OCERA_PUBLIC_ORIGIN: '',
      OCERA_KEY_FILE: '',
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  try {
    await Promise.race([
      once(server.stdout, 'data'),
      once(server, 'exit').then(() => {
        throw Error('Test server did not start')
      }),
    ])
    await run(engine)
  } finally {
    if (server.exitCode === null && server.signalCode === null) {
      const done = once(server, 'exit')
      server.kill()
      await done
    }
  }
}
async function main() {
  for (const engine of [chromium, webkit]) await isolated(engine)
}
main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
