import { vueWidget } from '../shared/vue-widget.js'
import { agentWidget } from './components.js'
export type { AgentProps } from './ui.js'
export const AgentWindow = vueWidget(agentWidget('AgentWindow'))
export const SessionSidebar = vueWidget(agentWidget('SessionSidebar'))
export const MessageList = vueWidget(agentWidget('MessageList'))
export const Composer = vueWidget(agentWidget('Composer'))
export const MemoryPanel = vueWidget(agentWidget('MemoryPanel'))
