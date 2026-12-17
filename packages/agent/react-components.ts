import { reactWidget } from '../shared/react-widget.js'
import { agentWidget } from './components.js'
export type { AgentProps } from './ui.js'
export const AgentWindow = reactWidget(agentWidget('AgentWindow'))
export const SessionSidebar = reactWidget(agentWidget('SessionSidebar'))
export const MessageList = reactWidget(agentWidget('MessageList'))
export const Composer = reactWidget(agentWidget('Composer'))
export const MemoryPanel = reactWidget(agentWidget('MemoryPanel'))
