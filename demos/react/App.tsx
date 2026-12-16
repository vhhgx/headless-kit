import { useEffect, useState, type DragEvent } from 'react'
import { useTodo } from '@vhhg/todo/react'
import { useKanban } from '@vhhg/kanban/react'
import {
  CalendarDays,
  Check,
  ChevronRight,
  CodeXml,
  Columns3,
  Headphones,
  ListChecks,
  Plus,
  Sparkles,
  Ellipsis,
} from 'lucide-react'
import { todo, board } from './kit'
import { dueLabel, roots, stageOf, stages, themes, type Task } from '../shared/workspace'
import mark from '../shared/mark.svg'
import framework from '../shared/react.svg'
import Assistant from './Assistant'
import Editor from './Editor'
import Guide from './Guide'

export default function App() {
  const { tasks } = useTodo(todo)
  const { columns } = useKanban(board)
  const rows = roots(tasks)
  const completed = rows.filter((t) => t.status === 'completed').length
  const [theme, setTheme] = useState(() => Number(localStorage.getItem('theme')) || 0)
  const [tab, setTab] = useState('board')
  const [guideOpen, setGuideOpen] = useState(false)
  const [edit, setEdit] = useState<{ task?: Task; stage: string }>()
  const [over, setOver] = useState('')
  useEffect(() => {
    const desktop = matchMedia('(min-width:1071px)')
    function resize() {
      if (desktop.matches) setTab((old) => (old === 'chat' ? 'board' : old))
    }
    desktop.addEventListener('change', resize)
    return () => desktop.removeEventListener('change', resize)
  }, [])
  async function drop(event: DragEvent, toColumnId: string, beforeCardId?: string) {
    event.preventDefault()
    event.stopPropagation()
    setOver('')
    const id = event.dataTransfer.getData('application/x-hk-task')
    if (id && id !== beforeCardId && rows.some((t) => t.id === id))
      await board.cards.move(id, { toColumnId, beforeCardId })
  }
  return (
    <div className="demo" data-theme={theme} data-view={tab}>
      <header className="top">
        <strong>
          <img src={mark} alt="" />
          Headless Kit
        </strong>
        <span className="framework">
          <img src={framework} alt="" />
          React 19
        </span>
        <div className="swatches" aria-label="主题色">
          {themes.map((name, i) => (
            <button
              key={name}
              data-theme={i}
              aria-label={name}
              title={name}
              aria-pressed={theme === i}
              onClick={() => {
                setTheme(i)
                localStorage.setItem('theme', String(i))
              }}
            >
              {theme === i && <Check />}
            </button>
          ))}
        </div>
        <button className="code secondary" onClick={() => setGuideOpen(true)} aria-label="接入代码">
          <CodeXml />
          <span>接入代码</span>
        </button>
      </header>
      <div className="layout">
        <main>
          <div className="project">
            <span className="project-icon">
              <Headphones />
            </span>
            <h1>声屿音乐</h1>
            <small>v2.0</small>
            <span className="progress">
              <i style={{ ['--fill' as string]: (completed / (rows.length || 1)) * 100 + '%' }} />
              {completed} / {rows.length} 已完成
            </span>
          </div>
          <nav>
            <button aria-pressed={tab === 'board'} onClick={() => setTab('board')}>
              <Columns3 />
              看板
            </button>
            <button aria-pressed={tab === 'list'} onClick={() => setTab('list')}>
              <ListChecks />
              待办
            </button>
            <button className="mobile" aria-pressed={tab === 'chat'} onClick={() => setTab('chat')}>
              <Sparkles />
              助手
            </button>
            <button className="primary" onClick={() => setEdit({ stage: 'todo' })}>
              <Plus />
              新建任务
            </button>
          </nav>
          {tab === 'board' && (
            <div className="hk-kanban">
              {columns.map((col) => (
                <section
                  key={col.id}
                  className="hk-column"
                  data-stage={col.id}
                  data-over={over === col.id}
                  onDragOver={(e) => {
                    e.preventDefault()
                    setOver(col.id)
                  }}
                  onDrop={(e) => drop(e, col.id)}
                >
                  <div className="hk-heading">
                    <i className="status">{col.id === 'done' && <Check />}</i>
                    {col.title}
                    <b>{col.cards.length}</b>
                    <button
                      aria-label={'添加到' + col.title}
                      onClick={() => setEdit({ stage: col.id })}
                    >
                      <Plus />
                    </button>
                  </div>
                  {col.cards.map((card) => {
                    const task = card.meta!
                    const progress = todo.subtasks.getProgress(card.id)
                    return (
                      <button
                        key={card.id}
                        className="hk-card"
                        draggable
                        onDragStart={(e) => e.dataTransfer.setData('application/x-hk-task', card.id)}
                        onDragEnd={() => setOver('')}
                        onDrop={(e) => drop(e, col.id, card.id)}
                        onClick={() => setEdit({ task, stage: col.id })}
                      >
                        {task.meta?.cover && <span className="cover" data-cover={task.meta.cover} />}
                        <span className="card-head">
                          {task.tags[0] && (
                            <span className="tag" data-tag={task.tags[0]}>
                              {task.tags[0]}
                            </span>
                          )}
                          <Ellipsis />
                        </span>
                        <strong>{card.title}</strong>
                        <span className="details">
                          {task.dueAt !== undefined && (
                            <span>
                              <CalendarDays />
                              {dueLabel(task)}
                            </span>
                          )}
                          {progress.total > 0 && (
                            <span>
                              <ListChecks />
                              {progress.completed}/{progress.total}
                            </span>
                          )}
                          {task.meta?.owner && <b data-owner={task.meta.owner}>{task.meta.owner}</b>}
                        </span>
                      </button>
                    )
                  })}
                  <button className="add" onClick={() => setEdit({ stage: col.id })}>
                    <Plus />
                    添加任务
                  </button>
                </section>
              ))}
            </div>
          )}
          {tab === 'list' && (
            <ul className="hk-todo">
              {rows.map((t) => (
                <li key={t.id} className="hk-row" data-completed={t.status === 'completed'}>
                  <input
                    type="checkbox"
                    aria-label={t.title}
                    checked={t.status === 'completed'}
                    onChange={() => todo.tasks.toggle(t.id)}
                  />
                  <button className="hk-title" onClick={() => setEdit({ task: t, stage: stageOf(t) })}>
                    {t.title}
                  </button>
                  <span className="date">{dueLabel(t)}</span>
                  <select
                    aria-label="任务状态"
                    value={stageOf(t)}
                    onChange={(e) => board.cards.move(t.id, { toColumnId: e.target.value })}
                  >
                    {stages.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title}
                      </option>
                    ))}
                  </select>
                  <button
                    aria-label={'编辑' + t.title}
                    onClick={() => setEdit({ task: t, stage: stageOf(t) })}
                  >
                    <ChevronRight />
                  </button>
                </li>
              ))}
              {!rows.length && <li className="hk-row">还没有任务，点击上方新建任务。</li>}
            </ul>
          )}
        </main>
        <Assistant />
      </div>
      {edit && <Editor {...edit} onClose={() => setEdit(undefined)} />}
      {guideOpen && <Guide onClose={() => setGuideOpen(false)} />}
    </div>
  )
}
