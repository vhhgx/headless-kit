import {
  button,
  icon,
  type Widget,
  type ElementFactory,
  type FieldEvent,
  type Redraw,
} from '../shared/widget.js'
import {
  taskSource,
  dateInput,
  detailLayout,
  type TaskRow,
  type TaskOptions,
  type Placement,
  type TaskSource,
  type Fields,
  type BoardSource,
  type TodoSource,
} from './index.js'

type DetailSlot = (context: {
  task?: TaskRow
  fields: Fields
  setFields: (patch: Partial<Fields>) => void
  save: () => Promise<void>
  close: () => void
}) => unknown
export interface TaskProps extends TaskOptions {
  taskId?: string
  columnId?: string
  anchor?: HTMLElement | null
  placement?: Placement
  projectName?: string
  onClose?: () => void
  onOpenTask?: (task: TaskRow, anchor: HTMLElement) => void
  onError?: (error: unknown) => void
  cardCover?: (context: { card: TaskRow; task: TaskRow }) => unknown
  cardFooter?: (context: { card: TaskRow; task: TaskRow }) => unknown
  description?: DetailSlot
  detailSidebar?: DetailSlot
  detailFooter?: DetailSlot
  afterSubtasks?: DetailSlot
}
const props: (keyof TaskProps)[] = [
  'todo',
  'board',
  'createTask',
  'taskId',
  'columnId',
  'anchor',
  'placement',
  'projectName',
  'onClose',
  'onOpenTask',
  'onError',
  'cardCover',
  'cardFooter',
  'description',
  'detailSidebar',
  'detailFooter',
  'afterSubtasks',
]
function layer(task?: TaskRow, anchor?: HTMLElement | null, columnId?: string) {
  return {
    id: task?.id,
    anchor,
    columnId,
    expanded: false,
    dirty: {} as Partial<Fields>,
    child: '',
    check: '',
    rename: new Map<string, string>(),
    busy: false,
  }
}
type Layer = ReturnType<typeof layer>
type Mode =
  | 'KanbanBoard'
  | 'TodoList'
  | 'TaskDetailPopover'
  | 'TaskDetailPanel'
  | 'SubtaskList'
  | 'SubtaskInput'
  | 'Checklist'
function init(p: TaskProps) {
  return {
    closed: false,
    collapsed: new Set<string>(),
    root: p.taskId,
    stack: [] as Layer[],
    over: '',
    error: '',
  }
}
type State = ReturnType<typeof init>
type KeyEvent = KeyboardEvent & { currentTarget: HTMLInputElement; nativeEvent?: KeyboardEvent }
function render(mode: Mode, h: ElementFactory, p: TaskProps, s: State, refresh: Redraw) {
  const model = taskSource(p)
  const standalone = mode !== 'KanbanBoard' && mode !== 'TodoList'
  if (standalone && (!s.stack.length || p.taskId !== s.root)) {
    s.closed = false
    s.root = p.taskId
    s.stack = [layer(p.taskId ? model.byId.get(p.taskId) : undefined, p.anchor, p.columnId)]
    s.stack[0].id = p.taskId
  }
  if (s.closed) return null
  async function run(fn: () => Promise<unknown>) {
    s.error = ''
    try {
      await fn()
    } catch (error) {
      s.error = error instanceof Error ? error.message : String(error)
      p.onError?.(error)
    } finally {
      refresh()
    }
  }
  function open(anchor: HTMLElement, task?: TaskRow, columnId?: string) {
    if (task && p.onOpenTask) return p.onOpenTask(task, anchor)
    s.stack.push(layer(task, anchor, columnId))
    s.error = ''
    refresh()
  }
  function close(i: number) {
    const item = s.stack[i]
    if (!item) return
    s.error = ''
    if (i === 0 && standalone) {
      if (mode === 'TaskDetailPopover') s.closed = true
      else s.stack[0] = layer(p.taskId ? model.byId.get(p.taskId) : undefined, p.anchor, p.columnId)
      p.onClose?.()
    } else s.stack.splice(i)
    refresh()
    queueMicrotask(() => item.anchor?.isConnected && item.anchor.focus({ preventScroll: true }))
  }
  const message = () => (s.error ? h('div', { 'data-part': 'error', role: 'alert' }, s.error) : null)
  function lines(l: Layer, t: TaskRow, check: boolean) {
    const { owner, todo, ops } = model
    if (!owner || !ops) return null
    const kind = check ? 'check' : 'child'
    const name = check ? '检查项' : '子任务'
    const rows = check ? owner.checklist.list(t.id) : model.children(t.id)
    const done = rows.filter((row) =>
      'completed' in row ? row.completed : row.status === 'completed',
    ).length
    const canCheck = check || !!todo
    const add = async (e: Event) => {
      e.preventDefault()
      const input = (e.currentTarget as HTMLFormElement).querySelector('input')!
      const title = l[kind].trim()
      if (!title || l.busy) return
      l.busy = true
      await run(async () => {
        if (check) await owner.checklist.add(t.id, title)
        else await owner.subtasks.create(t.id, { title })
        if (l[kind].trim() === title) l[kind] = ''
      })
      l.busy = false
      input.focus()
      refresh()
    }
    const inputRow =
      !check && !model.canAddChild(t)
        ? h(
            'p',
            { 'data-part': 'depth-limit' },
            '任务最多 ' + (model.maxDepth + 1) + ' 级，可继续添加检查项',
          )
        : h(
            'form',
            {
              key: 'new-' + kind,
              className: 'hk-line hk-new',
              'data-part': check ? 'checklist-input' : 'subtask-input',
              onSubmit: add,
            },
            icon(h, 'plus'),
            h('input', {
              type: 'text',
              placeholder: '添加' + name + '，按回车继续',
              'aria-label': '输入' + name,
              value: l[kind],
              onInput: (e: FieldEvent) => {
                l[kind] = e.currentTarget.value
                refresh()
              },
              onKeyDown: (e: KeyEvent) => {
                if ((e.nativeEvent ?? e).isComposing) return
                if (e.key === 'Escape' && l[kind]) {
                  e.preventDefault()
                  l[kind] = ''
                  refresh()
                }
              },
            }),
            h(
              'button',
              { type: 'submit', 'aria-label': '添加' + name, disabled: !l[kind].trim() || l.busy },
              icon(h, 'check'),
            ),
          )
    if (mode === 'SubtaskInput' && t.id === p.taskId) return inputRow
    return h(
      'section',
      { 'data-part': check ? 'checklist' : 'subtasks', className: 'hk-lines' },
      h(
        'div',
        { className: 'hk-lines-heading' },
        icon(h, check ? 'list' : 'branch'),
        name,
        h('small', null, canCheck ? done + ' / ' + rows.length : String(rows.length)),
      ),
      rows.map((row) => {
        const id = row.id
        const key = kind + id
        const completed = 'completed' in row ? row.completed : row.status === 'completed'
        function commit() {
          const text = l.rename.get(key)?.trim()
          l.rename.delete(key)
          if (text && text !== row.title)
            void run(() =>
              check ? owner!.checklist.rename(id, text) : ops!.update(id, { title: text }),
            )
          refresh()
        }
        return h(
          'div',
          {
            key,
            'data-part': check ? 'checklist-row' : 'subtask-row',
            'data-completed': !!completed,
            className: 'hk-line',
          },
          canCheck
            ? h('input', {
                type: 'checkbox',
                'aria-label': row.title,
                checked: !!completed,
                onChange: () =>
                  run(() => (check ? owner.checklist.toggle(id) : todo!.tasks.toggle(id))),
              })
            : icon(h, 'branch'),
          h('input', {
            type: 'text',
            'aria-label': '编辑' + name + ' ' + row.title,
            value: l.rename.get(key) ?? row.title,
            onInput: (e: FieldEvent) => {
              l.rename.set(key, e.currentTarget.value)
              refresh()
            },
            onBlur: commit,
            onKeyDown: (e: KeyEvent) => {
              if ((e.nativeEvent ?? e).isComposing) return
              if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                l.rename.delete(key)
                e.currentTarget.blur()
              }
              if (e.key === 'Enter') {
                e.preventDefault()
                e.currentTarget.blur()
              }
            },
          }),
          button(
            h,
            '删除' + name + ' ' + row.title,
            'trash',
            () => {
              if (confirm('删除「' + row.title + '」？'))
                void run(() => (check ? owner.checklist.remove(id) : ops.remove(id)))
            },
            { className: 'hk-remove' },
          ),
          !check &&
            button(h, '打开子任务 ' + row.title, 'next', (e) =>
              open(e.currentTarget as HTMLElement, model.byId.get(id)),
            ),
        )
      }),
      inputRow,
    )
  }
  function detail(l: Layer, i: number) {
    const task = l.id ? model.byId.get(l.id) : undefined
    if (l.id && !task) return null
    if (i === 0 && task && (mode === 'Checklist' || mode === 'SubtaskList' || mode === 'SubtaskInput'))
      return h('div', { className: 'hk-inline' }, lines(l, task, mode === 'Checklist'), message())
    const parents = task ? model.parentsOf(task) : []
    const context = parents.length ? parents.map((t) => t.title).join(' / ') : (p.projectName ?? '任务')
    const inline = i === 0 && mode === 'TaskDetailPanel'
    const value = { title: '', ...task, ...l.dirty }
    const stage = l.columnId ?? (task ? model.stageOf(task) : model.stages()[0]?.id)
    const options = model.stages(task)

    const save = async () => {
      if (!value.title.trim() || l.busy) return
      l.busy = true
      await run(async () => {
        if (task) {
          if (l.columnId && stage !== model.stageOf(task)) await model.move(task.id, stage)
          if (Object.keys(l.dirty).length) await model.ops!.update(task.id, l.dirty)
        } else await model.create({ ...l.dirty, title: value.title }, stage)
        close(i)
      })
      l.busy = false
      refresh()
    }
    const set = (patch: Partial<Fields>) => {
      Object.assign(l.dirty, patch)
      refresh()
    }
    const slot = { task, close: () => close(i), save, setFields: set, fields: value }
    const sidebar = h(
      'aside',
      { 'data-part': 'detail-sidebar' },
      options.length > 0 &&
        h(
          'label',
          null,
          icon(h, 'list'),
          '状态',
          stageSelect(h, options, stage, (to) => {
            l.columnId = to
            refresh()
          }),
        ),
      h(
        'label',
        null,
        icon(h, 'flag'),
        '优先级',
        h(
          'select',
          {
            value: value.priority ?? 'none',
            onChange: (e: FieldEvent) => set({ priority: e.currentTarget.value as Fields['priority'] }),
          },
          Object.entries({ none: '无', high: '高', medium: '中', low: '低' }).map(([key, label]) =>
            h('option', { key, value: key }, label),
          ),
        ),
      ),
      h(
        'label',
        null,
        icon(h, 'calendar'),
        '截止日期',
        h('input', {
          type: 'date',
          value: dateInput(value.dueAt),
          onInput: (e: FieldEvent) =>
            set({
              dueAt: e.currentTarget.value
                ? new Date(e.currentTarget.value + 'T12:00').getTime()
                : undefined,
            }),
        }),
      ),
      h(
        'label',
        null,
        icon(h, 'tag'),
        '标签',
        h('input', {
          value: value.tags?.join(',') ?? '',
          placeholder: '用逗号分隔',
          onInput: (e: FieldEvent) => set({ tags: e.currentTarget.value.split(/[,，]/) }),
        }),
      ),
    )
    const anchor = i === 0 && standalone ? p.anchor : l.anchor
    const layout = detailLayout({
      width: typeof window === 'undefined' ? 1024 : window.innerWidth,
      height: typeof window === 'undefined' ? 800 : window.innerHeight,
      depth: i,
      expanded: l.expanded,
      anchor: anchor?.isConnected ? anchor.getBoundingClientRect() : undefined,
      placement: p.placement,
    })
    const style = inline
      ? {}
      : {
          '--hk-room':
            (layout.mode === 'left'
              ? layout.left + layout.width - 12
              : typeof window === 'undefined'
                ? layout.width
                : window.innerWidth - layout.left - 12) + 'px',
          '--hk-fit': layout.width + 'px',
          '--hk-h': layout.maxHeight + 'px',
          '--hk-x': layout.left + 'px',
          '--hk-y': ('top' in layout ? layout.top : 0) + 'px',
        }
    return h(
      inline ? 'div' : 'dialog',
      {
        key: 'layer' + i,
        className: 'hk-detail',
        style,
        'data-part': 'detail',
        'data-depth': i,
        'data-mode': inline ? 'inline' : layout.mode,
        'aria-label': task ? '任务详情' : '新建任务',
        ...(!inline && {
          ref: (el: HTMLDialogElement | null) => {
            if (el && !el.open)
              queueMicrotask(() => {
                if (!el.isConnected || el.open) return
                el.showModal()
                if (!task) el.querySelector<HTMLInputElement>('[data-part=task-title]')?.focus()
              })
          },
          onCancel: (e: Event) => {
            e.preventDefault()
            close(i)
          },
          onClick: (e: MouseEvent) => {
            if (e.target !== e.currentTarget) return
            const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
            if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
              close(i)
          },
        }),
      },
      h(
        'header',
        { 'data-part': 'detail-header' },
        icon(h, 'list'),
        h('span', { title: context, 'data-part': 'task-path' }, context),
        icon(h, 'next'),
        h(
          'strong',
          null,
          task?.parentId ? '第 ' + (parents.length + 1) + ' 级任务' : task ? '任务详情' : '新建任务',
        ),
        !inline &&
          layout.mode !== 'sheet' &&
          button(h, l.expanded ? '还原' : '展开', l.expanded ? 'shrink' : 'expand', () => {
            l.expanded = !l.expanded
            refresh()
          }),
        (!inline || p.onClose) && button(h, '关闭', 'close', () => close(i)),
      ),
      h(
        'div',
        { 'data-part': 'detail-layout' },
        h(
          'div',
          { 'data-part': 'detail-main' },
          h('input', {
            'data-part': 'task-title',
            'aria-label': '任务名称',
            value: value.title,
            placeholder: '要完成什么？',
            onInput: (e: FieldEvent) => set({ title: e.currentTarget.value }),
            onKeyDown: (e: KeyEvent) => {
              if (e.key === 'Enter' && !(e.nativeEvent ?? e).isComposing) void save()
            },
          }),
          p.description
            ? p.description(slot)
            : h('textarea', {
                'data-part': 'description',
                'aria-label': '任务描述',
                rows: 3,
                value: value.description ?? '',
                placeholder: '添加任务描述…',
                onInput: (e: FieldEvent) => set({ description: e.currentTarget.value }),
              }),
          task && lines(l, task, false),
          task && lines(l, task, true),
          p.afterSubtasks?.(slot),
        ),
        p.detailSidebar
          ? h('aside', { 'data-part': 'detail-sidebar' }, p.detailSidebar(slot))
          : sidebar,
      ),
      s.stack.length === i + 1 && message(),
      h(
        'footer',
        { 'data-part': 'detail-footer' },
        p.detailFooter
          ? p.detailFooter(slot)
          : [
              task &&
                button(h, '删除', 'trash', () => {
                  if (confirm('删除任务及其子任务？'))
                    void run(async () => {
                      await model.ops!.remove(task.id)
                      close(i)
                    })
                }),
              task && h('small', null, '子任务与检查项即时保存'),
              h(
                'button',
                {
                  type: 'button',
                  className: 'hk-primary',
                  disabled: l.busy || !value.title.trim(),
                  onClick: save,
                },
                task ? '保存修改' : '创建任务',
              ),
            ],
      ),
    )
  }
  const content =
    mode === 'KanbanBoard'
      ? boardView(h, p, model, s, open, run, refresh)
      : mode === 'TodoList'
        ? listView(h, model, open, run, s.collapsed, refresh)
        : null
  return h(
    'div',
    { className: 'hk-widget' },
    content,
    !s.stack.length && message(),
    s.stack.map(detail),
  )
}
function stageSelect(
  h: ElementFactory,
  stages: { id: string; title: string }[],
  value: string,
  onChange: (s: string) => void,
) {
  return h(
    'select',
    { 'aria-label': '任务状态', value, onChange: (e: FieldEvent) => onChange(e.currentTarget.value) },
    stages.map((c) => h('option', { key: c.id, value: c.id }, c.title)),
  )
}
type Open = (anchor: HTMLElement, task?: TaskRow, columnId?: string) => void
type Run = (fn: () => Promise<unknown>) => Promise<void>
function listView(
  h: ElementFactory,
  m: TaskSource,
  open: Open,
  run: Run,
  collapsed: Set<string>,
  refresh: Redraw,
) {
  const rows: unknown[] = []
  function append(t: TaskRow, depth: number) {
    const children = m.children(t.id)
    const expanded = !collapsed.has(t.id)
    const done = children.filter((child) => child.status === 'completed').length
    function toggle() {
      if (expanded) collapsed.add(t.id)
      else collapsed.delete(t.id)
      refresh()
    }
    rows.push(
      h(
        'li',
        {
          key: t.id,
          className: 'hk-row',
          'data-part': 'todo-row',
          'data-depth': depth,
          'data-completed': t.status === 'completed',
          style: { '--hk-depth': depth },
        },
        children.length
          ? button(h, (expanded ? '收起' : '展开') + '子任务 ' + t.title, 'next', toggle, {
              'data-part': 'disclosure',
              'aria-expanded': String(expanded),
            })
          : h('span', { 'data-part': 'branch', 'aria-hidden': true }),
        h('input', {
          type: 'checkbox',
          checked: t.status === 'completed',
          'aria-label': t.title,
          onChange: () => run(() => m.todo!.tasks.toggle(t.id)),
        }),
        h(
          'button',
          {
            type: 'button',
            className: 'hk-title',
            onClick: (e: MouseEvent) => open(e.currentTarget as HTMLElement, t),
          },
          t.title,
        ),
        children.length > 0 &&
          h(
            'span',
            {
              'data-part': 'subtask-progress',
              title: '已完成 ' + done + ' / ' + children.length + ' 个直接子任务',
            },
            icon(h, 'list'),
            done + '/' + children.length,
          ),
        t.dueAt !== undefined && h('span', { className: 'date' }, dateInput(t.dueAt).slice(5)),
        !depth &&
          m.columns &&
          stageSelect(h, m.columns, m.stageOf(t), (id) => run(() => m.move(t.id, id))),
        button(h, '编辑' + t.title, 'next', (e) => open(e.currentTarget as HTMLElement, t), {
          'data-part': 'edit-task',
        }),
      ),
    )
    if (expanded) for (const child of children) append(child, depth + 1)
  }
  for (const task of m.rows) append(task, 0)
  return h(
    'ul',
    { className: 'hk-todo' },
    rows,
    h(
      'li',
      { className: 'hk-row' },
      h(
        'button',
        {
          type: 'button',
          className: 'add',
          onClick: (e: MouseEvent) => open(e.currentTarget as HTMLElement),
        },
        icon(h, 'plus'),
        '添加任务',
      ),
    ),
  )
}
function boardView(
  h: ElementFactory,
  p: TaskProps,
  m: TaskSource,
  s: State,
  open: Open,
  run: Run,
  refresh: Redraw,
) {
  function drop(e: DragEvent, to: string, before?: string) {
    e.preventDefault()
    e.stopPropagation()
    s.over = ''
    refresh()
    const id = e.dataTransfer?.getData('application/x-hk-task')
    if (id && id !== before && m.byId.has(id)) void run(() => m.move(id, to, before))
  }
  return h(
    'div',
    { className: 'hk-kanban' },
    m.columns?.map((col) => {
      const add = (e: MouseEvent) => open(e.currentTarget as HTMLElement, undefined, col.id)
      return h(
        'section',
        {
          key: col.id,
          className: 'hk-column',
          'data-stage': col.id,
          'data-over': s.over === col.id,
          onDragOver: (e: DragEvent) => {
            e.preventDefault()
            if (s.over !== col.id) {
              s.over = col.id
              refresh()
            }
          },
          onDrop: (e: DragEvent) => drop(e, col.id),
        },
        h(
          'div',
          { className: 'hk-heading' },
          h('i', { className: 'status' }, col.id === 'done' && icon(h, 'check')),
          col.title,
          h('b', null, col.cards.length),
          m.owner && button(h, '添加到' + col.title, 'plus', add),
        ),
        col.cards.map((card) => {
          const task = m.byId.get(card.id) ?? card
          const children = m.children(task.id)
          const ctx = { task, card }
          const owner = (task.meta as { owner?: unknown } | undefined)?.owner
          return h(
            'button',
            {
              key: card.id,
              type: 'button',
              className: 'hk-card',
              draggable: true,
              onDragStart: (e: DragEvent) => e.dataTransfer?.setData('application/x-hk-task', card.id),
              onDragEnd: () => {
                s.over = ''
                refresh()
              },
              onDrop: (e: DragEvent) => drop(e, col.id, card.id),
              onClick: (e: MouseEvent) => {
                if (m.owner || p.onOpenTask) open(e.currentTarget as HTMLElement, task)
              },
            },
            p.cardCover?.(ctx),
            h(
              'span',
              { className: 'card-head' },
              task.tags.map((tag) => h('span', { className: 'tag', key: tag, 'data-tag': tag }, tag)),
              icon(h, 'dots'),
            ),
            h('strong', null, task.title),
            p.cardFooter
              ? p.cardFooter(ctx)
              : h(
                  'span',
                  { className: 'details' },
                  task.dueAt !== undefined &&
                    h(
                      'span',
                      null,
                      icon(h, 'calendar'),
                      new Date(task.dueAt).toLocaleDateString('zh-CN', {
                        month: 'short',
                        day: 'numeric',
                      }),
                    ),
                  children.length > 0 &&
                    h(
                      'span',
                      null,
                      icon(h, 'list'),
                      (m.todo ? children.filter((t) => t.status === 'completed').length + '/' : '') +
                        children.length,
                    ),
                  typeof owner === 'string' && h('b', { 'data-owner': owner }, owner),
                ),
          )
        }),
        m.owner &&
          h('button', { type: 'button', className: 'add', onClick: add }, icon(h, 'plus'), '添加任务'),
      )
    }),
  )
}
export function taskWidget<P extends TaskProps>(mode: Mode): Widget<P, State> {
  return {
    name: mode,
    props,
    init,
    sources: (p) => [p.todo, p.board],
    render: (h, p, s, r) => render(mode, h, p, s, r),
  }
}
export type ListProps = TaskProps & { todo: TodoSource }
export type BoardProps = TaskProps & { board: BoardSource }
