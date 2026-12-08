<script setup lang="ts">
import { computed, onScopeDispose, ref, useTemplateRef, watch } from 'vue'
import { formatCount } from '@/core/format'
import { LOG_LEVELS } from '@/core/logLine'
import type { JumpStatus } from '@/core/seqSearch'
import { useFilterStore } from '@/stores/filter'

/** 打字時等多久才真的篩選。 */
const SEARCH_DEBOUNCE_MS = 200

const props = defineProps<{
  /** 篩選後的行數。 */
  shown: number
  /** buffer 裡的總行數。 */
  total: number
  following: boolean
  /** 錯誤導覽的狀態。 */
  errors: JumpStatus
  /** 搜尋結果導覽的狀態。沒有關鍵字時不顯示。 */
  results: JumpStatus
  /** 區段數。大於 0 時顯示「全部展開」「全部收合」。 */
  sections?: number
}>()

const emit = defineEmits<{
  nextError: []
  previousError: []
  nextResult: []
  previousResult: []
  expandAll: []
  collapseAll: []
  help: []
}>()

const filter = useFilterStore()
const input = ref(filter.query)
const searchBox = useTemplateRef<HTMLInputElement>('search')

let timer: ReturnType<typeof setTimeout> | undefined
watch(input, (value) => {
  clearTimeout(timer)
  timer = setTimeout(() => filter.setQuery(value), SEARCH_DEBOUNCE_MS)
})
// 條件從別處改變時（例如之後的快捷鍵），讓輸入框跟上。
watch(
  () => filter.query,
  (value) => {
    if (value !== input.value) input.value = value
  },
)
onScopeDispose(() => clearTimeout(timer))

const errorText = computed(() => {
  const { count, position } = props.errors
  if (count === 0) return '沒有錯誤'
  if (position === 0) return `${formatCount(count)} 個錯誤`
  return `第 ${formatCount(position)} / ${formatCount(count)} 個錯誤`
})

const resultText = computed(() => {
  const { count, position } = props.results
  if (count === 0) return '沒有符合的行'
  if (position === 0) return `${formatCount(count)} 個結果`
  return `第 ${formatCount(position)} / ${formatCount(count)} 個`
})

/** `/`：聚焦搜尋框，並選取原本的文字。 */
function focusSearch(): void {
  searchBox.value?.focus()
  searchBox.value?.select()
}

/** Esc：焦點在搜尋框裡時清除關鍵字並離開。回傳是否處理了。 */
function leaveSearch(): boolean {
  const box = searchBox.value
  if (box === null || document.activeElement !== box) return false
  clearTimeout(timer)
  input.value = ''
  filter.setQuery('')
  box.blur()
  return true
}

defineExpose({ focusSearch, leaveSearch })
</script>

<template>
  <div class="toolbar">
    <div class="levels" role="group" aria-label="等級篩選">
      <button
        v-for="level in LOG_LEVELS"
        :key="level"
        type="button"
        class="chip"
        :class="[level.toLowerCase(), { off: !filter.levels.includes(level) }]"
        :aria-pressed="filter.levels.includes(level)"
        :data-test="`level-${level}`"
        @click="filter.toggleLevel(level)"
      >
        {{ level }}
      </button>
    </div>

    <label class="search">
      <span class="visually-hidden">搜尋</span>
      <input
        ref="search"
        v-model="input"
        type="search"
        placeholder="搜尋"
        spellcheck="false"
        autocomplete="off"
        title="搜尋（/）"
        data-test="search"
      />
    </label>

    <div v-if="filter.query !== ''" class="jumps" role="group" aria-label="搜尋結果">
      <button
        type="button"
        class="jump"
        data-test="prev-result"
        :disabled="!results.canPrevious"
        title="上一個搜尋結果（Shift+N）"
        @click="emit('previousResult')"
      >
        上一個結果
      </button>
      <button
        type="button"
        class="jump"
        data-test="next-result"
        :disabled="!results.canNext"
        title="下一個搜尋結果（n）"
        @click="emit('nextResult')"
      >
        下一個結果
      </button>
      <span class="jump-count" data-test="result-count">{{ resultText }}</span>
    </div>

    <span class="spacer"></span>

    <div v-if="(sections ?? 0) > 0" class="jumps" role="group" aria-label="區段">
      <button
        type="button"
        class="jump"
        data-test="expand-all"
        title="展開所有區段"
        @click="emit('expandAll')"
      >
        全部展開
      </button>
      <button
        type="button"
        class="jump"
        data-test="collapse-all"
        title="收合所有已結束的區段（進行中的區段仍然展開）"
        @click="emit('collapseAll')"
      >
        全部收合
      </button>
    </div>

    <div class="jumps" role="group" aria-label="錯誤">
      <button
        type="button"
        class="jump"
        data-test="prev-error"
        :disabled="!errors.canPrevious"
        title="上一個錯誤（Shift+E）"
        @click="emit('previousError')"
      >
        上一個錯誤
      </button>
      <button
        type="button"
        class="jump"
        data-test="next-error"
        :disabled="!errors.canNext"
        title="下一個錯誤（e）"
        @click="emit('nextError')"
      >
        下一個錯誤
      </button>
      <span class="jump-count" data-test="error-count">{{ errorText }}</span>
    </div>

    <span class="counter" data-test="line-count">
      <template v-if="filter.active">
        <b>{{ formatCount(shown) }}</b> / {{ formatCount(total) }} 行
      </template>
      <template v-else
        ><b>{{ formatCount(total) }}</b> 行</template
      >
    </span>
    <span class="pill" :class="following ? 'following' : 'paused'" data-test="follow-status">
      {{ following ? '跟隨中' : '已暫停自動捲動' }}
    </span>
    <button
      type="button"
      class="help"
      data-test="help"
      title="快捷鍵（?）"
      aria-label="快捷鍵說明"
      @click="emit('help')"
    >
      ?
    </button>
  </div>
</template>

<style scoped>
.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-height: 44px;
  flex-shrink: 0;
  padding: 6px 12px;
  border-bottom: 1px solid var(--border);
  background: var(--surface);
}

.levels {
  display: flex;
  gap: 6px;
}

.chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 26px;
  padding: 0 8px;
  border: 1px solid var(--border-strong);
  border-radius: 6px;
  background: var(--surface-raised);
  color: var(--text);
  font: 600 11px/16px var(--font-mono);
  cursor: pointer;
}

.chip::before {
  content: '';
  width: 6px;
  height: 6px;
  border-radius: 50%;
}

.chip.error::before {
  background: var(--danger);
}

.chip.warn::before {
  background: var(--warning);
}

.chip.info::before {
  background: var(--text-muted);
}

.chip.debug::before {
  background: var(--text-subtle);
}

.chip.off {
  border-color: var(--border);
  background: transparent;
  color: var(--text-subtle);
}

.chip.off::before {
  background: transparent;
  box-shadow: inset 0 0 0 1.5px var(--text-subtle);
}

.search {
  flex: 1;
  max-width: 360px;
  min-width: 160px;
  margin-left: 8px;
}

.search input {
  width: 100%;
  height: 30px;
  padding: 0 10px;
  border: 1px solid var(--border-strong);
  border-radius: 6px;
  background: var(--input);
  color: var(--text);
  font: 400 12.5px/16px var(--font-mono);
}

.search input::placeholder {
  color: var(--text-subtle);
}

.jumps {
  display: flex;
  align-items: center;
  gap: 6px;
}

.jump {
  height: 26px;
  padding: 0 8px;
  border: 1px solid var(--border-strong);
  border-radius: 6px;
  background: var(--surface-raised);
  color: var(--text);
  font: 500 12px/16px var(--font-ui);
  white-space: nowrap;
  cursor: pointer;
}

.jump:disabled {
  border-color: var(--border);
  background: transparent;
  color: var(--text-subtle);
  cursor: default;
}

.jump-count {
  color: var(--text-muted);
  font: 500 12px/16px var(--font-mono);
  white-space: nowrap;
}

.spacer {
  flex: 1;
}

.counter {
  color: var(--text-muted);
  font: 500 12px/16px var(--font-mono);
  white-space: nowrap;
}

.counter b {
  color: var(--text);
  font-weight: 500;
}

.pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 24px;
  padding: 0 8px;
  border: 1px solid var(--border-strong);
  border-radius: 12px;
  color: var(--text-muted);
  font: 600 12px/16px var(--font-ui);
  white-space: nowrap;
}

.pill::before {
  content: '';
  width: 6px;
  height: 6px;
  border-radius: 50%;
}

.pill.following::before {
  background: var(--accent);
}

.pill.paused::before {
  background: var(--warning);
}

.help {
  width: 26px;
  height: 26px;
  padding: 0;
  border: 1px solid var(--border-strong);
  border-radius: 6px;
  background: var(--surface-raised);
  color: var(--text-muted);
  font: 600 12px/16px var(--font-mono);
  cursor: pointer;
}

.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
</style>
