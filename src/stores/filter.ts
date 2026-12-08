import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import { createMatcher, readCriteria, writeCriteria, type FilterCriteria } from '@/core/logFilter'
import { LOG_LEVELS, type LogLevel } from '@/core/logLine'

// 和產生器參數一樣延後寫入網址，避免打字時每個字都呼叫 replaceState。
const URL_WRITE_DELAY_MS = 250

/** 等級篩選與關鍵字。唯一的來源是這裡，同步寫進網址。 */
export const useFilterStore = defineStore('filter', () => {
  const initial = readCriteria(new URLSearchParams(location.search))
  const levels = ref<LogLevel[]>([...initial.levels])
  const query = ref(initial.query)

  const criteria = computed<FilterCriteria>(() => ({ levels: levels.value, query: query.value }))
  const matcher = computed(() => createMatcher(criteria.value))
  const active = computed(() => levels.value.length < LOG_LEVELS.length || query.value !== '')

  function toggleLevel(level: LogLevel): void {
    levels.value = levels.value.includes(level)
      ? levels.value.filter((shown) => shown !== level)
      : LOG_LEVELS.filter((shown) => shown === level || levels.value.includes(shown))
  }

  function setQuery(next: string): void {
    query.value = next
  }

  /** 清除等級與關鍵字，回到全部顯示。 */
  function reset(): void {
    levels.value = [...LOG_LEVELS]
    query.value = ''
  }

  let urlTimer: ReturnType<typeof setTimeout> | undefined
  watch(criteria, (next) => {
    clearTimeout(urlTimer)
    urlTimer = setTimeout(() => {
      const url = new URL(location.href)
      writeCriteria(url.searchParams, next)
      history.replaceState(history.state, '', url)
    }, URL_WRITE_DELAY_MS)
  })

  return { levels, query, criteria, matcher, active, toggleLevel, setQuery, reset }
})
