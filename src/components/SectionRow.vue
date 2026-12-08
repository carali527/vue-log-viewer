<script setup lang="ts">
import { computed } from 'vue'
import { formatCount, formatDuration } from '@/core/format'
import type { SectionHeader } from '@/core/sectionRows'

const props = defineProps<{ header: SectionHeader }>()

const emit = defineEmits<{ toggle: [] }>()

/** 進行中的區段永遠展開，不能收合。 */
const toggleable = computed(() => !props.header.open)
</script>

<template>
  <div
    class="section-row"
    :class="{ error: header.hasError, open: header.open }"
    data-test="section-row"
  >
    <button
      type="button"
      class="toggle"
      :aria-expanded="header.expanded"
      :disabled="!toggleable"
      :title="
        toggleable ? (header.expanded ? '收合這個區段' : '展開這個區段') : '進行中的區段不能收合'
      "
      data-test="section-toggle"
      @click="emit('toggle')"
    >
      <span class="chevron" aria-hidden="true">{{ header.expanded ? '▾' : '▸' }}</span>
      <span class="name">{{ header.name }}</span>
    </button>
    <span class="meta">
      <span class="count" data-test="section-count">{{ formatCount(header.lines) }} 行</span>
      <span class="duration" data-test="section-duration">{{
        formatDuration(header.durationMs)
      }}</span>
      <span v-if="header.hasError" class="badge error" data-test="section-error">含錯誤</span>
      <span v-if="header.open" class="badge" data-test="section-open">進行中</span>
      <span v-if="header.truncated" class="badge" data-test="section-truncated"
        >較早的部分已截斷</span
      >
      <span v-if="header.matches !== null" class="badge match" data-test="section-matches"
        >符合 {{ formatCount(header.matches) }} 行</span
      >
    </span>
  </div>
</template>

<style scoped>
/* 位置由父層的 inline transform 決定（虛擬列表），這裡只負責外觀。高度與一般列相同。 */
.section-row {
  display: flex;
  align-items: center;
  gap: 12px;
  height: var(--row-height);
  padding: 0 16px 0 0;
  border-left: 2px solid var(--border-strong);
  background: var(--surface);
  font: 500 12.5px/20px var(--font-mono);
  color: var(--text);
  white-space: nowrap;
}

.section-row.error {
  border-left-color: var(--danger);
}

.section-row.open {
  border-left-color: var(--accent);
}

.toggle {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  height: 100%;
  padding: 0 0 0 12px;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  cursor: pointer;
}

.toggle:disabled {
  cursor: default;
}

.chevron {
  color: var(--text-muted);
}

.name {
  overflow: hidden;
  text-overflow: ellipsis;
}

.meta {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  color: var(--text-muted);
  font: 500 11px/20px var(--font-ui);
}

.meta .count,
.meta .duration {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
}

.badge {
  padding: 0 6px;
  border: 1px solid var(--border-strong);
  border-radius: 4px;
  color: var(--text-muted);
}

.badge.error {
  border-color: var(--danger);
  color: var(--danger);
}

.badge.match {
  color: var(--text);
}
</style>
