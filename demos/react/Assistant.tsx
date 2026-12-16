import { useEffect, useRef, useState } from 'react'
import { useAgent } from '@vhhg/agent/react'
import {
  Sparkles,
  RotateCcw,
  ChartNoAxesColumn,
  CircleDashed,
  CirclePlus,
  ArrowUpRight,
  ArrowUp,
  Paperclip,
  X,
  Square,
} from 'lucide-react'
import { agent } from './kit'
import { prompts, draftStatus, outcomes } from '../shared/workspace'

export default function Assistant() {
  const { messages, running, drafts, send, stop, activeSession } = useAgent(agent)
  const thread = useRef<HTMLDivElement>(null)
  const [input, setInput] = useState('')
  const picker = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File>()
  const [error, setError] = useState('')
  useEffect(() => {
    if (messages.length && thread.current) thread.current.scrollTop = thread.current.scrollHeight
  }, [messages])
  async function submit(prompt?: string) {
    const text = prompt ?? input.trim()
    const attachment = prompt ? undefined : file
    if (running || (!text && !attachment)) return
    setError('')
    if (!prompt) {
      setInput('')
      setFile(undefined)
    }
    try {
      await send({ text, files: attachment ? [attachment] : [] })
    } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') return
      setError('发送失败，请检查输入和附件（文本文件，最多 8 KB）。')
      if (!prompt) setInput((value) => value || text)
    }
  }
  async function clear() {
    if (activeSession && confirm('清空本地会话？已创建的任务会保留。')) {
      await agent.sessions.clear(activeSession.id)
      setError('')
    }
  }
  return (
    <aside className="hk-agent">
      <header>
        <Sparkles />
        任务助手<span className="local">本地模拟</span>
        <button
          aria-label="清空会话"
          title="清空会话"
          disabled={running || !messages.length}
          onClick={clear}
        >
          <RotateCcw />
        </button>
      </header>
      <div className="hk-thread" ref={thread} role="log">
        {!messages.length && (
          <div className="welcome">
            <svg viewBox="0 0 120 120" className="orb" aria-hidden="true">
              {Array.from({ length: 46 }, (_, i) => (
                <ellipse
                  key={i}
                  cx="60"
                  cy="52"
                  rx="46"
                  ry="28"
                  transform={'rotate(' + (i + 1) * 5 + ' 60 60)'}
                />
              ))}
            </svg>
            <h2>今天想做点什么？</h2>
            <p>
              我可以帮你查看项目进度，
              <br />
              或把新的想法记为待办。
            </p>
            {prompts.map((prompt, i) => {
              const Icon = [ChartNoAxesColumn, CircleDashed, CirclePlus][i]
              return (
                <button key={prompt} disabled={running} onClick={() => submit(prompt)}>
                  <Icon />
                  {prompt}
                  <ArrowUpRight />
                </button>
              )
            })}
          </div>
        )}
        {messages.map((msg) => (
          <div className="hk-message" key={msg.id} data-role={msg.role}>
            {msg.parts.map((p, i) => {
              if (p.type === 'text') return <span key={i}>{p.text}</span>
              if (p.type === 'attachment') return <div key={i}>附件 · {p.file.name}</div>
              if (p.type !== 'action-preview') return null
              const status = draftStatus(drafts, p.actionId, p.version)
              return (
                <section key={i} className="proposal">
                  <strong>{String(p.data)}</strong>
                  {status === 'draft' ? (
                    <>
                      <button
                        className="primary"
                        disabled={running}
                        onClick={() => agent.actions.confirm(p.actionId, p.version)}
                      >
                        确认创建
                      </button>
                      <button
                        disabled={running}
                        onClick={() => agent.actions.cancel(p.actionId, p.version)}
                      >
                        取消
                      </button>
                    </>
                  ) : (
                    <span>{outcomes[status]}</span>
                  )}
                </section>
              )
            })}
            {msg.status === 'stopped' && <small> 已停止</small>}
          </div>
        ))}
      </div>
      {error && <div role="alert">{error}</div>}
      <form
        className="hk-composer"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        {file && (
          <button type="button" className="file" onClick={() => setFile(undefined)}>
            {file.name}
            <X />
          </button>
        )}
        <textarea
          rows={2}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          aria-label="消息"
          placeholder="输入消息，或让助手创建任务…"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              submit()
            }
          }}
        />
        <div>
          <input
            ref={picker}
            type="file"
            hidden
            accept=".txt,.md,.csv,.json"
            onChange={(e) => {
              setFile(e.target.files?.[0])
              e.target.value = ''
            }}
          />
          <button
            type="button"
            aria-label="添加附件"
            title="添加文本附件（最多 8 KB）"
            onClick={() => picker.current?.click()}
          >
            <Paperclip />
          </button>
          {running ? (
            <button type="button" className="hk-send" aria-label="停止" onClick={() => stop()}>
              <Square />
            </button>
          ) : (
            <button className="hk-send" aria-label="发送" disabled={!input.trim() && !file}>
              <ArrowUp />
            </button>
          )}
        </div>
      </form>
    </aside>
  )
}
