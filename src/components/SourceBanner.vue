<script setup lang="ts">
import { computed } from 'vue'
import type { SseStatus } from '@/sources/sseSource'

const props = defineProps<{
  /** SSE 連線的狀態。null 或連線正常時不顯示。 */
  status: SseStatus | null
}>()

const message = computed<string | null>(() => {
  const status = props.status
  if (status === null) return null
  if (status.state === 'connecting') {
    return status.attempt === 0
      ? '正在連線到本機的 SSE 伺服器…'
      : `正在進行第 ${status.attempt} 次重連…`
  }
  if (status.state === 'retrying') {
    return `連線中斷。${status.delayMs / 1000} 秒後進行第 ${status.attempt} 次重連。`
  }
  if (status.state === 'released') {
    return '分頁在背景超過 30 秒，已釋放連線。回到前景時會從中斷的地方續傳。'
  }
  if (status.state === 'ended') return '伺服器已送出結束訊號，串流到此為止。'
  // open 與 paused 不顯示。
  return null
})
</script>

<template>
  <div v-if="message" class="banner" role="status" data-test="source-banner">{{ message }}</div>
</template>

<style scoped>
.banner {
  padding: 10px 16px;
  border-bottom: 1px solid var(--border);
  border-left: 3px solid var(--warning);
  background: var(--surface);
}
</style>
