// Run against a production build on localhost: node tests/transfer-browser.cjs
// PLAYWRIGHT_PATH / CHROME_PATH can point at existing installations.
// Two independent headless Chrome processes, no persistent profile, no personal files.
const assert = require('node:assert/strict')
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright')
const target = new URL(process.env.OCERA_URL || process.argv[2] || 'http://127.0.0.1:4178/')
assert.ok(
  ['http:', 'https:'].includes(target.protocol) &&
    ['localhost', '127.0.0.1', '[::1]'].includes(target.hostname),
  'Direct transfer tests require a loopback server',
)

const title = '直连模拟稿-' + Date.now()
const world = title + '的世界'
const person = '测试领航员'
const chapters = Array.from({ length: 12 }, (_, i) => ({
  title: '第' + (i + 1) + '章 观潮',
  text:
    Array.from(
      { length: 25 },
      (_, j) =>
        '　　日志 ' +
        (i + 1) +
        '-' +
        (j + 1) +
        '。清晨从潮汐塔出发，沿着河道去看北岸的风。海面升起一阵细雨。🔭 海 / みなと / 바다',
    ).join('\n') + (i < 11 ? '\n' : ''),
}))
const manuscript = Buffer.from(chapters.map((c) => c.title + '\n' + c.text).join(''), 'utf8')
const button = (root, name) => root.getByRole('button', { name, exact: true })
const dialog = (page, name) => page.getByRole('dialog', { name })
const errors = []
const processes = []

async function device() {
  const launch = process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }
  const browser = await chromium.launch({ headless: true, ...launch })
  processes.push(browser)
  const context = await browser.newContext({
    viewport: { width: 1440, height: 960 },
    locale: 'zh-CN',
    acceptDownloads: false,
  })
  context.setDefaultTimeout(18000)
  const page = await context.newPage()
  page.on('pageerror', (err) => errors.push(err.message))
  page.on('download', () => errors.push('私密项目触发了文件下载'))
  context.on('request', (request) => {
    const url = new URL(request.url())
    if (url.protocol === 'http:' || url.protocol === 'https:') {
      if (url.origin !== target.origin || request.method() !== 'GET')
        errors.push('出现意外的外部请求或数据上传')
    }
  })
  await page.goto(target.href)
  await page.locator('.ProseMirror').waitFor()
  await page.waitForFunction(() => !!navigator.serviceWorker.controller)
  return page
}

// Make two distinct raster fixtures in memory. Compare the embedded bytes, not screenshots.
async function picture(page, name, size) {
  const url = await page.evaluate((size) => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    const ctx = canvas.getContext('2d')
    const pixels = ctx.createImageData(size, size)
    for (let i = 0; i < pixels.data.length; i += 4) {
      const x = (i / 4) % size,
        y = Math.floor(i / 4 / size)
      pixels.data.set([x, y, (x * y + size) % 256, 255], i)
    }
    ctx.putImageData(pixels, 0, 0)
    return canvas.toDataURL('image/png')
  }, size)
  return { name: name + '.png', mimeType: 'image/png', buffer: Buffer.from(url.split(',')[1], 'base64') }
}

async function original(locator, file) {
  await locator.waitFor()
  const data = await locator.evaluate(async (image) => {
    await image.decode()
    return image.getAttribute('src')
  })
  assert.ok(data.startsWith('data:image/png;base64,'), 'Missing embedded original image')
  assert.ok(
    file.buffer.equals(Buffer.from(data.split(',')[1], 'base64')),
    file.name + ' has different contents',
  )
}

async function files(page, privateExpected) {
  await button(page, '导入与备份').click()
  const body = dialog(page, '导入与备份')
  await body.waitFor()
  if (privateExpected) {
    await body.getByText(/本地私密项目仅允许设备直连迁移/).waitFor()
    assert.equal(await body.getByRole('button', { name: /下载项目备份|导出 TXT|导出 Markdown/ }).count(), 0)
  }
  return body
}

async function manage(page) {
  await page.locator('[aria-label="我的书架"]').click()
  const active = page.locator('.library-page').locator('.shelf-item.current')
  assert.equal(await active.locator('.world-name').innerText(), world)
  await button(active, '管理世界与作品').click()
  const form = dialog(page, '管理世界与作品')
  assert.ok(await form.getByRole('checkbox', { name: '本地私密' }).isChecked())
  return form
}

async function prepare(page, cover, avatar) {
  const body = await files(page, false)
  await body.getByRole('checkbox', { name: /将导入的 TXT/ }).check()
  await body
    .locator('input[type=file]')
    .setInputFiles({ name: title + '.txt', mimeType: 'text/plain', buffer: manuscript })
  await body.waitFor({ state: 'hidden' })
  await page.locator('.saving').filter({ hasText: '本地私密' }).waitFor()
  const form = await manage(page)
  await form.locator('input[type=file]').setInputFiles(cover)
  await original(form.locator('.cover-preview'), cover)
  await button(form, '保存更改').click()
  await button(page, '返回写作').click()
  await button(page, '关联人物').click()
  await button(dialog(page, '出场人物'), '新建人物').click()
  const record = dialog(page, '新建人物')
  await record.getByLabel('姓名').fill(person)
  await record.locator('input[type=file]').setInputFiles(avatar)
  await original(record.locator('.rf-photo img'), avatar)
  await button(record, '保存').click()
  await record.waitFor({ state: 'hidden' })
  await page.keyboard.press('Control+s')
  await page.locator('.toast').filter({ hasText: '已保存到本机' }).waitFor()
}

async function verify(page, cover, avatar) {
  await page.locator('.saving').filter({ hasText: '本地私密' }).waitFor()
  await original(page.locator('.book-art img'), cover)
  await original(page.locator('.person-row').filter({ hasText: person }).locator('img'), avatar)
  const entries = page.locator('.chapter-row .entry')
  assert.equal(await entries.count(), chapters.length)
  for (const [i, chapter] of chapters.entries()) {
    if (i) await page.keyboard.press('Alt+ArrowRight')
    await page.waitForFunction(
      (title) => document.querySelector('.ProseMirror')?.getAttribute('aria-label') === title,
      chapter.title,
    )
    const text = await page
      .locator('.ProseMirror')
      .evaluate((editor) => Array.from(editor.children, (p) => p.textContent).join('\n'))
    assert.equal(text, chapter.text, 'Text mismatch in chapter ' + (i + 1))
  }
  await entries.first().click()
  const body = await files(page, true)
  await button(body, '关闭').click()
  const id = await page.evaluate(() => localStorage.getItem('ocera:project'))
  assert.ok(id)
  return id
}

async function pair(sender, receiver) {
  for (const page of [sender, receiver]) {
    const body = await files(page, page === sender)
    await body.getByRole('button', { name: /设备直连迁移/ }).click()
  }
  const outgoing = dialog(sender, '设备直连迁移')
  const incoming = dialog(receiver, '设备直连迁移')
  await outgoing.getByRole('button', { name: /发送当前项目/ }).click()
  await incoming.getByRole('button', { name: /接收项目/ }).click()
  await incoming.locator('#ot-input').fill('invalid')
  await button(incoming, '生成应答码').click()
  await incoming.getByRole('alert').waitFor()
  // Pass ephemeral codes in memory. Never print the pairing codes or network addresses.
  const offer = await outgoing.getByLabel('邀请代码', { exact: true }).inputValue()
  await incoming.locator('#ot-input').fill(offer)
  await button(incoming, '生成应答码').click()
  const answer = await incoming.getByLabel('应答码', { exact: true }).inputValue()
  await outgoing.locator('#ot-input').fill(answer)
  await button(outgoing, '建立直连').click()
  const a = await outgoing.locator('.ot-number').innerText()
  const b = await incoming.locator('.ot-number').innerText()
  assert.ok(/^\d{6}$/.test(a) && a === b, 'The devices displayed different pairing codes')
  assert.equal(await button(incoming, '打开接收的项目').count(), 0)
  await button(outgoing, '数字一致，发送').click()
  await Promise.all([
    outgoing.getByText('接收设备已保存').waitFor(),
    incoming.getByText('已存为本地私密副本').waitFor(),
  ])
  await button(incoming, '打开接收的项目').click()
  await button(outgoing, '关闭').click()
}

async function reloadOffline(page) {
  await page.context().setOffline(true)
  const response = await page.reload()
  assert.ok(response.fromServiceWorker(), 'Reload bypassed the offline cache')
  await page.locator('.ProseMirror').waitFor()
}

// Only ever confirm removal of this run's synthetic project in the temporary sender.
async function removeOriginal(sender) {
  const form = await manage(sender)
  assert.equal(await form.getByLabel('世界名').inputValue(), world)
  await button(form, '删除项目').click()
  const confirm = dialog(sender, '删除本机项目')
  const remove = button(confirm, '永久删除本机项目')
  await confirm.locator('input').fill(world + '-错误')
  assert.ok(await remove.isDisabled(), 'A name mismatch must block deletion')
  await confirm.locator('input').fill(world)
  await remove.click()
  await confirm.waitFor({ state: 'hidden' })
  await reloadOffline(sender)
  await sender.locator('[aria-label="我的书架"]').click()
  const shelf = sender.locator('.library-page')
  await shelf.waitFor()
  assert.equal(await shelf.getByText(world, { exact: true }).count(), 0)
  assert.ok((await shelf.locator('.shelf-item').count()) > 0, 'Another project was deleted')
}

async function run() {
  try {
    const sender = await device()
    const receiver = await device()
    const cover = await picture(sender, '封面', 320)
    const avatar = await picture(sender, '头像', 128)
    await prepare(sender, cover, avatar)
    const sourceId = await verify(sender, cover, avatar)
    console.log('Private projects kept covers and avatars and blocked backup and text exports')
    await pair(sender, receiver)
    const copyId = await verify(receiver, cover, avatar)
    assert.notEqual(copyId, sourceId)
    console.log('Direct chunked transfer created a private project in an isolated browser')
    for (const [page, id] of [
      [receiver, copyId],
      [sender, sourceId],
    ]) {
      await reloadOffline(page)
      assert.equal(await verify(page, cover, avatar), id)
    }
    console.log('Both offline devices retained the text, cover and portraits byte for byte')
    await removeOriginal(sender)
    await reloadOffline(receiver)
    assert.equal(await verify(receiver, cover, avatar), copyId)
    assert.deepEqual(errors, [])
    console.log('The receiver retained its offline copy after confirmed deletion on the sender')
  } finally {
    await Promise.all(processes.map((browser) => browser.close()))
  }
}

run().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
