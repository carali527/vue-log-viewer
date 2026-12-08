import { shallowRef } from 'vue'
import type { VisibleLines } from '@/composables/useVisibleLines'
import type { LogLine } from '@/core/logLine'

/**
 * 測試用：把一般陣列包成 LogView 要的 VisibleLines。陣列原地修改後呼叫 `changed()`，
 * 就像 store 在寫入後遞增版本號。
 */
export function liveLines(lines: LogLine[] = []) {
  const revision = shallowRef(0)
  const visible: VisibleLines = {
    get length() {
      void revision.value
      return lines.length
    },
    at: (index) => lines[index],
    // 沒有截斷，所以絕對位置就是陣列裡的索引。
    positionAt: (index) => (index < lines.length ? index : undefined),
  }
  return { lines, visible, changed: () => revision.value++ }
}
