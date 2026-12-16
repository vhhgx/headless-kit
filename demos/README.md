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

export const { todo, board, agent } = await createWorkspace('my-app')
```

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

- **Todo** 持有父任务、子任务和完成状态。看板只展示顶层任务。任务详情分别见 [Editor.vue](vue/Editor.vue) 和 [Editor.tsx](react/Editor.tsx)。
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
}

/* 只改这一块看板 */
.my-workspace .hk-kanban .hk-card {
  padding: 20px;
  box-shadow: none;
}
```
