# @vhhg/kanban

可配置列、流转规则、卡片层级和检查项。使用自己的拖拽组件，将最终的目标列和插入锚点传给引擎。

```ts
import { createKanban } from '@vhhg/kanban'

const board = createKanban<{ owner: string; approved?: boolean }>({
  columns: [
    { id: 'todo', title: '待处理' },
    { id: 'doing', title: '处理中', limit: 3 },
    { id: 'done', title: '完成' },
  ],
  transitions: { todo: ['doing'], doing: ['todo', 'done'], done: [] },
  guards: {
    canMove({ card, toColumnId, reorder }) {
      if (!reorder && toColumnId === 'done' && !card.meta?.approved)
        return { allowed: false, reason: '等待验收' }
      return true
    },
  },
})
await board.ready
const card = await board.cards.create({ title: '验证登录', columnId: 'todo', meta: { owner: 'A' } })
await board.subtasks.create(card.id, { title: '检查错误提示' })
await board.checklist.add(card.id, '桌面端')
const target = { toColumnId: 'doing' }
const decision = board.previewMove({ cardId: card.id, ...target })
if (decision.allowed) await board.cards.move(card.id, target)
const columns = board.getColumns()
const lanes = board.swimlanes((item) => item.meta?.owner ?? '未指派')
```

## 行为约定

- `columns.create/update/reorder/remove`。列 ID 由应用定义。删除前先移走所有卡片，包括归档项。WIP 上限按活动的顶级卡片计算，创建、移动、恢复时都检查。
- `cards.create/get/update/move/reorder/setParent/archive/restore/remove`。归档与永久删除均作用于整条分支。恢复父卡时不会恢复原本独立归档的孩子。
- `cards.reorder(id,{beforeCardId})` 调整同级顺序。`cards.move(id,{toColumnId,beforeCardId})` 先校验再定位。省略锚点会追加到末尾，错误锚点会拒绝。用 `getCards(columnId)` 或 `getColumns()` 获取按位置排好的视图。存储数组本身不保证顺序。
- 默认没有跨列限制。提供 transitions 后，未列出的出口一律拒绝。同列重排也会调用 guard。普通移动不能充当审批，远程 API 需要再次校验工作流和执行权限。
- `subtasks.create(parentId,input)` 创建完整子卡片。默认跟随父卡。若希望子卡独立流转，同时设置 `subtaskPolicy: { followParentColumn:false, allowIndependentMove:true }`。可通过 `isCompleted` 自定义子任务进度判定。
- `checklist` 适合轻量勾选项。第二个泛型可承载业务验收状态。通过 `query({search,tags,priority,archived,includeChildren,where})` 获取筛选结果。
- 本地模式提供 `undo/redo` 和 `history()`。可以通过 `on('card:moved', fn)`、`on('*', fn)` 订阅已提交操作。订阅返回取消函数。

## 前后端共享

`/core` 导出 `previewMove`、`canMoveCard`、`moveCard`、`groupCardsByColumn`、`validateBoard`。传入同一个规则对象，让预览和服务端使用相同的判断逻辑。业务字段、权限与数据事务由宿主维护。

单机实例传入 `storage`，远程实例传入 `transport: { load, execute }`。后者的 execute 收到操作类型、requestId、expectedRevision、移动参数及 proposed 快照。服务端应验证操作、按请求 ID 去重、检查版本，并返回更新后的权威快照和递增 revision。不要直接信任浏览器提交的数据。实例对移动请求缓存最近的请求 ID，服务端仍需跨进程去重。请求失败会回滚本地乐观状态，若发生冲突可调用 `reload()`。远程撤销应由服务端执行。

## 把现有任务显示成看板

已有 Todo 数据时，用只做投影的 `createBoardView`。以下示例假设同清单的顶级任务带有 stage 字段。

```ts
import { createBoardView } from '@vhhg/kanban'
import { createTodo } from '@vhhg/todo'
const todo = createTodo<{ stage: string }>()
await todo.ready
const board = createBoardView({
  columns: ['todo', 'doing', 'done'].map((id) => ({ id, title: id })),
  source: {
    getCards: () => todo.query({ listId: 'inbox', parentId: null }),
    subscribe: todo.subscribe,
    getId: (t) => t.id,
    getTitle: (t) => t.title,
    getColumnId: (t) => t.meta?.stage ?? 'todo',
    getPosition: (t) => t.position,
    move: (id, target) =>
      todo.tasks.place(id, {
        meta: { stage: target.toColumnId },
        beforeTaskId: target.beforeCardId,
      }),
  },
})
// 使用完毕后取消外部订阅
board.dispose()
```

业务阶段与 Todo 完成状态相互独立。两个视图都可接入 `/vue` 或 `/react` 的 `useKanban(board)`。

### 多用户同步

在 transport 中实现 `subscribe(receive)` 并返回取消函数。将服务端广播的完整快照交给 receive，实例会按版本号忽略旧快照，在未完成的写入结束后再应用推送。销毁实例时调用 `board.dispose()`。后端需要为每次提交分配单调递增的 revision。

## 任务层级

默认最多三级，主任务、子任务、孙任务。主任务的深度为 0，因此 `subtaskPolicy.maxDepth` 默认为 2。设为 1 可限制到两级，设为 0 只允许主任务。同一父任务下的数量和检查项不受此限制。

新建和更换父级都会检查深度，整组移动时包括所有后代。超限会拒绝写入并返回 `max_depth`。默认配置允许读取和编辑旧版保存的更深任务，保留原有层级。显式设置 maxDepth 时也会校验初始数据和已保存的快照。

## 默认组件

KanbanBoard 接受 createKanban 创建的 board。也可单独导入 TaskDetailPopover、TaskDetailPanel、SubtaskList、SubtaskInput 和 Checklist。使用 createBoardView 投影 Todo 时，同时传 todo 与 createTask 来编辑任务并映射新卡片所在列。 从 `@vhhg/kanban/vue/components` 或 `@vhhg/kanban/react/components` 引入 KanbanBoard，同时加载下面的样式。只用无头逻辑时可省略组件和 CSS。

## 可选样式

在应用入口显式引入 `import '@vhhg/kanban/style.css'`。以下 HTML 只展示类名和状态属性，数据和事件由应用绑定。React 使用 className。可在容器上设置 `--hk-accent`、`--hk-radius`、`--hk-surface` 等变量，或用普通 CSS 覆盖 `@layer headless-kit` 中的规则。

```html
<div class="hk-kanban">
  <section class="hk-column" data-over="false">
    <header class="hk-heading">待办</header>
    <button class="hk-card" draggable="true">准备会议</button>
  </section>
</div>
```
