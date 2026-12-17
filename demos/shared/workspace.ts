import { createTodo, type TodoTask, type CreateTask, byPosition } from '@vhhg/todo'
import { localStorageAdapter } from '@vhhg/todo/storage'
import type { Fields, TaskRow } from '@vhhg/kanban/ui'
import { createBoardView } from '@vhhg/kanban'
import { createAgent, type Provider, type Draft } from '@vhhg/agent'

interface Meta {
  stage: string
  owner?: string
  cover?: string
}
export type Task = TodoTask<Meta>
export const stages = [
  { id: 'todo', title: '待处理' },
  { id: 'doing', title: '进行中' },
  { id: 'done', title: '已完成' },
]
export const tags = ['设计', '开发', '产品', '运营', '测试']
export const themes = ['鸢尾紫', '青松绿', '落日橙']
export const prompts = ['总结当前项目进度', '有哪些任务正在进行？', '新建任务：整理用户反馈']
export const stageOf = (t: Task) => (t.status === 'completed' ? 'done' : (t.meta?.stage ?? 'todo'))
export const roots = (tasks: readonly Task[]) => tasks.filter((t) => !t.parentId).sort(byPosition)
export function cover(task: TaskRow) {
  return (task.meta as Meta | undefined)?.cover
}
export function draftStatus(drafts: Draft[], id: string, version: number) {
  return drafts.find((d) => d.id === id && d.version === version)?.status ?? 'replaced'
}
export const outcomes = {
  executing: '创建中…',
  executed: '已创建任务',
  cancelled: '已取消',
  failed: '创建失败',
  replaced: '已被新提案替换',
  draft: '',
}
export function fields(
  title: string,
  stage: string,
  tag: string,
  date: string,
  task?: Task,
): CreateTask<Meta> {
  return {
    title: title.trim(),
    tags: tag ? [tag] : [],
    dueAt: date ? new Date(date + 'T12:00').getTime() : undefined,
    status: stage === 'done' ? 'completed' : 'active',
    meta: { ...task?.meta, stage: stage === 'done' ? (task?.meta?.stage ?? 'todo') : stage },
  }
}

function samples() {
  const tasks: CreateTask<Meta>[] = []
  function seed(
    id: string,
    title: string,
    stage: string,
    tag: string,
    offset: number,
    owner: string,
    cover?: string,
  ) {
    const date = new Date()
    date.setDate(date.getDate() + offset)
    tasks.push({
      ...fields(title, stage, tag, ''),
      id,
      dueAt: date.getTime(),
      meta: { owner, cover, stage: stage === 'done' ? 'todo' : stage },
    })
  }
  seed('search', '优化搜索页空状态', 'todo', '设计', 3, '安')
  seed('album', '制作夏日歌单封面', 'todo', '运营', 4, '夏', 'vinyl')
  seed('lyrics', '支持歌词字号调节', 'todo', '开发', 6, '林')
  seed('player', '重设计沉浸式播放页', 'doing', '设计', 1, '安', 'wave')
  seed('offline', '实现离线下载队列', 'doing', '开发', 2, '林')
  seed('plan', '梳理新版本需求', 'done', '产品', -2, '周')
  seed('test', '完成音质切换测试', 'done', '测试', -1, '陈')
  for (const [parentId, items] of Object.entries({
    search: ['空页面插画', '无结果提示'],
    player: ['布局草稿', '配色方案', '动效细节'],
    offline: ['下载接口', '进度展示', '断点续传', '失败重试'],
  })) {
    items.forEach((title, i) =>
      tasks.push({
        parentId,
        title,
        status: i < (parentId === 'player' ? 2 : 1) ? 'completed' : 'active',
      }),
    )
  }
  return tasks
}

// Only the model is simulated. Message streaming, attachments and action approval use Agent.
function localProvider(tasks: () => Task[]): Provider {
  return {
    async *stream({ messages, signal, purpose }) {
      if (purpose !== 'chat') {
        yield { type: 'text', text: '已讨论项目进展和待办。' }
        return
      }
      const input = messages.at(-1)?.content ?? ''
      const rows = tasks()
      const done = rows.filter((t) => stageOf(t) === 'done')
      const doing = rows.filter((t) => stageOf(t) === 'doing')
      const pending = rows.filter((t) => stageOf(t) === 'todo')
      const title =
        typeof input === 'string'
          ? input.match(/^(?:帮我)?(?:新建|添加|创建)(?:一个)?(?:任务|待办)[：:\s]*(.+)$/)?.[1].trim()
          : undefined
      let reply = ''
      if (Array.isArray(input)) {
        const file = input.at(-1)
        const content = file?.type === 'text' ? file.text : ''
        reply = '已读取附件，共 ' + content.length + ' 个字符。开头内容如下\n' + content.slice(0, 150)
      } else if (title) reply = '我准备把这条任务加入「待处理」，请确认。'
      else if (/进行|待处理|待办|已完成/.test(input)) {
        const list = input.includes('进行') ? doing : input.includes('已完成') ? done : pending
        reply = list.length
          ? '共 ' + list.length + ' 项\n' + list.map((t) => '• ' + t.title).join('\n')
          : '当前没有符合条件的任务。'
      } else if (/进度|总结|项目|任务/.test(input)) {
        reply =
          '共 ' +
          rows.length +
          ' 项任务，已完成 ' +
          done.length +
          ' 项，进行中 ' +
          doing.length +
          ' 项，待处理 ' +
          pending.length +
          ' 项。'
        if (doing.length) reply += '\n可以先推进「' + doing[0].title + '」。'
      } else reply = '这是本地模拟助手。试试「总结当前项目进度」，或输入「新建任务：安排试听会」。'
      for (const text of reply.match(/[\s\S]{1,3}/gu) ?? []) {
        await new Promise((resolve) => setTimeout(resolve, 45))
        signal.throwIfAborted()
        yield { type: 'text', text }
      }
      if (title) yield { type: 'action', name: 'create_task', params: { title } }
    },
  }
}

export async function createWorkspace(framework: string) {
  const todo = createTodo<Meta>({
    storage: localStorageAdapter('hk.demo.' + framework),
    initialState: { tasks: samples() },
    subtaskPolicy: { completeChildrenWithParent: true },
  })
  await todo.ready
  // Todo owns all tasks. A projected card carries the original task in card.meta.
  const board = createBoardView({
    columns: stages,
    source: {
      getCards: () => roots(todo.getTasks()),
      subscribe: todo.subscribe,
      getId: (t) => t.id,
      getTitle: (t) => t.title,
      getPosition: (t) => t.position,
      getColumnId: stageOf,
      move: (id, { toColumnId, beforeCardId }) =>
        todo.tasks.place(id, {
          beforeTaskId: beforeCardId,
          status: toColumnId === 'done' ? 'completed' : 'active',
          meta: toColumnId === 'done' ? undefined : { stage: toColumnId },
        }),
    },
  })
  const agent = await createAgent({
    scope: { userId: 'demo-' + framework },
    provider: localProvider(() => roots(todo.getTasks())),
    attachments: { maxFiles: 1, maxBytes: 8192 },
    actions: [
      {
        name: 'create_task',
        description: '新建一项待办',
        schema: {
          type: 'object',
          properties: { title: { type: 'string', minLength: 1, maxLength: 120 } },
          required: ['title'],
        },
        preview: ({ title }: { title: string }) => title,
        execute: async ({ title }: { title: string }) => (await todo.tasks.create({ title })).id,
      },
    ],
  })
  const createTask = (data: Fields, stage: string) =>
    todo.tasks.create({
      ...data,
      status: stage === 'done' ? 'completed' : 'active',
      meta: { stage: stage === 'done' ? 'todo' : stage },
    })
  return { todo, board, agent, createTask }
}
