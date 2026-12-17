import { AgentWindow } from '@vhhg/agent/react/components'
import { ChartNoAxesColumn, CircleDashed, CirclePlus, ArrowUpRight } from 'lucide-react'
import { agent } from './kit'
import { prompts } from '../shared/workspace'
export default function Assistant() {
  return (
    <AgentWindow
      agent={agent}
      title="任务助手"
      badge="本地模拟"
      placeholder="输入消息，或让助手创建任务…"
      accept=".txt,.md,.csv,.json"
      confirmLabel="确认创建"
      successLabel="已创建任务"
      welcome={({ submit, running }) => (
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
    />
  )
}
