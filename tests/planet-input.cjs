// A clean, local-only context. No real books, accounts or external requests.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const address = new URL(process.env.OCERA_URL || 'http://127.0.0.1:4178/')
assert.ok(['127.0.0.1', 'localhost'].includes(address.hostname))

async function run() {
  const browser = await chromium.launch({ channel: 'chrome' })
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, hasTouch: true })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', (e) => errors.push(String(e)))
    page.setDefaultTimeout(9000)
    await page.goto(address.href)
    const q = (s) => page.locator(s)
    const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
    await click('我的书架')
    await click('新建世界或作品')
    await click('先建世界')
    await q('input[placeholder="请输入世界名"]').fill('昼夜星')
    await click('创建世界')
    const map = q('.planet canvas')
    const vertex = (x, y) => map.click({ position: { x, y } })
    await click('绘制大陆')
    for (const [x, y] of [
      [140, 298],
      [430, 165],
      [640, 226],
      [738, 271],
      [850, 458],
      [700, 567],
      [434, 628],
      [280, 516],
    ])
      await vertex(x, y)
    await page.getByLabel('地图名称').fill('白昼大陆')
    await click('地点')
    await click('世界地图')
    assert.equal(await page.getByLabel('地图名称').inputValue(), '白昼大陆')
    await click('保存绘制')
    await click('绘制')
    await q('.map-palette').getByText('城市').click()
    await vertex(562, 388)
    await page.getByLabel('地图名称').fill('星城')
    await click('保存绘制')
    await click('地点')
    await q('.oa-card').filter({ hasText: '星城' }).getByText('在地图定位').click()
    await page.waitForFunction(() => document.querySelector('.planet canvas').dataset.zoom === '11.00')
    await click('星球设置')
    await q('.map-card input[type=number]').fill('24000')
    await click('保存设置')
    await page.waitForTimeout(650)
    await page.reload()
    await click('星球设置')
    assert.equal(await q('.map-card input[type=number]').inputValue(), '24000')
    await click('关闭面板')
    await click('图层')
    await q('.map-list').getByText('白昼大陆').click()
    await click('编辑')
    await q('.map-card select').first().selectOption('冰原')
    await click('保存绘制')
    await click('查看整颗星球')
    await page.waitForTimeout(480)
    await map.hover()
    await page.mouse.wheel(0, -310)
    await page.waitForFunction(() => Number(document.querySelector('.planet canvas').dataset.zoom) > 1)
    await click('写作')
    await page.goBack()
    await map.waitFor()
    await page.goForward()
    await q('.desk').waitFor()
    await click('世界观')
    await page.setViewportSize({ width: 390, height: 844 })
    await map.waitFor()
    const cdp = await context.newCDPSession(page)
    const start = Number(await map.getAttribute('data-zoom'))
    const pinch = (type, r) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: r
          ? [
              { id: 1, x: 185 - r, y: 370 },
              { id: 2, x: 185 + r, y: 370 },
            ]
          : [],
      })
    await pinch('touchStart', 28)
    for (const r of [40, 65, 98, 121]) await pinch('touchMove', r)
    await pinch('touchEnd')
    await page.waitForFunction(
      (z) => Number(document.querySelector('.planet canvas').dataset.zoom) > z + 1.5,
      start,
    )
    await click('绘制')
    await q('.map-palette').getByText('地标').tap()
    await map.tap({ position: { x: 155, y: 235 } })
    await page.getByLabel('地图名称').fill('行宫')
    await click('保存绘制')
    await click('图层')
    await q('.map-list').getByText('行宫').tap()
    await click('关闭面板')
    for (const [width, height] of [
      [844, 390],
      [320, 690],
      [390, 844],
    ]) {
      await page.setViewportSize({ width, height })
      await click('星球设置')
      await page.waitForTimeout(185)
      assert.ok(await q('.map-body').evaluate((el) => el.clientWidth >= el.scrollWidth - 1))
      await click('关闭面板')
    }
    assert.deepEqual(errors, [])
    console.log('Drawing, cities, terrain, history, zoom gestures and orientation passed')
  } finally {
    await browser.close()
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
