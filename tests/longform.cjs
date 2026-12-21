// Run against a production build served locally, e.g. node tests/longform.cjs.
// PLAYWRIGHT_PATH and CHROME_PATH can point at existing local installations.
// All fixtures and the downloaded backup stay in memory or Playwright's temporary profile.
const assert = require('node:assert/strict')
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright')

const target = new URL(process.env.OCERA_URL || process.argv[2] || 'http://127.0.0.1:4178/')
assert.ok(
  ['http:', 'https:'].includes(target.protocol) &&
    ['localhost', '127.0.0.1', '[::1]'].includes(target.hostname),
  '长篇测试只访问本机服务',
)

const marker = '旧潮标'
const inserted = '潮声港へ바다'
const total = 84
const chapters = Array.from({ length: total }, (_, n) => {
  const title = '第' + (n + 1) + '章　北岸航记 ' + (n + 1)
  const lines = Array.from({ length: 30 }, (_, i) => {
    const prefix = '　　航程' + (n + 1) + '，第' + (i + 1) + '次观测。'
    const passage =
      '风从群岛背后吹过来，木船沿浅滩东行。远处白帆一张张升起，海鸟停在岸边的石阶上。记事员打开蓝布封面的航海日志，抄下今天的水位。'
    return prefix + (i === 18 ? marker : '新潮标') + '旁，' + passage
  })
  lines.splice(10, 0, '')
  lines.push('回航记录 ' + (n + 1) + ' · 望远镜 🔭 / 島 / 섬')
  // The line break before the next title belongs to the preceding chapter.
  return { title, text: lines.join('\n') + (n + 1 < total ? '\n' : '') }
})
const manuscript = Buffer.from(
  '\uFEFF' +
    chapters
      .map((c) => c.title + '\n' + c.text)
      .join('')
      .replaceAll('\n', '\r\n'),
  'utf8',
)
const count = chapters.reduce((size, c) => size + Array.from(c.text.replace(/\s/g, '')).length, 0)
const button = (page, name) => page.getByRole('button', { name, exact: true })

async function files(page) {
  const direct = page.locator('[aria-label="导入与备份"]')
  if (await direct.isVisible()) await direct.click()
  else {
    await button(page, '我的书架').first().click()
    await button(page, '导入与备份').click()
  }
  const dialog = page.getByRole('dialog', { name: '导入与备份' })
  await dialog.waitFor()
  return dialog
}

async function upload(page, file) {
  const dialog = await files(page)
  await dialog.locator('input[type=file]').setInputFiles(file)
  await dialog.waitFor({ state: 'hidden' })
  await chapter(page, 0)
}

async function download(page) {
  const dialog = await files(page)
  const [backup] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: /下载项目备份/ }).click(),
  ])
  const name = backup.suggestedFilename()
  assert.match(name, /\.ocera$/i)
  const data = []
  for await (const chunk of await backup.createReadStream()) data.push(chunk)
  assert.equal(await backup.failure(), null)
  return { name, mimeType: 'application/json', buffer: Buffer.concat(data) }
}

// This reads the rendered paragraphs and title rather than querying the app's database.
async function chapter(page, n) {
  const expected = chapters[n]
  await page.waitForFunction(
    (title) => document.querySelector('.ProseMirror')?.getAttribute('aria-label') === title,
    expected.title,
  )
  const actual = await page.locator('.ProseMirror').evaluate((editor) => ({
    title: document.querySelector('input[aria-label="章节标题"]').value,
    text: Array.from(editor.children, (p) => p.textContent).join('\n'),
  }))
  assert.equal(actual.title, expected.title, '第 ' + (n + 1) + ' 章标题不一致')
  assert.equal(actual.text, expected.text, '第 ' + (n + 1) + ' 章正文不一致')
}

async function openPage(context, offline = false) {
  const page = await context.newPage()
  const response = await page.goto(target.href)
  assert.equal(response.status(), 200)
  if (offline) {
    assert.ok(response.fromServiceWorker(), '离线打开未命中 Service Worker')
    assert.equal(await page.evaluate(() => navigator.onLine), false)
  }
  await page.locator('.ProseMirror').waitFor()
  await page.evaluate(() => document.fonts.ready)
  return page
}

async function selectText(page, needle, reverse = false) {
  await page.locator('.ProseMirror').evaluate(
    (editor, { needle, reverse }) => {
      const p = Array.from(editor.children).find((p) => p.textContent.includes(needle))
      if (!p) throw new Error('没有找到要选中的稿件内容')
      p.scrollIntoView({ block: 'center', behavior: 'instant' })
      editor.focus({ preventScroll: true })
      const start = p.textContent.indexOf(needle)
      function point(offset) {
        const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT)
        while (walker.nextNode()) {
          if (offset <= walker.currentNode.length) return [walker.currentNode, offset]
          offset -= walker.currentNode.length
        }
        throw new Error('选区超出段落')
      }
      const a = point(start),
        b = point(start + needle.length)
      const sel = document.getSelection()
      if (reverse) sel.setBaseAndExtent(...b, ...a)
      else sel.setBaseAndExtent(...a, ...b)
    },
    { needle, reverse },
  )
  await page.waitForFunction(
    (text) =>
      document.getSelection()?.toString() === text &&
      document.querySelector('.counter')?.textContent.includes('选中 ' + text.length + ' 字'),
    needle,
  )
  const top = await page.locator('.paper-scroll').evaluate((el) => el.scrollTop)
  assert.ok(top > 100, '目标段需要位于屏幕下方，才能验证滚动位置')
  return top
}

async function checkPosition(page, top) {
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  )
  const restored = await page.locator('.paper-scroll').evaluate((el) => el.scrollTop)
  assert.ok(Math.abs(restored - top) <= 2, '滚动位置应为 ' + top + '，实际为 ' + restored)
  // Enter from the title invokes EditorView.focus(), which exposes the restored PM selection.
  await page.getByLabel('章节标题').evaluate((el) => el.focus({ preventScroll: true }))
  await page.keyboard.press('Enter')
  // Regression: a native Enter must not replace the selected text with a newline.
  await chapter(page, 0)
  const selected = await page.evaluate(() => {
    const sel = document.getSelection()
    const range = document.createRange()
    range.setStart(sel.anchorNode, sel.anchorOffset)
    range.setEnd(sel.focusNode, sel.focusOffset)
    return { text: sel.toString(), backwards: range.collapsed && !sel.isCollapsed }
  })
  assert.equal(selected.text, inserted, '恢复后的选区内容不一致')
  assert.ok(selected.backwards, '反向选区的方向未保留')
}

async function editWithIme(page, cdp) {
  const first = chapters[0]
  first.title += ' · 改稿'
  await page.getByLabel('章节标题').fill(first.title)
  await chapter(page, 0)
  await selectText(page, marker)
  await page.locator('.ProseMirror').evaluate((editor) => {
    window.compositions = []
    for (const type of ['compositionstart', 'compositionend']) {
      // Chrome marks the end emitted by CDP's insertText as untrusted.
      editor.addEventListener(type, (e) => {
        if (e.isTrusted || e.type === 'compositionend') window.compositions.push(e.type)
      })
    }
  })
  const before = first.text
  let written = ''
  for (const [raw, text] of [
    ['chao', '潮声'],
    ['みなと', '港へ'],
    ['바', '바다'],
  ]) {
    for (const value of [raw, text]) {
      await cdp.send('Input.imeSetComposition', {
        text: value,
        selectionStart: value.length,
        selectionEnd: value.length,
      })
    }
    await cdp.send('Input.insertText', { text })
    written += text
    first.text = before.replace(marker, written)
    await chapter(page, 0)
  }
  assert.equal(written, inserted)
  assert.deepEqual(
    await page.evaluate(() => window.compositions),
    Array(3).fill(['compositionstart', 'compositionend']).flat(),
  )
  await page.keyboard.press('Control+s')
  await page.locator('.toast').filter({ hasText: '已保存到本机' }).waitFor()
}

async function backgroundAndClose(page, cdp) {
  // Playwright forces focus in headless Chrome. Give real focus to another tab.
  // Some builds keep both targets visible until the first tab navigates away.
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: false })
  await page.evaluate(() => {
    document.addEventListener('visibilitychange', (event) => {
      if (event.isTrusted && document.hidden) localStorage.setItem('test:longform:hidden', '1')
    })
  })
  const other = await page.context().newPage()
  await other.bringToFront()
  await page.waitForFunction(() => !document.hasFocus(), null, { polling: 40 })
  if (!(await page.evaluate(() => document.hidden))) await page.goto('about:blank')
  await page.close()
  await other.close()
}

async function run() {
  const launch = process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }
  const browser = await chromium.launch({ headless: true, ...launch })
  const errors = []
  async function context(options) {
    const ctx = await browser.newContext({ ...options, locale: 'zh-CN', acceptDownloads: true })
    ctx.setDefaultTimeout(15000)
    ctx.on('page', (page) => page.on('pageerror', (err) => errors.push(err.message)))
    return ctx
  }
  try {
    const mobile = await context({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 2,
    })
    const initial = await openPage(mobile)
    await upload(initial, { name: '北岸航记.txt', mimeType: 'text/plain', buffer: manuscript })
    await initial.waitForFunction(() => !!navigator.serviceWorker.controller)
    await initial.close()
    await mobile.setOffline(true)
    const page = await openPage(mobile, true)
    await chapter(page, 0)
    for (const index of [1, 0]) {
      await button(page, '章节目录').click()
      const entries = page.locator('.chapter-row .entry')
      await entries.first().waitFor()
      assert.equal(await entries.count(), chapters.length)
      await entries.nth(index).click()
      await chapter(page, index)
    }
    console.log(
      '通过　手机尺寸导入 UTF-8 文本，' + chapters.length + ' 章，正文 ' + count + ' 字，离线重开及章节切换',
    )

    const cdp = await mobile.newCDPSession(page)
    await editWithIme(page, cdp)
    const top = await selectText(page, inserted, true)
    await backgroundAndClose(page, cdp)
    const restored = await openPage(mobile, true)
    assert.equal(
      await restored.evaluate(() => localStorage.getItem('test:longform:hidden')),
      '1',
      '未观察到页面隐藏事件',
    )
    await chapter(restored, 0)
    await checkPosition(restored, top)
    console.log('通过　离线改标题及中日韩输入法组合输入，切后台并关闭标签后恢复正文、反向选区和滚动位置')

    const backup = await download(restored)
    const snapshot = JSON.parse(backup.buffer.toString('utf8')).project
    assert.equal(snapshot.chapters.length, chapters.length)
    for (const [i, { title, text }] of snapshot.chapters.entries()) {
      assert.deepEqual({ title, text }, chapters[i], '备份中的第 ' + (i + 1) + ' 章与原稿不符')
    }
    await mobile.close()

    const desktop = await context({ viewport: { width: 1440, height: 960 } })
    const fresh = await openPage(desktop)
    await upload(fresh, backup)
    const entries = fresh.locator('.chapter-row .entry')
    assert.equal(await entries.count(), chapters.length)
    const deskTop = await selectText(fresh, inserted, true)
    for (let i = 1; i < chapters.length; i++) {
      await fresh.keyboard.press('Alt+ArrowRight')
      await chapter(fresh, i)
    }
    await entries.first().click()
    await chapter(fresh, 0)
    await checkPosition(fresh, deskTop)
    await desktop.close()
    assert.deepEqual(errors, [], '浏览器出现未处理错误')
    console.log('通过　下载并在独立桌面环境恢复 .ocera，逐章核对标题与正文，返回首章后选区及滚动位置一致')
  } finally {
    await browser.close()
  }
}

run().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
