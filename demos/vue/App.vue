<script setup lang="ts">
import mark from '../shared/mark.svg'
import framework from '../shared/vue.svg'
import { computed, ref, onUnmounted } from 'vue'
import { useTodo } from '@vhhg/todo/vue'
import { KanbanBoard, TaskDetailPopover } from '@vhhg/kanban/vue/components'
import { TodoList } from '@vhhg/todo/vue/components'
import { Check, CodeXml, Columns3, Headphones, ListChecks, Plus, Sparkles } from 'lucide-vue-next'
import { todo, board, createTask } from './kit'
import { cover, roots, themes } from '../shared/workspace'
import Assistant from './Assistant.vue'
import Guide from './Guide.vue'

const { tasks } = useTodo(todo)
const rows = computed(() => roots(tasks.value))
const completed = computed(() => rows.value.filter((t) => t.status === 'completed').length)
const theme = ref(Number(localStorage.getItem('theme')) || 0)
function choose(i: number) {
  theme.value = i
  localStorage.setItem('theme', String(i))
}
const tab = ref('board')
const desktop = matchMedia('(min-width:1071px)')
function resize() {
  if (desktop.matches && tab.value === 'chat') tab.value = 'board'
}
desktop.addEventListener('change', resize)
onUnmounted(() => desktop.removeEventListener('change', resize))
const guideOpen = ref(false)
const creating = ref(false)
</script>
<template>
  <div class="demo" :data-theme="theme" :data-view="tab">
    <header class="top">
      <strong><img :src="mark" alt="" />Headless Kit</strong>
      <span class="framework"><img :src="framework" alt="" />Vue 3</span>
      <div class="swatches" aria-label="主题色">
        <button
          v-for="(name, i) in themes"
          :key="name"
          :data-theme="i"
          :aria-label="name"
          :title="name"
          :aria-pressed="theme === i"
          @click="choose(i)"
        >
          <Check v-if="theme === i" />
        </button>
      </div>
      <button class="code secondary" @click="guideOpen = true" aria-label="接入代码">
        <CodeXml /><span>接入代码</span>
      </button>
    </header>
    <div class="layout">
      <main>
        <div class="project">
          <span class="project-icon"><Headphones /></span>
          <h1>声屿音乐</h1>
          <small>v2.0</small>
          <span class="progress"
            ><i :style="{ '--fill': (completed / (rows.length || 1)) * 100 + '%' }" />{{ completed }} /
            {{ rows.length }} 已完成</span
          >
        </div>
        <nav>
          <button :aria-pressed="tab === 'board'" @click="tab = 'board'"><Columns3 />看板</button>
          <button :aria-pressed="tab === 'list'" @click="tab = 'list'"><ListChecks />待办</button>
          <button class="mobile" :aria-pressed="tab === 'chat'" @click="tab = 'chat'">
            <Sparkles />助手
          </button>
          <button class="primary" @click="creating = true"><Plus />新建任务</button>
        </nav>
        <KanbanBoard
          v-if="tab === 'board'"
          :board="board"
          :todo="todo"
          :create-task="createTask"
          project-name="声屿音乐"
        >
          <template #card-cover="{ task }"
            ><span v-if="cover(task)" class="cover" :data-cover="cover(task)"
          /></template>
        </KanbanBoard>
        <TodoList
          v-if="tab === 'list'"
          :todo="todo"
          :board="board"
          :create-task="createTask"
          project-name="声屿音乐"
        />
      </main>
      <Assistant />
    </div>
    <TaskDetailPopover
      v-if="creating"
      :todo="todo"
      :board="board"
      :create-task="createTask"
      project-name="声屿音乐"
      @close="creating = false"
    />
    <Guide v-if="guideOpen" @close="guideOpen = false" />
  </div>
</template>
