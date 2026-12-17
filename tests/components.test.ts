// @vitest-environment jsdom
import { it, expect } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { createKanban } from '../packages/kanban/index.js'
import { createTodo } from '../packages/todo/index.js'
import { createAgent } from '../packages/agent/index.js'
import * as vueBoard from '../packages/kanban/vue-components.js'
import * as reactBoard from '../packages/kanban/react-components.js'
import { SubtaskInput } from '../packages/todo/vue-components.js'
import { TodoList } from '../packages/todo/react-components.js'
import { AgentWindow } from '../packages/agent/react-components.js'
import { MemoryPanel } from '../packages/agent/vue-components.js'
import { windowPosition } from '../packages/agent/ui.js'

it('supports a native kanban without a todo instance, custom detail slots and checklist updates', async () => {
  const board = createKanban({ columns: [{ id: 'open', title: 'Open' }] })
  const { id } = await board.cards.create({ columnId: 'open', title: 'Album' })
  const el = document.createElement('div')
  const app = createApp({
    render: () =>
      h('div', null, [
        h(vueBoard.KanbanBoard, { board }),
        h(
          vueBoard.TaskDetailPanel,
          { board, taskId: id },
          { 'detail-sidebar': () => h('span', 'Custom field') },
        ),
      ]),
  })
  app.mount(el)
  const react = document.createElement('div')
  const root = createRoot(react)
  flushSync(() =>
    root.render(
      createElement(
        'div',
        null,
        createElement(reactBoard.KanbanBoard, { board }),
        createElement(reactBoard.TaskDetailPanel, {
          board,
          taskId: id,
          detailSidebar: () => createElement('span', null, 'Custom field'),
        }),
      ),
    ),
  )
  await board.subtasks.create(id, { title: 'Cover' })
  await board.checklist.add(id, 'Release')
  await nextTick()
  for (const view of [el, react]) {
    await expect.poll(() => view.querySelector('[aria-label="Release"]')).toBeTruthy()
    expect(view.querySelector('.hk-card')?.textContent).toContain('Album')
    expect(view.querySelector('[aria-label="打开子任务 Cover"]')).toBeTruthy()
    expect(view.querySelector('[data-part="detail-sidebar"]')?.textContent).toBe('Custom field')
  }
  root.unmount()
  app.unmount()
})

it('renders only the requested task part and isolates agent window UI state', async () => {
  const todo = createTodo()
  const task = await todo.tasks.create({ title: 'Parent' })
  const agent = await createAgent({
    storage: false,
    provider: {
      async *stream() {
        yield { type: 'text', text: 'ok' }
      },
    },
  })
  const el = document.createElement('div')
  const vue = createApp({
    render: () =>
      h('div', null, [h(SubtaskInput, { todo, taskId: task.id }), h(MemoryPanel, { agent })]),
  })
  vue.mount(el)
  const react = document.createElement('div')
  const root = createRoot(react)
  flushSync(() =>
    root.render(
      createElement(
        'div',
        null,
        createElement(TodoList, { todo }),
        createElement(AgentWindow, { agent, mode: 'floating', resizable: true }),
      ),
    ),
  )
  await agent.memory.remember({ content: 'Jazz' })
  await agent.send('test')
  await nextTick()
  expect(el.textContent).toContain('Jazz')
  expect(el.querySelector('[data-part="subtask-input"]')).toBeTruthy()
  expect(el.querySelector('.hk-lines-heading')).toBeNull()
  expect(react.querySelector('.hk-title')?.textContent).toBe('Parent')
  await expect.poll(() => react.querySelector('[data-role=assistant]')?.textContent).toBe('ok')
  expect(react.querySelector('[data-mode=floating]')?.getAttribute('data-resizable')).toBe('true')
  expect(windowPosition(740, -60, { width: 370, height: 200 }, { width: 850, height: 900 })).toEqual({
    left: 480,
    top: 0,
  })
  root.unmount()
  vue.unmount()
})
