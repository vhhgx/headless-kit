# Headless Kit

三个独立的 TypeScript 无头库，附可选的 Vue 和 React 默认组件。业务权限和第三方服务由使用它的应用决定。根入口不加载前端框架，不需要另外安装内部共享包。

| 包                                        | 主要接口                          | 典型场景                                       |
| ----------------------------------------- | --------------------------------- | ---------------------------------------------- |
| [@vhhg/todo](packages/todo/README.md)     | `createTodo`                      | 清单、日历、检查项、重复待办和提醒             |
| [@vhhg/kanban](packages/kanban/README.md) | `createKanban`、`createBoardView` | 工作流、拖放、泳道，或给已有任务加一个看板视图 |
| [@vhhg/agent](packages/agent/README.md)   | `await createAgent`               | 多轮聊天、记忆、附件、需确认的应用动作         |

## 运行 Vue 和 React 示例

先在仓库根目录执行 `pnpm install --frozen-lockfile`，再运行 `pnpm demo:vue` 或 `pnpm demo:react`。两个项目都提供任务看板、待办、子任务、助手和可复制的接入代码。助手默认在本地模拟回复。

- [Vue 3 项目](demos/vue) 和 [React 19 项目](demos/react) 使用同一套 [业务逻辑](demos/shared/workspace.ts)。
- [示例接入指南](demos/README.md) 包含独立项目安装、框架订阅和默认样式。按需导入 `@vhhg/todo/style.css`、`@vhhg/kanban/style.css` 或 `@vhhg/agent/style.css` 后给模板加类名，使用 `--hk-accent` 和 `--hk-radius` 等 CSS 变量换肤。
- `pnpm demos:test` 测试两个生产构建。运行 `pnpm verify` 可一起验证库和示例。

## 选择接入层

| 入口（以 Kanban 为例）                                           | 适用场景                                   |
| ---------------------------------------------------------------- | ------------------------------------------ |
| `@vhhg/kanban`                                                   | 只用业务模型和命令                         |
| `@vhhg/kanban/ui`                                                | 使用框架无关的任务数据适配与浮窗定位函数   |
| `@vhhg/kanban/vue` 或 `@vhhg/kanban/react`                       | 订阅快照，自行编写模板                     |
| `@vhhg/kanban/vue/components` 或 `@vhhg/kanban/react/components` | 使用自带布局和交互的组件，局部内容可以替换 |
| `@vhhg/kanban/style.css`                                         | 在应用入口显式导入组件样式                 |

三个包使用相同的入口约定。默认组件通过 Vue 或 React 原生渲染，项目只需安装自己使用的框架。Todo 和 Kanban 各自包含共享的任务详情实现，单独安装任一包也能使用。可参考 [默认组件和插槽](demos/README.md#使用默认组件)。

## 从本地安装

在此仓库运行以下命令。开发环境使用 Node.js 24 和 pnpm 10。各包导出 ESM 及 TypeScript 类型。

```sh
pnpm install --frozen-lockfile
pnpm check
```

`pnpm check` 执行类型检查、代码检查、覆盖率、构建和离线安装测试。安装测试把三个可安装的压缩包放入 `artifacts/`。例如从该仓库的同级应用中安装一个包：

```sh
pnpm add ../headless-kit/artifacts/vhhg-todo-0.1.0.tgz
```

`pnpm browser` 使用 Chrome 的移动视口测试实际构建产物。在其他平台可以通过 `CHROME_PATH` 指定浏览器。示例和测试使用模拟的模型回复，不要求密钥。

## 状态与 UI

每个应用作用域只创建一个实例。在服务端按用户隔离。Todo 和看板的构造是同步的，读初始持久化数据前要 `await instance.ready`。Agent 的构造直接返回 Promise。写入方法返回 Promise。传入可序列化的普通数据，快照是只读的，不能直接修改。时间均为毫秒。

```ts
import { createTodo } from '@vhhg/todo'

const todo = createTodo()
await todo.ready
const unsubscribe = todo.subscribe((state) => render(state.tasks))
render(todo.getSnapshot().tasks)
await todo.tasks.create({ title: '准备会议' })
// 视图卸载时执行
unsubscribe()
```

在 Vue 3 的 setup 或 effectScope 中用 `useTodo(todo)`、`useKanban(board)`、`useAgent(agent)`，从各包的 `/vue` 入口导入。字段是 ref，模板会自动解包。React 18 及以上从对应 `/react` 入口导入同名 Hook，字段是值。两个适配层均自动取消订阅。可以参考 [同一实例驱动两种框架的测试](tests/framework.test.ts)。

## 存储约定

三个包都导出 `/storage`，支持 `memoryStorage`、`localStorageAdapter`、`indexedDBStorage`、`remoteStorage` 和 `hybridStorage`。也可以实现 `load(): Promise<State | null>` 和 `save(state): Promise<void>`。配置一个独占的用户、项目和包存储键，原始数据应当能安全通过 JSON 往返。跨浏览器同步由服务端负责。

- 默认写入队列在单一实例内串行工作。存储异常向调用方抛出，后续写入仍能进行。使用多个实例或进程时，由服务端实现原子版本校验。
- 远程快照协议使用 GET 和 PUT。GET 的 404 表示无历史，服务端返回 ETag 时，之后的 PUT 携带 If-Match。冲突后调用 reload 再重新应用用户意图。
- 混合存储只在网络读取故障时降级为只读缓存。网络恢复后执行 reload。移动会话客户端另有专用的 SSE 协议，可在刷新后重取正在生成的回复。
- 对有多人权限、共享模型密钥或业务动作的应用，优先使用各自的服务端权限校验和命令协议。浏览器快照不作为权限依据。

## 组合与扩展

- [同一批待办的列表和看板投影](tests/source.test.ts)
- [音乐应用的歌单预览与确认](examples/playlist.ts) 和 [端到端用例](tests/playlist.test.ts)
- [移动端服务、会话断开和恢复](tests/server.test.ts)
- [Zephyr 会话事件映射](tests/zephyr.test.ts)

内部 `shared` 负责状态更新与存储，`task-core` 负责层级与检查项，`window-core` 负责窗口布局。运行 `pnpm build` 后各个包的 dist 自包含。更改共享代码后重新构建受影响的包。
