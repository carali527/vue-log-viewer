import { markRaw, shallowRef } from 'vue'
import { LogBuffer, type BufferCap } from '@/core/logBuffer'
import { SectionTracker } from '@/core/sections'
import type { LogStore } from './logStore'

/**
 * `reactivity=shallow`：行存在原地修改的一般 LogBuffer 裡。
 * Vue 只追蹤一個每次寫入後遞增的版本號，不必把幾十萬個行物件包成 Proxy。
 */
export function useLogBuffer(cap: BufferCap | null = null): LogStore {
  const buffer = new LogBuffer(cap)
  const sections = new SectionTracker()
  // 陣列會當成 prop 傳給元件；確保它永遠不會被轉成響應式 Proxy。
  const lines = markRaw(buffer.lines)
  const version = shallowRef(0)

  return {
    lines,
    sections,
    get version() {
      return version.value
    },
    get length() {
      // 讀取版本號，讓 `length` 也是響應式的。
      void version.value
      return buffer.length
    },
    get dropped() {
      void version.value
      return buffer.dropped
    },
    append(batch) {
      sections.push(batch)
      buffer.append(batch)
      sections.prune(buffer.dropped)
      version.value++
    },
    clear() {
      buffer.clear()
      sections.clear()
      version.value++
    },
  }
}
