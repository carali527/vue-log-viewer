import { ref } from 'vue'
import { excessOver, type BufferCap } from '@/core/logBuffer'
import type { LogLine } from '@/core/logLine'
import { SectionTracker } from '@/core/sections'
import type { LogStore } from './logStore'

/**
 * `reactivity=deep`（直覺寫法）：所有行都放在深層響應式陣列裡。
 * 每個行物件被讀取時會包成 Proxy，每次 push 都經過依賴追蹤。
 * 這是多數人第一次會寫出的樣子，保留下來當作比較基準。
 */
export function useLogLines(cap: BufferCap | null = null): LogStore {
  const lines = ref<LogLine[]>([])
  const dropped = ref(0)
  const sections = new SectionTracker()

  return {
    get lines() {
      return lines.value
    },
    sections,
    // 響應式陣列自己會追蹤變動。
    version: 0,
    get length() {
      return lines.value.length
    },
    get dropped() {
      return dropped.value
    },
    append(batch) {
      sections.push(batch)
      for (const line of batch) lines.value.push(line)
      const excess = excessOver(lines.value.length, cap)
      if (excess > 0) {
        lines.value.splice(0, excess)
        dropped.value += excess
      }
      sections.prune(dropped.value)
    },
    clear() {
      lines.value = []
      dropped.value = 0
      sections.clear()
    },
  }
}
