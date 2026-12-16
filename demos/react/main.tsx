import { createRoot } from 'react-dom/client'
import '@vhhg/todo/style.css'
import '@vhhg/kanban/style.css'
import '@vhhg/agent/style.css'
import '../shared/page.css'
import App from './App'
createRoot(document.getElementById('app')!).render(<App />)
