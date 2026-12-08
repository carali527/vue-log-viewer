import { onScopeDispose, ref } from 'vue'
import { Batcher, type BatchScheduler } from '@/core/batcher'
import type { LogLine } from '@/core/logLine'
import { GUARD_LIMIT, type Strategies } from '@/strategies'
import type { LogStore } from './logStore'

const browserScheduler: BatchScheduler = {
  requestFrame: (callback) => requestAnimationFrame(callback),
  cancelFrame: (handle) => cancelAnimationFrame(handle),
  setTimer: (callback, ms) => window.setTimeout(callback, ms),
  clearTimer: (handle) => window.clearTimeout(handle),
}

export interface UseLogWriterOptions {
  store: LogStore
  write: Strategies['write']
  /** 在 GUARD_LIMIT 行時停止。 */
  guard: boolean
  onWrite: (count: number) => void
  onGuardTrip: () => void
}

/**
 * 從來源接收批次並寫入 store。
 *
 * - `write=each`（直覺寫法）：每一行到達就寫入，worker 的每則訊息各自觸發一次更新。
 *   主執行緒落後、訊息排隊時，它們會一則接一則地渲染。
 * - `write=batched`：行先在 Batcher 裡等待，在下一個動畫幀寫入（或 250 ms 後、
 *   或累積到 10,000 行時），不論到了幾則訊息，每幀最多更新一次。
 */
export function useLogWriter(options: UseLogWriterOptions) {
  const { store, guard } = options
  const guardTripped = ref(false)

  function writeLines(lines: readonly LogLine[]): void {
    if (guardTripped.value) return
    let accepted = lines
    if (guard) {
      const room = GUARD_LIMIT - store.length
      if (lines.length > room) accepted = lines.slice(0, room)
    }
    store.append(accepted)
    options.onWrite(accepted.length)
    if (guard && store.length >= GUARD_LIMIT) {
      guardTripped.value = true
      batcher?.clear()
      options.onGuardTrip()
    }
  }

  const batcher =
    options.write === 'batched'
      ? new Batcher<LogLine>(writeLines, { scheduler: browserScheduler })
      : undefined

  /**
   * worker 不會等主執行緒。渲染落後時，安全機制啟動後仍有排隊中的批次，
   * 所以除了停止來源，這裡也要丟掉它們。
   */
  function receive(batch: readonly LogLine[]): void {
    if (guardTripped.value) return
    if (batcher) {
      batcher.push(batch)
    } else {
      for (const line of batch) writeLines([line])
    }
  }

  function reset(): void {
    batcher?.clear()
    guardTripped.value = false
  }

  onScopeDispose(() => batcher?.dispose())

  return { receive, reset, guardTripped }
}
