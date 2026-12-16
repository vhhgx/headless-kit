<script setup lang="ts">
import { ref, watchPostEffect } from 'vue'
import { useAgent } from '@vhhg/agent/vue'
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
} from 'lucide-vue-next'
import { agent } from './kit'
import { prompts, draftStatus, outcomes } from '../shared/workspace'
const { messages, running, drafts, send, stop, activeSession } = useAgent(agent)
const thread = ref<HTMLElement>()
const input = ref('')
const picker = ref<HTMLInputElement>()
const file = ref<File>()
const error = ref('')
watchPostEffect(() => {
  if (messages.value.length && thread.value) thread.value.scrollTop = thread.value.scrollHeight
})
async function submit(prompt?: string) {
  const text = prompt ?? input.value.trim()
  const attachment = prompt ? undefined : file.value
  if (running.value || (!text && !attachment)) return
  error.value = ''
  if (!prompt) {
    input.value = ''
    file.value = undefined
  }
  try {
    await send({ text, files: attachment ? [attachment] : [] })
  } catch (e) {
    if (e instanceof Error && e.name === 'AbortError') return
    error.value = '发送失败，请检查输入和附件（文本文件，最多 8 KB）。'
    if (!prompt && !input.value) input.value = text
  }
}
async function clear() {
  if (activeSession.value && confirm('清空本地会话？已创建的任务会保留。')) {
    await agent.sessions.clear(activeSession.value.id)
    error.value = ''
  }
}
function onEnter(event: KeyboardEvent) {
  if (!event.isComposing) {
    event.preventDefault()
    submit()
  }
}
function attach() {
  file.value = picker.value?.files?.[0]
  if (picker.value) picker.value.value = ''
}
</script>
<template>
  <aside class="hk-agent">
    <header>
      <Sparkles />任务助手<span class="local">本地模拟</span
      ><button
        aria-label="清空会话"
        title="清空会话"
        :disabled="running || !messages.length"
        @click="clear"
      >
        <RotateCcw />
      </button>
    </header>
    <div class="hk-thread" ref="thread" role="log">
      <div v-if="!messages.length" class="welcome">
        <svg viewBox="0 0 120 120" class="orb" aria-hidden="true">
          <ellipse
            v-for="n in 46"
            :key="n"
            cx="60"
            cy="52"
            rx="46"
            ry="28"
            :transform="'rotate(' + n * 5 + ' 60 60)'"
          />
        </svg>
        <h2>今天想做点什么？</h2>
        <p>我可以帮你查看项目进度，<br />或把新的想法记为待办。</p>
        <button
          v-for="(prompt, i) in prompts"
          :key="prompt"
          :disabled="running"
          @click="submit(prompt)"
        >
          <component :is="[ChartNoAxesColumn, CircleDashed, CirclePlus][i]" />{{ prompt
          }}<ArrowUpRight />
        </button>
      </div>
      <div class="hk-message" v-for="msg in messages" :key="msg.id" :data-role="msg.role">
        <template v-for="(p, i) in msg.parts" :key="i">
          <span v-if="p.type === 'text'">{{ p.text }}</span>
          <div v-if="p.type === 'attachment'">附件 · {{ p.file.name }}</div>
          <section v-if="p.type === 'action-preview'" class="proposal">
            <strong>{{ p.data }}</strong>
            <template v-if="draftStatus(drafts, p.actionId, p.version) === 'draft'">
              <button
                class="primary"
                :disabled="running"
                @click="agent.actions.confirm(p.actionId, p.version)"
              >
                确认创建
              </button>
              <button :disabled="running" @click="agent.actions.cancel(p.actionId, p.version)">
                取消
              </button>
            </template>
            <span v-else>{{ outcomes[draftStatus(drafts, p.actionId, p.version)] }}</span>
          </section>
        </template>
        <small v-if="msg.status === 'stopped'"> 已停止</small>
      </div>
    </div>
    <div v-if="error" role="alert">{{ error }}</div>
    <form class="hk-composer" @submit.prevent="submit()">
      <button v-if="file" type="button" class="file" @click="file = undefined">
        {{ file.name }}<X />
      </button>
      <textarea
        rows="2"
        v-model="input"
        aria-label="消息"
        placeholder="输入消息，或让助手创建任务…"
        @keydown.enter.exact="onEnter"
      ></textarea>
      <div>
        <input ref="picker" type="file" hidden accept=".txt,.md,.csv,.json" @change="attach" />
        <button
          type="button"
          aria-label="添加附件"
          title="添加文本附件（最多 8 KB）"
          @click="picker?.click()"
        >
          <Paperclip />
        </button>
        <button v-if="running" type="button" class="hk-send" aria-label="停止" @click="stop()">
          <Square />
        </button>
        <button v-else class="hk-send" aria-label="发送" :disabled="!input.trim() && !file">
          <ArrowUp />
        </button>
      </div>
    </form>
  </aside>
</template>
