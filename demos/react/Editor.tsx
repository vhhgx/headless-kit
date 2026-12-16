import { useRef, useState, useEffect, type FormEvent } from 'react'
import { X, Trash2, Plus } from 'lucide-react'
import { useTodo } from '@vhhg/todo/react'
import { todo } from './kit'
import { tags, stages, fields, dateField, type Task } from '../shared/workspace'

export default function Editor({
  task,
  stage,
  onClose,
}: {
  task?: Task
  stage: string
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  const [title, setTitle] = useState(task?.title ?? '')
  const [tag, setTag] = useState(task?.tags[0] ?? '')
  const [stageId, setStage] = useState(stage)
  const [date, setDate] = useState(dateField(task))
  const { tasks } = useTodo(todo)
  const children = tasks.filter((t) => t.parentId === task?.id)
  const [child, setChild] = useState('')
  async function addChild(e: FormEvent) {
    e.preventDefault()
    if (task && child.trim()) {
      await todo.subtasks.create(task.id, { title: child })
      setChild('')
    }
  }
  async function save(e: FormEvent) {
    e.preventDefault()
    if (!title.trim()) return
    const data = fields(title, stageId, tag, date, task)
    if (task) await todo.tasks.update(task.id, data)
    else await todo.tasks.create(data)
    dialog.current?.close()
  }
  async function remove() {
    if (task && confirm('删除任务及其子任务？')) {
      await todo.tasks.remove(task.id)
      dialog.current?.close()
    }
  }
  return (
    <dialog ref={dialog} aria-labelledby="edit-heading" onClose={onClose}>
      <header>
        <h2 id="edit-heading">{task ? '编辑任务' : '新建任务'}</h2>
        <button aria-label="关闭" onClick={() => dialog.current?.close()}>
          <X />
        </button>
      </header>
      <form className="editor" id="edit" onSubmit={save}>
        <label>
          任务名称
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            maxLength={120}
            placeholder="要完成什么？"
            autoFocus
          />
        </label>
        <div className="pair">
          <label>
            状态
            <select value={stageId} onChange={(e) => setStage(e.target.value)}>
              {stages.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
          </label>
          <label>
            标签
            <select value={tag} onChange={(e) => setTag(e.target.value)}>
              <option value="">无标签</option>
              {tags.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
        </div>
        <label>
          截止日期
          <input value={date} onChange={(e) => setDate(e.target.value)} type="date" />
        </label>
      </form>
      {task && (
        <section className="children">
          <b>子任务 · 即时保存</b>
          {children.map((t) => (
            <label key={t.id}>
              <input
                type="checkbox"
                checked={t.status === 'completed'}
                onChange={() => todo.tasks.toggle(t.id)}
              />
              {t.title}
            </label>
          ))}
          <form onSubmit={addChild}>
            <input
              value={child}
              onChange={(e) => setChild(e.target.value)}
              placeholder="添加子任务"
              maxLength={120}
            />
            <button aria-label="添加子任务" disabled={!child.trim()}>
              <Plus />
            </button>
          </form>
        </section>
      )}
      <footer>
        {task && (
          <button className="danger" onClick={remove}>
            <Trash2 />
            删除
          </button>
        )}
        <button className="primary" form="edit" disabled={!title.trim()}>
          {task ? '保存修改' : '创建任务'}
        </button>
      </footer>
    </dialog>
  )
}
