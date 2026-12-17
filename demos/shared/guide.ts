import source from './workspace.ts?raw'
export function guide(framework: 'vue' | 'react') {
  const vue = framework === 'vue'
  const view = vue
    ? `<script setup lang="ts">
import { useTodo } from '@vhhg/todo/vue'
import { useKanban } from '@vhhg/kanban/vue'
import { useAgent } from '@vhhg/agent/vue'
import { todo, board, agent } from './kit'

const { tasks } = useTodo(todo)
const { columns } = useKanban(board)
const { messages, send } = useAgent(agent)
</script>

<template>
  <button @click="todo.tasks.create({title: '试用'})">
    新建任务（{{ tasks.length }}）
  </button>
  <p v-for="col in columns" :key="col.id">
    {{ col.title }} · {{ col.cards.length }}
  </p>
  <button @click="send('总结当前项目进度')">
    查看进度（{{ messages.length }} 条消息）
  </button>
</template>`
    : `import { useTodo } from '@vhhg/todo/react'
import { useKanban } from '@vhhg/kanban/react'
import { useAgent } from '@vhhg/agent/react'
import { todo, board, agent } from './kit'

export function Summary() {
  const { tasks } = useTodo(todo)
  const { columns } = useKanban(board)
  const { messages, send } = useAgent(agent)
  return <>
    <button onClick={() => todo.tasks.create({title:'试用'})}>
      新建任务（{tasks.length}）
    </button>
    {columns.map(col =>
      <p key={col.id}>{col.title} · {col.cards.length}</p>
    )}
    <button onClick={() => send('总结当前项目进度')}>
      查看进度（{messages.length} 条消息）
    </button>
  </>
}`
  return [
    {
      name: '安装',
      hint: '仓库内直接运行下方前两条命令。独立项目可安装本地压缩包，路径按项目位置调整。',
      code: `# 在 headless-kit 根目录
pnpm install --frozen-lockfile
pnpm demo:${framework}

# 在仓库根目录打包
pnpm smoke

# 在与 headless-kit 同级的 Vite 项目中安装
pnpm add ../headless-kit/artifacts/vhhg-todo-0.1.0.tgz \\
  ../headless-kit/artifacts/vhhg-kanban-0.1.0.tgz \\
  ../headless-kit/artifacts/vhhg-agent-0.1.0.tgz`,
    },
    {
      name: '初始化',
      hint: '在浏览器项目中保存为 kit.ts。示例把初始化与本地模拟助手放在同一个文件，构建目标设为 ES2022。',
      code:
        source +
        `
export const { todo, board, agent, createTask } = await createWorkspace('${framework}')
`,
    },
    {
      name: '默认组件',
      hint: '以下组件复用 kit.ts 的实例。点击卡片打开详情。投影视图使用 todo 读写子任务，createTask 负责把列映射到业务状态。',
      code: vue
        ? `<script setup lang="ts">
import { KanbanBoard } from '@vhhg/kanban/vue/components'
import { TodoList } from '@vhhg/todo/vue/components'
import { AgentWindow } from '@vhhg/agent/vue/components'
import { board, todo, agent, createTask } from './kit'
import '@vhhg/kanban/style.css'
import '@vhhg/todo/style.css'
import '@vhhg/agent/style.css'
</script>

<template>
  <KanbanBoard :board="board" :todo="todo" :create-task="createTask" />
  <TodoList :todo="todo" :board="board" :create-task="createTask" />
  <AgentWindow :agent="agent" mode="floating" :resizable="true" />
</template>`
        : `import { KanbanBoard } from '@vhhg/kanban/react/components'
import { TodoList } from '@vhhg/todo/react/components'
import { AgentWindow } from '@vhhg/agent/react/components'
import { board, todo, agent, createTask } from './kit'
import '@vhhg/kanban/style.css'
import '@vhhg/todo/style.css'
import '@vhhg/agent/style.css'

export function Workspace() {
  return <>
    <KanbanBoard board={board} todo={todo} createTask={createTask} />
    <TodoList todo={todo} board={board} createTask={createTask} />
    <AgentWindow agent={agent} mode="floating" resizable />
  </>
}`,
    },
    {
      name: vue ? 'Vue 绑定' : 'React 绑定',
      hint:
        '与 kit.ts 放在同一个目录。' +
        (vue ? '模板会自动解包 ref。' : 'Hook 会订阅快照并在卸载时取消订阅。'),
      code: view,
    },
    {
      name: '默认样式',
      hint: '在应用入口按需导入。类名层级见下方注释，React 使用 className。省略导入即可完全自定义。',
      code: `import '@vhhg/todo/style.css'
import '@vhhg/kanban/style.css'
import '@vhhg/agent/style.css'

// .hk-todo > .hk-row > .hk-title
// .hk-kanban > .hk-column > .hk-card
// .hk-agent > .hk-thread > .hk-message
// .hk-agent > .hk-composer > .hk-send`,
    },
    {
      name: '主题覆盖',
      hint: '在应用样式表中设置变量，或用普通 CSS 覆盖默认规则。示例顶部的色板会切换容器上的变量。',
      code: `/* 局部覆盖 */
.hk-todo .hk-row .hk-title { font-weight: 500; }
.hk-kanban .hk-column .hk-card { padding: 16px; }
.hk-agent .hk-thread .hk-message { line-height: 1.7; }

/* 在共同的父容器上覆盖主题 */
:root, .demo[data-theme] {
  --hk-accent: #08795c;
  --hk-radius: 8px;
  --hk-detail-width: 680px;
  --hk-detail-sidebar-width: 210px;
  --hk-subtask-row-height: 40px;
  --hk-subtask-underline-focus: #08795c;
}

[data-part="subtask-input"]:focus-within {
  border-bottom-style: dashed;
}`,
    },
  ]
}
