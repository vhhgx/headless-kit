# 用 Vue 3 和 React 19 接入 Headless Kit

两个 Vite 项目都实现了「声屿音乐」工作台。点击右上角 **接入代码**，可以复制安装命令、初始化代码、当前框架的绑定、CSS 引入和主题覆盖。顶部三个色块实时切换主题。手机上点 **助手** 打开会话。

## 在仓库内运行

使用 Node.js 24 和 pnpm 10，在仓库根目录执行 `pnpm install --frozen-lockfile`。按需启动，两个项目可以分别在两个终端中运行。

| 命令              | 默认地址              | 应用入口                   | 任务界面                 | 助手                                 |
| ----------------- | --------------------- | -------------------------- | ------------------------ | ------------------------------------ |
| `pnpm demo:vue`   | http://localhost:5173 | [main.ts](vue/main.ts)     | [App.vue](vue/App.vue)   | [Assistant.vue](vue/Assistant.vue)   |
| `pnpm demo:react` | http://localhost:5174 | [main.tsx](react/main.tsx) | [App.tsx](react/App.tsx) | [Assistant.tsx](react/Assistant.tsx) |

根目录命令会先构建三个库。修改库源码后重新执行 `pnpm build`。端口占用时以 Vite 输出为准。`pnpm demos:build` 做两套类型检查和生产构建，`pnpm demos:test` 再用 Chrome 检查交互，`pnpm verify` 同时验证三个库和两个应用。

### 试一遍共享任务

1. 在「进行中」点加号创建任务。点卡片进入详情，添加并勾选子任务，关闭后能看到进度变化。子任务即时保存，标题、标签、日期和状态在点击保存后更新。
2. 拖到「已完成」，切到待办，复选框也会选中。拖到另一张卡片上会插到它前面。手机可用待办行的下拉框或详情中的状态选择器。
3. 在助手输入「新建任务：安排试听会」。先看预览，确认才写入 Todo。再输入「总结当前项目进度」。可以附带一个不超过 8 KiB 的 TXT、Markdown、CSV 或 JSON 文件，查看本地读取的文本片段。

任务和主题保存在浏览器 localStorage，会话及内联附件保存在 IndexedDB。示例按框架隔离任务和会话，刷新可恢复，同一浏览器的两套示例互不同步。清空会话会保留已创建的任务。请使用模拟数据。

## 在自己的项目安装

示例工程通过 `workspace:*` 引用仓库中的包。其他项目可以先使用本地打包产物，不依赖公开 npm 版本。在 headless-kit 根目录运行 `pnpm smoke`，然后在同级的 Vite 项目目录安装所需的包。

```sh
pnpm add ../headless-kit/artifacts/vhhg-todo-0.1.0.tgz \
  ../headless-kit/artifacts/vhhg-kanban-0.1.0.tgz \
  ../headless-kit/artifacts/vhhg-agent-0.1.0.tgz
```

只用待办就只安装 Todo。使用框架绑定时保留项目已有的 Vue 或 React。示例的图标来自 lucide-vue-next 和 lucide-react，三个库本身都不依赖图标。

### 创建实例并订阅

把 [workspace.ts](shared/workspace.ts) 放到应用源码目录，在同一目录创建 `kit.ts`。下面使用顶层 await，示例将 Vite 的 build.target 设置为 es2022。也可在浏览器应用启动时先等待初始化，再挂载界面。服务端渲染应用请按用户实例化，并在客户端访问浏览器存储。

```ts
import { createWorkspace } from './workspace'

export const { todo, board, agent, createTask } = await createWorkspace('my-app')
```

## 使用默认组件

以下示例使用同一份 kit.ts，可按需选用其中的组件。独立的 `createKanban()` 实例只需传 board，独立的 `createTodo()` 实例只需传 todo。示例使用 `createBoardView()` 投影现有任务，额外传入 todo 和 createTask，分别提供详情编辑和新任务所属列的映射。纯外部投影如果没有任务写入接口，可用 onOpenTask 自行打开业务详情。

```vue
<script setup lang="ts">
import { KanbanBoard } from '@vhhg/kanban/vue/components'
import { TodoList } from '@vhhg/todo/vue/components'
import { AgentWindow } from '@vhhg/agent/vue/components'
import { board, todo, createTask, agent } from './kit'
import '@vhhg/kanban/style.css'
import '@vhhg/todo/style.css'
import '@vhhg/agent/style.css'
</script>

<template>
  <KanbanBoard :board="board" :todo="todo" :create-task="createTask">
    <template #after-subtasks="{ task }">任务编号 {{ task?.id }}</template>
  </KanbanBoard>
  <TodoList :todo="todo" :board="board" :create-task="createTask" />
  <AgentWindow :agent="agent" mode="floating" :resizable="true" />
</template>
```

```tsx
import { KanbanBoard } from '@vhhg/kanban/react/components'
import { TodoList } from '@vhhg/todo/react/components'
import { AgentWindow } from '@vhhg/agent/react/components'
import { board, todo, createTask, agent } from './kit'
import '@vhhg/kanban/style.css'
import '@vhhg/todo/style.css'
import '@vhhg/agent/style.css'

export function Workspace() {
  return (
    <>
      <KanbanBoard
        board={board}
        todo={todo}
        createTask={createTask}
        afterSubtasks={({ task }) => <small>任务编号 {task?.id}</small>}
      />
      <TodoList todo={todo} board={board} createTask={createTask} />
      <AgentWindow agent={agent} mode="floating" resizable />
    </>
  )
}
```

### 待办树与三级上限

切换到「待办」，子任务和孙任务会在所属任务下展开。点击左侧箭头可以折叠，点击标题可直接编辑。每个父任务只统计直接子任务的进度，看板卡片和项目总数只计主任务。新建示例数据中可展开「优化搜索页空状态 → 无结果提示」查看第三级。

Todo 和 Kanban 默认采用三级上限，根任务的深度为 0。需要两级时，创建数据源时传入 `subtaskPolicy: { maxDepth: 1 }`。示例的看板投影由 Todo 保存数据，修改 Todo 的配置即可。旧版已有的更深任务在默认配置下保留，不能再向下新增。检查项不占任务层级。

### 详情与行内编辑

- 桌面点击卡片，默认在旁边展开两栏详情。可用 placement 选择 auto、left、right 或 center，空间不足时自动换边或居中。点展开可放大。视口宽度不超过 620px 时显示底部抽屉。
- 点击子任务右侧箭头逐层进入。Esc 或点击浮窗外部关闭当前层。主标题、描述和右侧属性在保存时写入，直接关闭会放弃这些修改。子任务和检查项的操作即时写入。输入行按回车继续添加，标题行按回车或失焦保存改名，Esc 取消改名。
- Todo 和 Kanban 均导出 TaskDetailPopover、TaskDetailPanel、SubtaskList、SubtaskInput 和 Checklist。传入对应的 todo 或 board 和 taskId 即可单独使用。浮窗支持 anchor 元素和 onClose，省略 taskId 进入创建模式。原生看板默认让子任务跟随父卡所在列，独立勾选使用检查项。
- 替换卡片局部内容用 cardCover、cardFooter，参数为 card 和 task。详情可替换 description、detailSidebar、detailFooter，或使用 afterSubtasks 追加内容。可读取 task 与 fields，调用 setFields、save、close。Vue 使用短横线命名的插槽，React 使用同名驼峰函数属性。
- AgentWindow 支持 embedded、sidebar、floating 和 fullscreen。浮动模式可以拖动标题栏，resizable 支持桌面调整尺寸。单独使用 SessionSidebar、MessageList、Composer、MemoryPanel 时传入相同的 agent。示例通过 welcome 插槽自定义欢迎内容，message 和 preview 可以替换消息及动作预览。示例助手响应来自本地规则，记忆面板可保存和删除记录，模拟回复不会根据记忆推理。

### 自定义 UI 时直接订阅状态

Vue 的 setup 中调用组合式函数。脚本中用 `.value` 取值，模板中 ref 自动解包。

```vue
<script setup lang="ts">
import { useTodo } from '@vhhg/todo/vue'
import { useKanban } from '@vhhg/kanban/vue'
import { useAgent } from '@vhhg/agent/vue'
import { todo, board, agent } from './kit'

const { tasks } = useTodo(todo)
const { columns } = useKanban(board)
const { messages, send } = useAgent(agent)
</script>

<template>
  <button @click="todo.tasks.create({ title: '安排试听会' })">新建任务</button>
  <p>含子任务共 {{ tasks.length }} 项</p>
  <p v-for="col in columns" :key="col.id">{{ col.title }} · {{ col.cards.length }}</p>
  <button @click="send('总结当前项目进度')">查看进度（{{ messages.length }} 条消息）</button>
</template>
```

React 函数组件中调用 Hook，直接读取快照。把实例放在组件外，避免每次渲染都重建。

```tsx
import { useTodo } from '@vhhg/todo/react'
import { useKanban } from '@vhhg/kanban/react'
import { useAgent } from '@vhhg/agent/react'
import { todo, board, agent } from './kit'

export function Summary() {
  const { tasks } = useTodo(todo)
  const { columns } = useKanban(board)
  const { messages, send } = useAgent(agent)
  return (
    <>
      <button onClick={() => todo.tasks.create({ title: '安排试听会' })}>新建任务</button>
      <p>含子任务共 {tasks.length} 项</p>
      {columns.map((c) => (
        <p key={c.id}>
          {c.title} · {c.cards.length}
        </p>
      ))}
      <button onClick={() => send('总结当前项目进度')}>查看进度（{messages.length} 条消息）</button>
    </>
  )
}
```

### 数据如何联动

- **Todo** 持有父任务、子任务和完成状态。看板只展示顶层任务。两种框架直接使用包内的[任务组件](../packages/task-ui/components.ts)，项目只负责业务映射和扩展内容。
- **Kanban** 使用 `createBoardView` 读取 Todo，`card.meta` 就是对应的任务。完成状态映射到 done，未完成任务使用 `task.meta.stage`。拖动时 `board.cards.move` 调用数据源的 move，通过 `todo.tasks.place` 一次提交排序、状态和阶段。只做独立看板时可以直接使用 [createKanban](../packages/kanban/README.md)。
- **Agent** 使用本地规则模拟模型响应，消息、流式输出、附件解析和动作确认都由包处理。仅识别示例里的几种请求。要接入真实模型，可在初始化时将 provider 换成同源代理的 `baseURL` 和 `model`，通过 contexts 提供允许发送的任务信息。共享密钥保留在服务端。详见 [Agent 文档](../packages/agent/README.md)。

## 按需添加默认样式

在应用入口逐个引入需要的样式。各包 JS 都不会自动引入 CSS。以下三个 import 可以独立使用。

```ts
import '@vhhg/todo/style.css'
import '@vhhg/kanban/style.css'
import '@vhhg/agent/style.css'
```

把类名加到自己的模板上，React 使用 `className`。JS 负责数据和事件，CSS 只识别对应的类名和状态属性。

| 包                                              | 元素层级                                                                | 状态                                          |
| ----------------------------------------------- | ----------------------------------------------------------------------- | --------------------------------------------- |
| [Todo](../packages/todo/README.md#可选样式)     | `.hk-todo .hk-row .hk-title`                                            | 在行上设置 `data-completed="true"` 显示删除线 |
| [Kanban](../packages/kanban/README.md#可选样式) | `.hk-kanban .hk-column` 内放 `.hk-heading` 和 `.hk-card`                | 在列上设置 `data-over="true"` 高亮放置位置    |
| [Agent](../packages/agent/README.md#可选样式)   | `.hk-agent .hk-thread .hk-message` 和 `.hk-agent .hk-composer .hk-send` | 在消息上设置 `data-role="user"` 显示用户气泡  |

在共同父元素设置变量就能统一换肤，也可以只给某个看板加主题。包内样式位于 `@layer headless-kit`，普通未分层的应用 CSS 可覆盖它。修改本示例时把覆盖规则放在 [page.css](shared/page.css) 末尾。页面布局、封面、标签和主题按钮等业务样式都留在示例中。

```css
/* 自己的容器 */
.my-workspace {
  --hk-accent: #08795c;
  --hk-on-accent: white;
  --hk-surface: white;
  --hk-text: #172321;
  --hk-muted: #62736d;
  --hk-border: #dfe8e4;
  --hk-radius: 8px;
  --hk-track: #f0f6f3;
  --hk-column-min: 16rem;
  --hk-detail-width: 680px;
  --hk-detail-sidebar-width: 210px;
  --hk-detail-radius: 16px;
  --hk-subtask-row-height: 40px;
  --hk-subtask-underline: transparent;
  --hk-subtask-underline-focus: #08795c;
}

/* 只改这一块看板 */
.my-workspace .hk-kanban .hk-card {
  padding: 20px;
  box-shadow: none;
}
```

悬浮窗使用原生 dialog，仍然继承应用容器的 CSS 变量。通过 data-part 可单独覆盖 detail-header、detail-main、detail-sidebar、detail-footer、subtask-row、subtask-input 和 checklist-input 等区域。例如只修改新建子任务一行的下划线。

```css
.my-workspace [data-part='subtask-input']:focus-within {
  border-bottom-style: dashed;
}
```
