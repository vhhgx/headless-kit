<script setup lang="ts">
import { AgentWindow } from '@vhhg/agent/vue/components'
import { ChartNoAxesColumn, CircleDashed, CirclePlus, ArrowUpRight } from 'lucide-vue-next'
import { agent } from './kit'
import { prompts } from '../shared/workspace'
</script>
<template>
  <AgentWindow
    :agent="agent"
    title="任务助手"
    badge="本地模拟"
    placeholder="输入消息，或让助手创建任务…"
    accept=".txt,.md,.csv,.json"
    confirm-label="确认创建"
    success-label="已创建任务"
  >
    <template #welcome="{ submit, running }"
      ><div class="welcome">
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
    </template>
  </AgentWindow>
</template>
