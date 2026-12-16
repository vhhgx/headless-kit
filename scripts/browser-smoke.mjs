import { chromium } from 'playwright-core'
import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import assert from 'node:assert/strict'

const chrome =
  process.env.CHROME_PATH ??
  (existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined)
const browser = await chromium.launch({ executablePath: chrome })
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const requests = []
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== 'https://kit.test') return route.abort()
    if (url.pathname === '/')
      return route.fulfill({
        contentType: 'text/html',
        body: '<meta name="viewport" content="width=device-width,initial-scale=1">',
      })
    if (url.pathname === '/v1/models') return route.fulfill({ json: { data: [{ id: 'local-model' }] } })
    if (url.pathname === '/v1/chat/completions') {
      requests.push(route.request().postDataJSON())
      return route.fulfill({
        contentType: 'text/event-stream',
        body: 'data: {"choices":[{"delta":{"content":"测试通过"}}]}\n\ndata: [DONE]\n\n',
      })
    }
    const match = url.pathname.match(/^\/(todo|agent|kanban)\/([a-z-]+)\/([a-z-]+)\.js$/)
    if (!match) return route.fulfill({ status: 404 })
    const [, pkg, unit, name] = match
    return route.fulfill({
      contentType: 'application/javascript',
      body: await readFile('packages/' + pkg + '/dist/' + unit + '/' + name + '.js'),
    })
  })
  await page.goto('https://kit.test/')
  const run = () =>
    page.evaluate(async () => {
      const { createTodo } = await import('/todo/todo/index.js')
      const { indexedDBStorage } = await import('/todo/todo/storage.js')
      const { createKanban } = await import('/kanban/kanban/index.js')
      const { createAgent, textOf } = await import('/agent/agent/index.js')
      const todo = createTodo({ storage: indexedDBStorage('tasks') })
      const board = createKanban({
        columns: ['ready', 'done'].map((id) => ({ id, title: id })),
        storage: indexedDBStorage('board'),
      })
      const agent = await createAgent({ baseURL: '/v1', scope: { userId: 'mobile' } })
      await Promise.all([todo.ready, board.ready])
      if (!agent.sessions.list().length) {
        const t = await todo.tasks.create({ title: '调试' })
        await todo.tasks.complete(t.id)
        const c = await board.cards.create({ columnId: 'ready', title: 'work' })
        await board.cards.move(c.id, { toColumnId: 'done' })
        await agent.memory.remember({ content: '中文' })
        await agent.send({ text: '总结', files: [new File(['本地附件'], 'demo.txt')] })
      }
      return [
        todo.stats().completed,
        board.stats().completed,
        agent.memory.list().length,
        textOf(agent.sessions.messages()[1]),
      ]
    })
  assert.deepEqual(await run(), [1, 1, 1, '测试通过'])
  await page.reload()
  assert.deepEqual(await run(), [1, 1, 1, '测试通过'])
  assert.equal(requests.length, 1)
  assert.equal(requests[0].model, 'local-model')
  assert.equal(requests[0].messages.at(-1).content[1].text, '本地附件')
  assert.deepEqual(errors, [])
  console.log('Mobile Chrome: IndexedDB, file input, model discovery, SSE and reload OK')
} finally {
  await browser.close()
}
