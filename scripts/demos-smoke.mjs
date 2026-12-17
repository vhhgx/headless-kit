import { chromium } from 'playwright-core'
import { existsSync } from 'node:fs'
import assert from 'node:assert/strict'

const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH ??
    (existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined),
})
try {
  for (const name of ['vue', 'react']) {
    const page = await browser.newPage({ viewport: { width: 1320, height: 920 } })
    page.setDefaultTimeout(4000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('dialog', (d) => d.accept())
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url())
      assert.equal(url.origin, 'https://demo.test')
      return route.fulfill({
        path: 'demos/' + name + '/dist' + (url.pathname === '/' ? '/index.html' : url.pathname),
      })
    })
    const button = (label) => page.getByRole('button', { name: label, exact: true })
    const card = (title) => page.locator('.hk-card').filter({ hasText: title })
    const locate = (selector) => page.locator(selector)
    const checkWidth = async () =>
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await page.goto('https://demo.test/')
    await card('优化搜索页').waitFor()
    assert.equal(await locate('.hk-card').count(), 7)
    await checkWidth()
    assert.ok(await page.evaluate(() => Array.from(document.images).every((i) => i.naturalWidth > 0)))
    assert.equal(await locate('.hk-kanban').evaluate((el) => getComputedStyle(el).display), 'grid')
    await button('青松绿').click()
    assert.equal(
      await locate('.hk-card')
        .first()
        .evaluate((el) => getComputedStyle(el).borderRadius),
      '8px',
    )
    await button('新建任务').click()
    await page.getByPlaceholder('要完成什么？').fill('测试任务')
    await button('创建任务').click()
    await card('测试任务').click()
    await page.getByPlaceholder('添加子任务').fill('验收')
    await button('添加子任务').click()
    await page.getByRole('checkbox', { name: '验收', exact: true }).check()
    await button('保存修改').click()
    await card('测试任务').getByText('1/1').waitFor()
    await card('测试任务').dragTo(card('梳理新版本需求'))
    await locate('[data-stage=done] .hk-card').first().filter({ hasText: '测试任务' }).waitFor()
    await button('待办').click()
    const task = page.getByRole('checkbox', { name: '测试任务' })
    assert.ok(await task.isChecked())
    await task.uncheck()
    await button('看板').click()
    await locate('[data-stage=todo]').getByText('测试任务').waitFor()
    await button('新建任务：整理用户反馈').click()
    await button('确认创建').waitFor()
    assert.equal(await card('整理用户反馈').count(), 0)
    await button('确认创建').click()
    await card('整理用户反馈').waitFor()
    await page.getByText('已创建任务').waitFor()
    await page.reload()
    await card('整理用户反馈').waitFor()
    await page.getByText('已创建任务').waitFor()
    assert.equal(await button('青松绿').getAttribute('aria-pressed'), 'true')
    await page.getByLabel('消息').fill('新建任务：不要创建')
    await button('发送').click()
    await button('取消').click()
    await page.getByText('已取消').waitFor()
    assert.equal(await card('不要创建').count(), 0)
    await locate('input[type=file]').setInputFiles({
      name: 'notes.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('试听反馈'),
    })
    await button('发送').click()
    await locate('[data-role=assistant]').filter({ hasText: '试听反馈' }).waitFor()
    await button('清空会话').click()
    await button('总结当前项目进度').waitFor()
    await page.setViewportSize({ width: 390, height: 844 })
    await checkWidth()
    await button('助手').click()
    await button('总结当前项目进度').click()
    await locate('[data-role=assistant]').filter({ hasText: '共 9 项任务' }).waitFor()
    await checkWidth()
    await button('待办').click()
    await locate('li').filter({ hasText: '测试任务' }).locator('select').selectOption('doing')
    await button('看板').click()
    await locate('[data-stage=doing]').getByText('测试任务').click()
    await button('删除').click()
    await page.getByRole('dialog').waitFor({ state: 'hidden' })
    assert.equal(await card('测试任务').count(), 0)
    await button('接入代码').click()
    await button(name === 'vue' ? 'Vue 绑定' : 'React 绑定').click()
    assert.ok((await locate('code').innerText()).includes('@vhhg/todo/' + name))
    await button('默认样式').click()
    assert.ok((await locate('code').innerText()).includes('@vhhg/agent/style.css'))
    await checkWidth()
    await page.keyboard.press('Escape')
    await page.getByRole('dialog').waitFor({ state: 'hidden' })
    assert.deepEqual(errors, [])
    await page.close()
    console.log(name + ' desktop + mobile OK')
  }
} finally {
  await browser.close()
}
