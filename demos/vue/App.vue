<script setup lang="ts">
import mark from '../shared/mark.svg'
import framework from '../shared/vue.svg'
import { computed, ref, onUnmounted } from 'vue'
import { useTodo } from '@vhhg/todo/vue'
import { useKanban } from '@vhhg/kanban/vue'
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
} from 'lucide-vue-next'
import { todo, board } from './kit'
import { dueLabel, roots, stageOf, stages, themes, type Task } from '../shared/workspace'
import Assistant from './Assistant.vue'
import Editor from './Editor.vue'
import Guide from './Guide.vue'

const { tasks } = useTodo(todo)
const { columns } = useKanban(board)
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
const edit = ref<{ task?: Task; stage: string }>()
const over = ref('')
async function drop(event: DragEvent, toColumnId: string, beforeCardId?: string) {
  over.value = ''
  const id = event.dataTransfer?.getData('application/x-hk-task')
  if (id && id !== beforeCardId && rows.value.some((t) => t.id === id))
    await board.cards.move(id, { toColumnId, beforeCardId })
}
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
          <button class="primary" @click="edit = { stage: 'todo' }"><Plus />新建任务</button>
        </nav>
        <div v-if="tab === 'board'" class="hk-kanban">
          <section
            v-for="col in columns"
            :key="col.id"
            class="hk-column"
            :data-stage="col.id"
            :data-over="over === col.id"
            @dragover.prevent="over = col.id"
            @drop.prevent="drop($event, col.id)"
          >
            <div class="hk-heading">
              <i class="status"><Check v-if="col.id === 'done'" /></i>{{ col.title
              }}<b>{{ col.cards.length }}</b>
              <button :aria-label="'添加到' + col.title" @click="edit = { stage: col.id }">
                <Plus />
              </button>
            </div>
            <button
              v-for="card in col.cards"
              :key="card.id"
              class="hk-card"
              draggable="true"
              @dragstart="$event.dataTransfer?.setData('application/x-hk-task', card.id)"
              @dragend="over = ''"
              @drop.stop.prevent="drop($event, col.id, card.id)"
              @click="edit = { task: card.meta, stage: col.id }"
            >
              <span v-if="card.meta?.meta?.cover" class="cover" :data-cover="card.meta.meta.cover" />
              <span class="card-head"
                ><span v-if="card.meta?.tags[0]" class="tag" :data-tag="card.meta.tags[0]">{{
                  card.meta.tags[0]
                }}</span
                ><Ellipsis
              /></span>
              <strong>{{ card.title }}</strong>
              <span v-if="card.meta" class="details">
                <span v-if="card.meta.dueAt"><CalendarDays />{{ dueLabel(card.meta) }}</span>
                <span v-if="todo.subtasks.getProgress(card.id).total"
                  ><ListChecks />{{ todo.subtasks.getProgress(card.id).completed }}/{{
                    todo.subtasks.getProgress(card.id).total
                  }}</span
                >
                <b v-if="card.meta.meta?.owner" :data-owner="card.meta.meta.owner">{{
                  card.meta.meta.owner
                }}</b>
              </span>
            </button>
            <button class="add" @click="edit = { stage: col.id }"><Plus />添加任务</button>
          </section>
        </div>
        <ul v-if="tab === 'list'" class="hk-todo">
          <li v-for="t in rows" :key="t.id" class="hk-row" :data-completed="t.status === 'completed'">
            <input
              type="checkbox"
              :aria-label="t.title"
              :checked="t.status === 'completed'"
              @change="todo.tasks.toggle(t.id)"
            />
            <button class="hk-title" @click="edit = { task: t, stage: stageOf(t) }">
              {{ t.title }}
            </button>
            <span class="date">{{ dueLabel(t) }}</span>
            <select
              aria-label="任务状态"
              :value="stageOf(t)"
              @change="
                board.cards.move(t.id, { toColumnId: ($event.target as HTMLSelectElement).value })
              "
            >
              <option v-for="s in stages" :key="s.id" :value="s.id">{{ s.title }}</option>
            </select>
            <button :aria-label="'编辑' + t.title" @click="edit = { task: t, stage: stageOf(t) }">
              <ChevronRight />
            </button>
          </li>
          <li v-if="!rows.length" class="hk-row">还没有任务，点击上方新建任务。</li>
        </ul>
      </main>
      <Assistant />
    </div>
    <Editor v-if="edit" v-bind="edit" @close="edit = undefined" />
    <Guide v-if="guideOpen" @close="guideOpen = false" />
  </div>
</template>
