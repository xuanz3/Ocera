// Uses only the bundled example and synthetic chapters in a new temporary profile.
const assert = require('node:assert/strict')
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright')
const target = new URL(process.env.OCERA_URL || 'http://127.0.0.1:4178/')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(target.hostname))

async function run() {
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
  })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(5800)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const find = (s) => page.locator(s)
  const button = (name) => page.getByRole('button', { name, exact: true }).first()
  const click = async (name) => button(name).click()
  const key = (key) => page.keyboard.press(key)
  const primary = find('.primary-writer .ProseMirror')
  const secondary = find('.secondary-writer .ProseMirror')
  const note = page.getByLabel('便签内容')
  const noteBox = find('.studio-window.note')
  const box = async (el) => {
    await page.waitForTimeout(130)
    return el.boundingBox()
  }
  const focus = (el) => el.evaluate((e) => document.activeElement === e)
  const cursor = async (el) => {
    await el
      .locator('p')
      .first()
      .click({ position: { x: 2, y: 10 } })
    await key('Home')
    await page.waitForTimeout(55)
  }
  const atStart = async (el, text) => assert.ok((await el.textContent()).startsWith(text), text)
  const saved = () =>
    page.waitForFunction(() => document.querySelector('.saving')?.textContent.includes('已保存到本机'))
  try {
    await page.addInitScript(() => {
      if (!localStorage.getItem('ocera:float:note'))
        localStorage.setItem('ocera:float:note', JSON.stringify({ x: 935, y: 125, w: 338, h: 312 }))
    })
    await page.goto(target.href)
    await primary.waitFor()
    await cursor(primary)
    await page.keyboard.insertText('主章测试')
    await click('双栏编辑')
    await secondary.waitFor()
    await cursor(secondary)
    await page.keyboard.insertText('副章标记')
    await key('Control+f')
    await page.getByLabel('查找副章正文').fill('副章标记')
    await key('Enter')
    await key('Escape')
    await page.waitForFunction(() => getSelection().toString() === '副章标记')
    await key('ArrowRight')
    await page.waitForFunction(() => getSelection().isCollapsed)
    await page.waitForTimeout(60)
    await key('Control+Shift+k')
    await page.getByLabel('搜索专名').fill('沈屿')
    await key('Enter')
    await page.waitForTimeout(120)
    await atStart(secondary, '副章标记沈屿')
    await key('Control+j')
    await page.getByLabel('搜索快捷词').fill('林雾')
    await key('Enter')
    await page.waitForTimeout(150)
    await atStart(secondary, '副章标记沈屿林雾')
    await atStart(primary, '主章测试')
    await key('Alt+Shift+ArrowRight')
    await page.waitForTimeout(350)
    await atStart(primary, '副章标记沈屿林雾')
    assert.ok(await focus(primary), 'Return to the primary pane after swapping')
    await page.keyboard.insertText('接续')
    await atStart(primary, '副章标记沈屿林雾接续')
    await key('F6')
    assert.ok(await focus(secondary))
    await page.keyboard.insertText('继续')
    await atStart(secondary, '主章测试继续')
    console.log('Second-pane search, terms, swapping and caret restoration passed')
    const divider = find('.pair-width')
    await divider.focus()
    await key('Shift+ArrowLeft')
    assert.equal(await divider.getAttribute('aria-valuenow'), '50')
    await key('Control+Shift+m')
    await note.fill('随手记录')
    await page.waitForTimeout(360)
    const initial = await box(noteBox)
    assert.equal(initial.x, 935)
    await page.mouse.move(initial.x + 72, initial.y + 20)
    await page.mouse.down()
    await page.mouse.move(130, 215, { steps: 7 })
    await key('Escape')
    await page.mouse.up()
    assert.deepEqual(await box(noteBox), initial, 'Cancel the drag')
    await noteBox.locator('header').evaluate((el) => {
      el.addEventListener('gotpointercapture', (e) => (el.dataset.dragPointer = String(e.pointerId)), {
        once: true,
      })
    })
    await page.mouse.move(initial.x + 70, initial.y + 18)
    await page.mouse.down()
    await page.mouse.move(initial.x - 125, initial.y + 45, { steps: 4 })
    await noteBox.locator('header').evaluate((el) => {
      const id = Number(el.dataset.dragPointer)
      if (!el.hasPointerCapture(id)) throw Error('The window did not capture the drag pointer')
      el.releasePointerCapture(id)
    })
    await page.mouse.move(initial.x - 155, initial.y + 48)
    await page.mouse.up()
    assert.deepEqual(await box(noteBox), initial, 'Losing pointer capture should cancel the drag')
    await page.mouse.move(initial.x + 70, initial.y + 18)
    await page.mouse.down()
    await page.mouse.move(initial.x - 62, initial.y + 60, { steps: 6 })
    await page.mouse.up()
    const moved = await box(noteBox)
    assert.equal(moved.x, initial.x - 132)
    await button('移动便签').focus()
    await key('Alt+ArrowRight')
    await key('Shift+ArrowUp')
    const pinned = await box(noteBox)
    assert.equal(pinned.x + pinned.width, 1434)
    assert.equal(pinned.height, initial.height - 12)
    await page.setViewportSize({ width: 337, height: 284 })
    const compact = await box(noteBox)
    assert.ok(compact.width <= 325 && compact.height <= 272)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.waitForTimeout(370)
    assert.deepEqual(await box(noteBox), pinned, 'Restore window size after the viewport returns')
    await saved()
    await page.reload()
    await note.waitFor()
    await page.waitForTimeout(420)
    assert.equal(await note.inputValue(), '随手记录')
    assert.deepEqual(await box(noteBox), pinned)
    assert.equal(await divider.getAttribute('aria-valuenow'), '50')
    await note.focus()
    await note.evaluate((el) => el.setSelectionRange(1, 3))
    await click('我的书架')
    await click('添加同世界作品')
    await page.getByLabel('作品名', { exact: true }).fill('布局隔离样本')
    await find('dialog form button.primary').click()
    await page.waitForFunction(() => document.title.includes('布局隔离样本'))
    assert.equal(await note.count(), 0)
    await key('Control+Shift+m')
    await note.waitFor()
    await page.waitForTimeout(400)
    assert.equal(await note.inputValue(), '')
    assert.deepEqual(await box(noteBox), initial, 'New books should load a separate copy of the legacy layout')
    await note.fill('第二部作品')
    await button('移动便签').focus()
    await key('Alt+ArrowLeft')
    assert.equal((await box(noteBox)).x, 6)
    await click('我的书架')
    await find('.shelf-book').filter({ hasText: '雾港来信' }).click()
    await note.waitFor()
    await page.waitForTimeout(400)
    assert.deepEqual(await box(noteBox), pinned, 'Preserve the layout when returning to a book')
    assert.equal(await note.inputValue(), '随手记录')
    assert.deepEqual(
      await note.evaluate((el) => [el.selectionStart, el.selectionEnd]),
      [1, 3],
      'Restore the note selection',
    )
    await click('关闭便签')
    await click('转为悬浮')
    await find('.studio-window.chapter.floating').waitFor()
    await click('停靠为双栏')
    await click('关闭副章')
    console.log('Layout migration, drag cancellation, resizing and reload passed')
    await click('导入与备份')
    const fixture = Array.from(
      { length: 40 },
      (_, i) => '第' + (i + 1) + '章 远航' + (i + 1) + '\n旅程' + (i + 1),
    ).join('\n')
    await find('dialog input[type="file"]').setInputFiles({
      name: '标签页.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from(fixture),
    })
    await page.waitForFunction(() =>
      document.querySelector('.primary-writer .ProseMirror')?.textContent.includes('旅程1'),
    )
    for (let i = 1; i < 35; i++) {
      await key('Alt+ArrowRight')
      await page.waitForFunction(
        (i) => document.querySelector('.primary-writer .ProseMirror')?.textContent === '旅程' + i,
        i + 1,
      )
    }
    assert.ok((await find('.chapter-tabs .truncate').count()) <= 19)
    await click('管理章节标签')
    await page.getByLabel('查找已打开章节').fill('远航5')
    await key('Enter')
    await page.waitForFunction(
      () => document.querySelector('.primary-writer .ProseMirror')?.textContent === '旅程5',
    )
    await click('管理章节标签')
    await click('关闭其他标签')
    assert.equal(await find('.chapter-tabs').count(), 0)
    assert.equal(await find('.chapter-row .entry').count(), 40)
    assert.deepEqual(errors, [])
    console.log('Search and bulk close preserved all 40 chapters across 35 tabs')
  } catch (e) {
    console.log('Page errors', errors)
    throw e
  } finally {
    await browser.close()
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
