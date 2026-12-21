// Temporary browser contexts only. All manuscript text comes from bundled fixtures.
const assert = require('node:assert/strict')
const engines = require('playwright')
const url = new URL(process.env.OCERA_URL || 'http://127.0.0.1:4178/')
assert.ok(['localhost', '127.0.0.1'].includes(url.hostname))
async function run(name) {
  const browser = await engines[name].launch({
    headless: true,
    ...(name === 'chromium'
      ? process.env.CHROME_PATH
        ? { executablePath: process.env.CHROME_PATH }
        : { channel: 'chrome' }
      : {}),
  })
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const p = await ctx.newPage()
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    p.setDefaultTimeout(5500)
    const q = (s) => p.locator(s)
    const hit = (n, root = p) => root.getByRole('button', { name: n, exact: true }).first().click()
    const dialog = q('dialog[open]')
    const word = (n) => dialog.getByText(n, { exact: true }).first().click()
    const first = q('.primary-writer .ProseMirror')
    const second = q('.secondary-writer .ProseMirror')
    const text = (el = first) => el.evaluate((el) => Array.from(el.children, (c) => c.textContent).join('\n'))
    const wait = () => p.waitForTimeout(190)
    const key = (k) => p.keyboard.press(k)
    const menu = async (n) => {
      await hit('全部工具')
      await word(n)
    }
    const saved = () =>
      p.waitForFunction(() => document.querySelector('.saving')?.textContent.includes('已保存到本机'))
    const start = async (el = first) => {
      await el
        .locator('p')
        .first()
        .click({ position: { x: 1, y: 10 } })
      await key('Home')
      await p.waitForTimeout(55)
    }
    await ctx.addInitScript(() => {
      if (!localStorage.getItem('seen3')) {
        localStorage.setItem('seen3', '1')
        localStorage.setItem('ocera:style', '{"indent":true,"size":18}')
        localStorage.setItem('ocera:motion:1', '{"autoIndent":true,"level":65}')
      }
    })
    await p.goto(url.href)
    await first.waitFor()
    await start()
    const orig = await text()
    const opening = orig.split('\n')[0]
    const spot = await first
      .locator('p')
      .first()
      .evaluate((el) => {
        const r = new Range()
        r.setStart(el.firstChild, 2)
        r.setEnd(el.firstChild, 3)
        const b = r.getBoundingClientRect()
        return { x: b.x + b.width * 0.3, y: b.y + b.height / 2 }
      })
    for (const [n, expected] of [
      [2, opening[2]],
      [3, opening.split('，')[0]],
      [4, opening],
    ]) {
      await p.mouse.click(spot.x, spot.y, { clickCount: n })
      await p.waitForTimeout(40)
      assert.equal(await p.evaluate(() => getSelection().toString()), expected)
    }
    await start()
    await key('Tab')
    await p.keyboard.insertText('海上')
    await key('Enter')
    assert.equal(await text(), '　　海上\n' + orig)
    assert.equal(
      await first
        .locator('p')
        .nth(1)
        .evaluate((e) => getComputedStyle(e).textIndent),
      '0px',
    )
    await key('Tab')
    await key('Shift+Tab')
    assert.equal(await text(), '　　海上\n' + orig)
    await first.evaluate((e) => {
      const d = new DataTransfer()
      d.setData('text/html', '<b style="font-family: fantasy">异常样式</b><img src="invalid">')
      d.setData('text/plain', '迫不急待，梅  雨,')
      e.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, cancelable: true, bubbles: true }))
    })
    if (name === 'chromium') {
      assert.ok((await text()).includes('迫不急待，梅  雨,'))
      assert.equal(await first.locator('b,img,style').count(), 0)
    }
    await hit('动效与输入')
    await hit('专注', dialog)
    await dialog.getByLabel('界面淡化程度').fill('36')
    await hit('完成', dialog)
    assert.equal(await q('html').evaluate((el) => el.style.getPropertyValue('--quiet')), '0.64')
    console.log(name, 'PASS preference migration, Enter, Tab, paste and independent fading')
    if (name === 'chromium') {
      const old = await text()
      await hit('一键排版')
      await hit('应用排版', dialog)
      assert.ok((await text()).includes('梅雨，'))
      await hit('撤销')
      assert.equal(await text(), old)
      await menu('本章校对')
      await dialog.getByLabel('采纳建议 1').check()
      await hit('应用所选修改', dialog)
      assert.ok((await text()).includes('迫不及待'))
    }
    await start()
    await key(process.platform === 'darwin' ? 'Meta+k' : 'Control+k')
    await dialog.getByLabel('查找操作').fill('复制一段')
    await key('Enter')
    await wait()
    assert.ok((await text()).startsWith('　　海上\n　　海上\n'))
    await start()
    await key(process.platform === 'darwin' ? 'Meta+j' : 'Control+j')
    await hit('新建词条', dialog)
    await dialog.getByLabel('词条名称').fill('雾隐术')
    await dialog.getByLabel('类型').selectOption('技能')
    await dialog.getByLabel('设定说明').fill('以雾隐身')
    await hit('保存词条', dialog)
    await word('雾隐术')
    await wait()
    assert.ok((await text()).startsWith('雾隐术'))
    await menu('设定高亮')
    const mark = first.locator('.oc-name').filter({ hasText: '雾隐术' }).first()
    await mark.hover()
    await q('.term-preview').getByText('以雾隐身').waitFor()
    await p.mouse.move(15, 12)
    await menu('分级大纲')
    for (const n of ['作品总纲', '本卷大纲', '本章大纲'])
      await p.getByRole('textbox', { name: n, exact: true }).fill(n + '稿')
    await hit('阅读预览')
    const title = await dialog.locator('.reader-text h2').innerText()
    await hit('读下一章', dialog)
    assert.notEqual(await dialog.locator('.reader-text h2').innerText(), title)
    await hit('关闭', dialog)
    console.log(name, 'PASS formatting, terms, hover, outlines, reading navigation and paragraph commands')
    await hit('双栏编辑')
    await start(second)
    await p.keyboard.insertText('副稿写入')
    await start()
    await p.keyboard.insertText('主稿写入')
    assert.ok((await text(second)).startsWith('副稿写入'))
    await hit('悬浮便签')
    await p.getByLabel('便签内容').fill('单独记录的灵感')
    const note = q('.studio-window.note')
    await p.waitForTimeout(330)
    const before = await note.boundingBox()
    await p.mouse.move(before.x + 70, before.y + 18)
    await p.mouse.down()
    await p.mouse.move(before.x - 42, before.y + 80, { steps: 6 })
    await p.mouse.up()
    await wait()
    const moved = await note.boundingBox()
    assert.ok(moved.x < before.x - 55, JSON.stringify({ before, moved }))
    await saved()
    await p.reload()
    await second.waitFor()
    assert.ok((await text(second)).startsWith('副稿写入'))
    assert.ok((await text()).startsWith('主稿写入'))
    assert.equal(await p.getByLabel('便签内容').inputValue(), '单独记录的灵感')
    await p.waitForTimeout(330)
    assert.equal((await note.boundingBox()).x, moved.x)
    await hit('关闭便签')
    await hit('转为悬浮')
    await q('.studio-window.chapter.floating').waitFor()
    await hit('关闭副章')
    await hit('剧情笔记')
    for (const n of ['作品总纲', '本卷大纲', '本章大纲'])
      assert.equal(await p.getByRole('textbox', { name: n, exact: true }).inputValue(), n + '稿')
    await hit('本章资料', q('.rail-tabs').last())
    await q('.chapter-row .entry').nth(1).click()
    await q('.chapter-tabs').waitFor()
    await q('.chapter-tabs .truncate').first().click()
    await wait()
    assert.ok((await text()).startsWith('主稿写入'))
    console.log(name, 'PASS split panes, draggable notes, restored layouts, floating windows and tabs')
    await q('.person-row').filter({ hasText: '林雾' }).first().click()
    await dialog.getByPlaceholder('人物姓名').fill('林海')
    await hit('预览全作品改名', dialog)
    await dialog.getByLabel(/确认替换已选/).check()
    await hit('保存并替换', dialog)
    await saved()
    assert.ok((await text()).includes('林海'))
    assert.ok(!(await text()).includes('林雾'))
    await menu('写作网格')
    assert.ok(await q('.app.ruled').count())
    await hit('全部工具')
    await hit('自定义工具栏与快捷键', dialog)
    await hit('快捷键', dialog)
    await dialog.getByLabel('本章校对快捷键').press('Control+Shift+D')
    await hit('完成', dialog)
    await start()
    await key('Control+Shift+d')
    assert.equal(await dialog.getAttribute('aria-label'), '本章校对')
    await hit('关闭', dialog)
    await menu('设备同步')
    await dialog.waitFor()
    await hit('关闭', dialog)
    await hit('创作统计与拼字')
    await q('main.stats-page').waitFor()
    await hit('返回写作')
    await hit('深色模式')
    await hit('记录剧情变化')
    const arrow = await q('.rf-editor select')
      .first()
      .evaluate((el) => [
        getComputedStyle(el).backgroundPosition,
        getComputedStyle(el).paddingRight,
        getComputedStyle(el).appearance,
      ])
    assert.equal(arrow[1], '38px')
    assert.equal(arrow[2], 'none')
    console.log(name, 'PASS renaming, grid, shortcuts, sync, statistics and dark theme menu arrows', arrow)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
}
run(process.argv[2] || 'chromium').catch((e) => {
  console.error(e)
  process.exitCode = 1
})
