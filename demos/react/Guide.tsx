import { useEffect, useRef, useState } from 'react'
import { Copy, X } from 'lucide-react'
import { guide } from '../shared/guide'
const sections = guide('react')
export default function Guide({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [current, setCurrent] = useState(0)
  const [copyText, setCopyText] = useState('复制')
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  async function copy() {
    try {
      await navigator.clipboard.writeText(sections[current].code)
      setCopyText('已复制')
    } catch {
      setCopyText('请手动复制')
    }
  }
  return (
    <dialog ref={dialog} className="guide" aria-label="React 接入代码" onClose={onClose}>
      <header>
        <h2>React 19 接入代码</h2>
        <button aria-label="关闭" onClick={() => dialog.current?.close()}>
          <X />
        </button>
      </header>
      <nav>
        {sections.map((s, i) => (
          <button
            key={s.name}
            aria-pressed={current === i}
            onClick={() => {
              setCurrent(i)
              setCopyText('复制')
            }}
          >
            {s.name}
          </button>
        ))}
      </nav>
      <p>{sections[current].hint}</p>
      <div className="snippet">
        <button onClick={copy}>
          <Copy />
          {copyText}
        </button>
        <pre key={current}>
          <code>{sections[current].code}</code>
        </pre>
      </div>
    </dialog>
  )
}
