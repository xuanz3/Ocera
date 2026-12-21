// Isolated local browser profiles. Every fixture comes from the app's own sample.
const assert = require('node:assert/strict')
const { readFile } = require('node:fs/promises')
const { chromium, webkit } = require('playwright')
const home = new URL(process.env.OCERA_URL || 'http://127.0.0.1:4178/')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(home.hostname))
const engines = process.argv.slice(2)
async function run(engine) {
  const browser = await engine.launch(
    engine === chromium
      ? process.env.CHROME_PATH
        ? { executablePath: process.env.CHROME_PATH }
        : { channel: 'chrome' }
      : {},
  )
  let isolated
  try {
    // WebKit's simulated offline switch can abort navigation before service
    // worker dispatch. Take a separate, temporary production origin down instead.
    let url = home
    if (engine === webkit) {
      const { preview } = await import('vite')
      isolated = await preview({
        configFile: false,
        preview: { host: '127.0.0.1', port: 0, open: false, headers: { 'Cache-Control': 'no-store' } },
      })
      url = new URL('http://127.0.0.1:' + isolated.httpServer.address().port + '/')
    }
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const p = await ctx.newPage()
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    ctx.on('request', (r) => {
      if (/^https?:/.test(r.url()) && new URL(r.url()).origin !== url.origin) errors.push(r.url())
    })
    p.setDefaultTimeout(6500)
    const q = (s) => p.locator(s)
    const b = (name, root = p) => root.getByRole('button', { name, exact: true }).first()
    const hit = (name, root) => b(name, root).click()
    const board = q('.oc-boards')
    const btn = (name) => hit(name, board)
    const byLabel = (name) => board.getByLabel(name, { exact: true })
    const open = async () => {
      await hit('全部工具')
      await q('dialog button').filter({ hasText: '漫画分镜' }).first().click()
      await q('.sb-toolbar').waitFor()
    }
    const editor = q('.primary-writer .ProseMirror')
    const read = () => editor.evaluate((el) => [...el.children].map((c) => c.textContent).join('\n'))
    const saved = () => q('.top .saving:not(.busy):not(.failed)').waitFor({ state: 'attached' })
    const close = async () => {
      await p.keyboard.press('Escape')
      await q('dialog[open]').waitFor({ state: 'hidden' })
      await saved()
    }
    async function selectParagraphs(first, last) {
      await editor.evaluate(
        (el, [a, z]) => {
          el.focus()
          const start = el.children[a].firstChild
          const end = el.children[z].firstChild
          getSelection().setBaseAndExtent(start, 0, end, end.textContent.length)
        },
        [first, last],
      )
      await q('.selection-tools:not([hidden])').waitFor()
    }
    await p.goto(url.href)
    await editor.waitFor()
    await p.waitForFunction(() => !!navigator.serviceWorker.controller)
    const original = await read()
    await selectParagraphs(0, 2)
    await hit('分镜')
    assert.equal(await byLabel('取材范围').inputValue(), 'selection')
    assert.equal(await q('.sb-excerpt').count(), 3)
    await byLabel('本话标题').fill('海风来信')
    await btn('创建分镜')
    await q('.sb-frame').first().waitFor()
    assert.equal(await q('.sb-frame').count(), 3)
    await byLabel('画面与动作').fill('雾港，船靠岸。')
    await byLabel('对白与旁白').fill('船来了。')
    await board.getByRole('combobox', { name: '说话人' }).selectOption('a')
    await btn('人物')
    await board.getByLabel('站位与走位').fill('左侧入画')
    await board.getByLabel('服装与道具').fill('深色风衣')
    await btn('改编')
    await board.getByLabel('改编备注').fill('把旁白交给林雾。')
    await btn('镜头')
    await byLabel('本格参考图').setInputFiles({
      name: 'ref.png',
      mimeType: 'image/png',
      buffer: await readFile('public/icon-180.png'),
    })
    await q('.sb-image-options img').waitFor()
    await btn('复制画格')
    assert.equal(await q('.sb-thumb').count(), 4)
    await btn('撤销分镜操作')
    assert.equal(await q('.sb-thumb').count(), 3)
    await btn('加页')
    await btn('加格')
    assert.equal(await q('.sb-thumb').count(), 5)
    await btn('删除画格')
    await btn('确认删除')
    await btn('画格上移')
    assert.equal(await q('.sb-thumb').count(), 4)
    await btn('第 1 页第 1 格')
    await btn('条漫')
    await btn('预览')
    assert.equal(await q('.sb-reading.strip .sb-frame').count(), 4)
    await btn('页漫')
    await btn('编辑')
    if (engine === chromium) {
      const [dl] = await Promise.all([p.waitForEvent('download'), btn('导出本话脚本')])
      const script = await readFile(await dl.path(), 'utf8')
      assert.match(script, /左侧入画/)
      assert.match(script, /把旁白交给林雾。/)
      assert.ok(!script.includes('data:image'))
    }
    await close()
    assert.equal(await read(), original)
    console.log(engine.name(), 'Panel splitting, speakers, adaptation, art, moves and undo passed')
    if (isolated) {
      const server = isolated.httpServer
      const stopped = new Promise((resolve) => server.close(resolve))
      server.closeAllConnections()
      await stopped
      assert.equal(server.listening, false)
    } else await ctx.setOffline(true)
    await p.reload()
    await editor.waitFor()
    await open()
    assert.equal(await byLabel('画面与动作').inputValue(), '雾港，船靠岸。')
    await q('.sb-image-options img').waitFor()
    assert.equal(await byLabel('本话标题').inputValue(), '海风来信')
    await btn('改编')
    await btn('定位原文')
    await board.waitFor({ state: 'hidden' })
    await p.waitForFunction(() => getSelection().toString().includes('渡轮靠岸'))
    await p.keyboard.insertText('我们终于靠岸了。')
    await q('.context-scroll .clue').filter({ hasText: '出处待核对' }).first().click()
    await q('.sb-origin')
      .getByText(/出处待核对/)
      .waitFor()
    await btn('重选原文')
    await q('.sb-hit').first().click()
    assert.ok((await q('.sb-origin blockquote').innerText()).includes('终于靠岸'))
    await btn('镜头')
    assert.equal(await byLabel('画面与动作').inputValue(), '雾港，船靠岸。')
    await close()
    await hit('撤销')
    assert.equal(await read(), original)
    await saved()
    if (!isolated) await ctx.setOffline(false)
    console.log(engine.name(), 'Offline reopening, source checks, reattachment and independent undo passed')
    await hit('分支')
    await q('dialog input').first().fill('渡轮迟到')
    await q('[aria-label="分叉位置"]').selectOption('row')
    await q('.oc-cut input').fill('2')
    await hit('创建并进入分支')
    await p.waitForFunction(() => document.querySelectorAll('.chapter-row').length === 4)
    assert.equal(await read(), original.split('\n').slice(0, 2).join('\n'))
    await open()
    assert.equal(await q('.sb-thumb').count(), 1)
    await byLabel('画面与动作').fill('支线')
    await close()
    await hit('分支')
    await hit('对照来源项目的同一章')
    await q('.cut-diff').first().waitFor()
    assert.ok((await q('.cut-comparison').innerText()).includes('大衣口袋'))
    await q('dialog .action-row').filter({ hasText: '正史' }).click()
    await p.waitForFunction(() => document.querySelectorAll('.chapter-row').length === 8)
    assert.equal(await read(), original)
    await open()
    assert.equal(await q('.sb-thumb').count(), 4)
    assert.equal(await byLabel('画面与动作').inputValue(), '雾港，船靠岸。')
    await byLabel('分镜来源章').selectOption('ch2')
    await byLabel('取材范围').selectOption('blank')
    await btn('创建分镜')
    await byLabel('画面与动作').fill('第二章独立稿')
    await byLabel('分镜来源章').selectOption('ch4')
    assert.equal(await byLabel('画面与动作').inputValue(), '雾港，船靠岸。')
    await btn('新建一话')
    await btn('创建分镜')
    assert.equal(await byLabel('选择分镜话').locator('option').count(), 2)
    await btn('删除本话')
    await btn('确认删除')
    assert.equal(await byLabel('选择分镜话').locator('option').count(), 1)
    await close()
    console.log(engine.name(), 'Scene forks, storyboard cuts, branch comparison and episode navigation passed')
    if (engine === chromium) {
      await hit('导入与备份')
      const [dl] = await Promise.all([
        p.waitForEvent('download'),
        q('dialog .action-row').filter({ hasText: '下载项目备份' }).click(),
      ])
      const backup = await readFile(await dl.path())
      const data = JSON.parse(backup).project
      assert.equal(data.panelImages.length, 1)
      assert.equal(data.episodes.length, 2)
      assert.equal(
        data.panelImages[0].data,
        'data:image/png;base64,' + (await readFile('public/icon-180.png')).toString('base64'),
      )
      await q('dialog input[type=file]').setInputFiles({
        name: 'restore.ocera',
        mimeType: 'application/json',
        buffer: backup,
      })
      await q('dialog[open]').waitFor({ state: 'hidden' })
      await open()
      await byLabel('分镜来源章').selectOption('ch4')
      assert.equal(await byLabel('画面与动作').inputValue(), '雾港，船靠岸。')
      await q('.sb-image-options img').waitFor()
      await close()
      console.log('Backup import and byte-exact reference images passed')
    }
    assert.deepEqual(errors, [])
    await ctx.close()
    const mobile = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 2,
    })
    const m = await mobile.newPage()
    m.setDefaultTimeout(6500)
    m.on('pageerror', (e) => errors.push(e.message))
    await m.goto(home.href)
    await b('全部工具', m).tap()
    await m.locator('dialog button').filter({ hasText: '漫画分镜' }).first().tap()
    await b('创建分镜', m).tap()
    await m.locator('.sb-inspector textarea').first().fill('灯塔。')
    await b('预览', m).tap()
    for (const [width, height] of [
      [320, 620],
      [844, 390],
      [390, 844],
    ]) {
      await m.setViewportSize({ width, height })
      await m.waitForTimeout(240)
      assert.ok(await m.locator('.sb-reading').isVisible())
      assert.deepEqual(
        await m.evaluate(() =>
          Array.from(document.querySelectorAll('.oc-boards,.sb-toolbar,.sb-paper,.sb-workspace,.sb-stage'))
            .filter((el) => el.scrollWidth > el.clientWidth + 2)
            .map((el) => el.className),
        ),
        [],
      )
    }
    await b('编辑', m).tap()
    assert.equal(await m.locator('.sb-inspector textarea').first().inputValue(), '灯塔。')
    assert.deepEqual(errors, [])
    console.log(engine.name(), 'Touch, 320 px and orientation checks passed')
  } finally {
    await browser.close()
    if (isolated?.httpServer.listening) await isolated.close()
  }
}
;(async () => {
  for (const engine of engines.length ? engines : ['chromium'])
    await run(engine === 'webkit' ? webkit : chromium)
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
