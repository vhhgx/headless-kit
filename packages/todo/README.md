# @vhhg/todo

无头待办引擎。默认收集箱为 `inbox`，常规任务和完整子任务共享同一套字段，检查项则保留独立的勾选状态。

```ts
import { createTodo, parseTodoDueAt } from '@vhhg/todo'
import { indexedDBStorage } from '@vhhg/todo/storage'

const todo = createTodo<{ stage: string }>({
  storage: indexedDBStorage('my-app:user-42:todo'),
  subtaskPolicy: { completeParentWhenAllDone: true, maxDepth: 2 },
  smartLists: { urgent: { priority: 'high', view: 'week' } },
})
await todo.ready
const list = await todo.lists.create({ name: '工作' })
const task = await todo.tasks.create({
  title: '提交月报',
  listId: list.id,
  priority: 'high',
  dueAt: parseTodoDueAt('2027-01-31', '18:00'),
  dueHasTime: true,
  repeat: { frequency: 'monthly' },
  meta: { stage: 'ready' },
})
const child = await todo.subtasks.create(task.id, { title: '整理数据' })
const item = await todo.checklist.add(child.id, '核对合计')
await todo.checklist.toggle(item.id)
await todo.tasks.complete(child.id)
```

## 清单和任务

- `lists.all/create/update/reorder/remove`。收集箱受保护。删除清单默认把任务移入收集箱，显式传入 `cascade` 才会删除清单中的任务。
- `tasks.create/get/update/updateMeta/move/place/reorder/setParent`。移动父任务时后代跟随。用 `place(id,{meta,status,beforeTaskId})` 在一次提交内调整同清单同级任务的业务字段、完成状态和顺序。
- `complete/reopen/toggle/abandon/trash/restore` 变更单条任务。通过策略开启父任务完成时联动子任务，或所有子任务完成时联动父任务。`remove` 永久删除该分支和检查项。
- `subtasks` 除创建与编辑外提供 `getTree/getChildren/getParent/getAncestors/getDescendants/getProgress`。进度按直接子任务计算。重复项仅从 active 转为 completed 时生成下一条，跳过已错过的周期并保留月末锚点。重新完成已经派生过下一条的任务不会重复派生。新实例保留标题、优先级、截止规则和父级，不复制备注、标签、检查项、提醒或业务扩展数据。
- `checklist.add/list/update/rename/toggle/reorder/remove/getProgress`。通过第二个泛型扩展检查项元数据。也可从 `@vhhg/todo/checklist` 导入独立的 `createChecklist()`。
- `undo()`、`redo()` 的本地历史默认保留 30 步，重新加载会清空。用 `on('task:completed', callback)` 或 `subscribe` 监听成功提交。

## 查询和时间

```ts
todo.query({
  view: 'all',
  listId: list.id,
  showCompleted: true,
  sortBy: ['pinned', 'priority', 'dueAt'],
})
todo.query({ view: 'overdue', search: '月报' })
todo.groupBy('priority', { tags: ['设计'] })
todo.smartList('urgent')
todo.count('today')
todo.calendar(Date.now(), { showCompleted: true })
todo.stats()
```

`today` 延续 Orbit 的口径，包含今天结束前到期的逾期项。`week` 和 `next7Days` 截止到本地日期加七天的日末。只显示指定日期用 `calendar`。其他视图为 inbox、all、completed、abandoned、trash。默认查询活动项，可用 `status: 'any'` 覆盖。时间视图在读取时计算，跨午夜刷新由 UI 触发。

截止时间使用运行环境的本地时区。`parseTodoDueAt` 支持 YYYY-MM-DD、今天、明天、后天，缺省时间为 09:00。重复规则支持 daily、weekly、monthly、yearly、interval、weekdays（0 表示周日）、monthDay 和 endAt。

## 提醒与旧数据

传入 `scheduler: { schedule({id,title,when}), cancel(id) }` 对接浏览器或系统提醒。按任务 ID 覆盖旧提醒。初始加载与写入后会同步，调度错误交给 onError，调用 `syncReminders()` 可重试。通知权限和后台唤醒由宿主处理。

`@vhhg/todo/orbit` 导出 `importOrbit`、`exportOrbit` 和 `orbitStorage`，可连接旧的嵌套清单。第一条清单作为收集箱，status 优先于旧 completed 标记，原 subtasks 对应 checklist。新增的层级与重复链接放在 kit 字段。旧应用对新增规则的理解有限，接入前请在副本中验证字段保留情况。

纯日期、查询和进度函数在 `/core`。框架绑定分别为 `/vue`、`/react` 的 `useTodo(todo)`。

## 任务层级

默认最多三级，主任务、子任务、孙任务。主任务的深度为 0，因此 `subtaskPolicy.maxDepth` 默认为 2。设为 1 可限制到两级，设为 0 只允许主任务。同一父任务下的数量和检查项不受此限制。

新建和更换父级都会检查深度，整组移动时包括所有后代。超限会拒绝写入并返回 `max_depth`。默认配置允许读取和编辑旧版保存的更深任务，保留原有层级。显式设置 maxDepth 时也会校验初始数据和已保存的快照。

TodoList 默认按层级展开，点击箭头折叠当前分支。每行显示直接子任务的完成数和总数，点击标题打开详情。通过 `--hk-todo-indent` 调整缩进。到达上限后仍可添加检查项。

## 默认组件

TodoList 接受 todo 实例。可分别使用 TaskDetailPopover、TaskDetailPanel、SubtaskList、SubtaskInput 或 Checklist，传入 todo 和 taskId。 从 `@vhhg/todo/vue/components` 或 `@vhhg/todo/react/components` 引入 TodoList，同时加载下面的样式。只用无头逻辑时可省略组件和 CSS。

## 可选样式

在应用入口显式引入 `import '@vhhg/todo/style.css'`。以下 HTML 只展示类名和状态属性，数据和事件由应用绑定。React 使用 className。可在容器上设置 `--hk-accent`、`--hk-radius`、`--hk-surface` 等变量，或用普通 CSS 覆盖 `@layer headless-kit` 中的规则。

```html
<ul class="hk-todo">
  <li class="hk-row" data-completed="false">
    <input type="checkbox" aria-label="完成任务" />
    <span class="hk-title">准备会议</span>
  </li>
</ul>
```
