// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { effectScope } from 'vue'
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { createTodo } from '../packages/todo/index.js'
import { createKanban } from '../packages/kanban/index.js'
import { createAgent } from '../packages/agent/index.js'
import { useTodo } from '../packages/todo/vue.js'
import { useKanban } from '../packages/kanban/vue.js'
import { useAgent } from '../packages/agent/vue.js'
import { useTodo as reactTodo } from '../packages/todo/react.js'
import { useAgent as reactAgent } from '../packages/agent/react.js'
import { useKanban as reactKanban } from '../packages/kanban/react.js'
it('updates all hook consumers and releases subscriptions on unmount', async () => {
  const todo = createTodo<{ name: string }>()
  const board = createKanban({ columns: [{ id: 'col', title: 'Todo' }] })
  const agent = await createAgent({
    storage: false,
    provider: {
      async *stream() {
        yield { type: 'text', text: 'hi' }
      },
    },
  })
  const scope = effectScope()
  const view = scope.run(() => ({ a: useAgent(agent), t: useTodo(todo), k: useKanban(board) }))!
  function App() {
    const a = reactAgent(agent),
      t = reactTodo(todo),
      k = reactKanban(board)
    return createElement(
      'span',
      null,
      [a.messages.length, t.tasks.length, k.columns[0].cards.length].join(' '),
    )
  }
  const el = document.createElement('div')
  const root = createRoot(el)
  flushSync(() => root.render(createElement(App)))
  expect(el.textContent).toBe('0 0 0')
  await todo.tasks.create({ title: 'new', meta: { name: 'hey' } })
  await board.cards.create({ title: 'dev', columnId: 'col' })
  await agent.send('test')
  expect(view.t.activeTasks.value[0].meta?.name).toBe('hey')
  expect(view.k.columns.value[0].cards).toHaveLength(1)
  expect(view.a.messages.value).toHaveLength(2)
  expect(el.textContent).toBe('2 1 1')
  root.unmount()
  scope.stop()
  await todo.tasks.create({ title: 'after' })
  expect(view.t.state.value.tasks).toHaveLength(1)
})
