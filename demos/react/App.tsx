import { useEffect, useState } from 'react'
import { useTodo } from '@vhhg/todo/react'
import { KanbanBoard, TaskDetailPopover } from '@vhhg/kanban/react/components'
import { TodoList } from '@vhhg/todo/react/components'
import { Check, CodeXml, Columns3, Headphones, ListChecks, Plus, Sparkles } from 'lucide-react'
import { todo, board, createTask } from './kit'
import { cover, roots, themes } from '../shared/workspace'
import mark from '../shared/mark.svg'
import framework from '../shared/react.svg'
import Assistant from './Assistant'
import Guide from './Guide'

export default function App() {
  const { tasks } = useTodo(todo)
  const rows = roots(tasks)
  const completed = rows.filter((t) => t.status === 'completed').length
  const [theme, setTheme] = useState(() => Number(localStorage.getItem('theme')) || 0)
  const [tab, setTab] = useState('board')
  const [guideOpen, setGuideOpen] = useState(false)
  const [creating, setCreating] = useState(false)
  useEffect(() => {
    const desktop = matchMedia('(min-width:1071px)')
    function resize() {
      if (desktop.matches) setTab((old) => (old === 'chat' ? 'board' : old))
    }
    desktop.addEventListener('change', resize)
    return () => desktop.removeEventListener('change', resize)
  }, [])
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
            <button className="primary" onClick={() => setCreating(true)}>
              <Plus />
              新建任务
            </button>
          </nav>
          {tab === 'board' && (
            <KanbanBoard
              board={board}
              todo={todo}
              createTask={createTask}
              projectName="声屿音乐"
              cardCover={({ task }) =>
                cover(task) && <span className="cover" data-cover={cover(task)} />
              }
            />
          )}
          {tab === 'list' && (
            <TodoList todo={todo} board={board} createTask={createTask} projectName="声屿音乐" />
          )}
        </main>
        <Assistant />
      </div>
      {creating && (
        <TaskDetailPopover
          todo={todo}
          board={board}
          createTask={createTask}
          projectName="声屿音乐"
          onClose={() => setCreating(false)}
        />
      )}
      {guideOpen && <Guide onClose={() => setGuideOpen(false)} />}
    </div>
  )
}
