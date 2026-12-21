const { chromium, webkit } = require('playwright')
const { spawn } = require('node:child_process')
const { once } = require('node:events')
const assert = require('node:assert/strict')
const path = require('node:path')
const port = process.env.PORT_TEST || '42344'
const url = 'http://127.0.0.1:' + port
async function test(engine) {
  const server = spawn(process.execPath, ['serve.mjs', '--port', port], {
    env: {
      ...process.env,
      OCERA_DB: ':memory:',
      OCERA_INVITE: '',
      OCERA_PUBLIC_ORIGIN: '',
      OCERA_KEY_FILE: '',
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  let browser
  try {
    await Promise.race([
      once(server.stdout, 'data'),
      once(server, 'exit').then(() => {
        throw Error('Test port unavailable')
      }),
    ])
    browser = await engine.launch(engine === chromium ? { channel: 'chrome' } : {})
    let errors = []
    async function session() {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 920 } })
      const p = await ctx.newPage()
      p.setDefaultTimeout(6000)
      p.on('pageerror', (e) => errors.push(e))
      p.on('dialog', (d) => d.accept())
      await p.goto(url)
      const b = (name) => p.getByRole('button', { name, exact: true }).first()
      const click = (name) => b(name).click()
      const q = (s) => p.locator(s)
      const snap = async (name) => {
        if (process.env.OCERA_SHOTS) {
          await p.waitForTimeout(300)
          await p.screenshot({ path: path.join(process.env.OCERA_SHOTS, name + '.jpg'), quality: 93 })
        }
      }
      const account = async (name, credential) => {
        await click('账号与设置')
        if (credential) {
          await click('密钥登录')
          await q('input[name=key]').fill(credential)
          await click('登录')
        } else {
          await q('input[name=name]').fill(name)
          await click('生成登录密钥')
          await q('.sp-secret').waitFor()
          credential = await q('.sp-secret input').inputValue()
          await click('已妥善保存')
        }
        await b('开启自动同步').waitFor()
        return credential
      }
      const sync = async (first = false) => {
        await click(first ? '开启自动同步' : '立即同步')
        await p.waitForFunction(
          () =>
            document.querySelector('progress') &&
            [...document.querySelectorAll('button')].some((x) => x.textContent === '立即同步' && !x.disabled),
        )
        const status = await q('.sp-main [role=status]').innerText()
        assert.match(status, /完成|副本|另存|预览/)
      }
      const text = async (t) => {
        await p.keyboard.press('Escape')
        await q('.primary-writer .ProseMirror').click()
        await p.keyboard.insertText(t)
        await p.waitForTimeout(450)
        await click('账号与设置')
        await b('立即同步').waitFor()
      }
      return { p, q, b, click, account, sync, text, snap }
    }
    const a = await session(),
      b = await session()
    await a.click('世界观')
    const canvas = a.q('.planet canvas')
    await canvas.waitFor()
    assert.equal(await a.q('dialog[open],.top [aria-label=分支]').count(), 0)
    assert.doesNotMatch(await a.q('body').innerText(), /创作广场|会员|商店|发布与授权|委托与资产/)
    await a.snap('planet8-' + engine.name())
    await a.click('街区')
    await a.p.waitForFunction(() => document.querySelector('canvas').dataset.level === '4')
    await a.click('建筑')
    await a.p.waitForFunction(() => document.querySelector('canvas').dataset.zoom === '15.00')
    await a.snap('town8-' + engine.name())
    await a.click('绘制')
    await a.q('.map-palette').getByText('建筑', { exact: true }).click()
    for (const [x, y] of [
      [330, 270],
      [460, 252],
      [470, 340],
      [350, 340],
    ])
      await canvas.click({ position: { x, y } })
    await a.p.getByLabel('地图名称').fill('南岸海关')
    await a.q('.map-card input[type=number]').fill('85')
    await a.click('保存绘制')
    await a.click('撤销地图操作')
    await a.click('重做地图操作')
    await a.click('图层')
    await a.q('.map-list').getByText('南岸海关').click()
    await a.click('关闭面板')
    await a.p.waitForTimeout(700)
    await a.p.reload()
    await a.click('图层')
    await a.q('.map-list').getByText('南岸海关').click()
    await a.click('编辑')
    assert.equal(await a.q('.map-card input[type=number]').inputValue(), '85')
    await a.click('关闭面板')
    await a.click('查看整颗星球')
    await a.p.waitForTimeout(430)
    await a.click('绘制')
    await a.q('.map-palette').getByText('大陆', { exact: true }).click()
    const rect = await canvas.boundingBox()
    await a.p.mouse.move(rect.x + 180, rect.y + 260)
    await a.p.mouse.down()
    for (const [x, y] of [
      [310, 180],
      [420, 245],
      [270, 330],
    ])
      await a.p.mouse.move(rect.x + x, rect.y + y, { steps: 8 })
    await a.p.mouse.up()
    await a.p.getByLabel('地图名称').fill('南岸')
    await a.click('保存绘制')
    await a.click('图层')
    await a.q('.map-list').getByText('南岸', { exact: true }).waitFor()
    await a.click('人物脉络')
    await a.q('label').filter({ hasText: '单向关系' }).click()
    await a.click(/^日常模拟/)
    await a.click('创建章节快照')
    await a.click('+24 小时')
    await a.click('放入灵感箱')
    await a.p.keyboard.press('Escape')
    await a.p.reload()
    await a.click('世界观')
    await a.click(/^日常模拟/)
    await a.q('.sp-head button').filter({ hasText: '灵感箱' }).click()
    await a.click('生成草稿')
    await a.click('确认收录到设定集')
    await a.click('设定集')
    await a.q('.sp-main .sp-row').first().waitFor()
    await a.p.keyboard.press('Escape')
    const credentials = await a.account('北岬书房')
    await a.sync(true)
    await b.account('', credentials)
    await b.sync(true)
    await a.text('修改甲')
    await a.sync()
    await b.sync()
    await b.p.keyboard.press('Escape')
    await b
      .q('.primary-writer .ProseMirror')
      .getByText(/修改甲/)
      .first()
      .waitFor()
    await b.click('世界观')
    await b.click(/^日常模拟/)
    await b.click('创建章节快照')
    await b.click('+1 小时')
    await b.click('放入灵感箱')
    await b.click('账号与设置')
    await b.text('乙的新稿')
    await a.click('设为私密并撤回')
    await a.q('.sp-main [role=status]').filter({ hasText: '已撤回' }).waitFor()
    await b.click('立即同步')
    await b.p.waitForTimeout(600)
    await b.p.keyboard.press('Escape')
    await b
      .q('.primary-writer .ProseMirror')
      .getByText(/乙的新稿/)
      .first()
      .waitFor()
    await b.click('世界观')
    await b.click(/^日常模拟/)
    await b.q('.sp-head button').filter({ hasText: '灵感箱' }).click()
    await b.b('生成草稿').waitFor()
    await b.click('账号与设置')
    await b.click('退出登录')
    await b.b('登录').waitFor()
    assert.deepEqual(errors, [])
    console.log('Planet editing, undo, persistence, simulation, sync and withdrawal passed')
  } finally {
    await browser?.close()
    server.kill()
  }
}
;(async () => {
  for (const name of process.argv.slice(2).length ? process.argv.slice(2) : ['chromium', 'webkit']) {
    console.log(name)
    await test(name === 'webkit' ? webkit : chromium)
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
