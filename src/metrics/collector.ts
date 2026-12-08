import { GUARD_LIMIT } from '@/strategies'
import { FrameSampler, type FrameStats } from './frameSampler'
import { RateCounter } from './rateCounter'

export interface BufferStats {
  lines: number
  dropped: number
}

export interface MetricsSnapshot {
  linesPerSecond: number
  bufferLines: number
  droppedLines: number
  /** 最近 5 秒的幀時間。 */
  frame: FrameStats | null
  /** 最近 10 秒的 p95，用於健康狀態那一行。 */
  frameP95Last10s: number | null
  /** 迷你折線圖用的近期幀時間，舊的在前。 */
  recentFrames: number[]
  /** 從串流開始起算。不支援時為 null（只有 Chromium 有）。 */
  longTasks: { count: number; totalMs: number } | null
  heapBytes: number | null
  domNodes: number
  /** 從串流上次開始起的累計，給基準測試用。 */
  run: {
    elapsedMs: number
    linesWritten: number
    frame: FrameStats | null
    /** buffer 第一次達到安全機制上限的時間，不論安全機制是否開啟。 */
    guardLimitReachedMs: number | null
  }
}

export interface MetricsCollector {
  recordWrite(count: number): void
  /** 串流開始時，把累計歸零。 */
  resetRun(): void
  snapshot(): MetricsSnapshot
  dispose(): void
}

const SPARKLINE_FRAMES = 120

interface PerformanceWithMemory extends Performance {
  memory?: { usedJSHeapSize: number }
}

export function createMetricsCollector(getBuffer: () => BufferStats): MetricsCollector {
  const frames = new FrameSampler(5_000)
  const frames10s = new FrameSampler(10_000)
  const runFrames = new FrameSampler(Number.POSITIVE_INFINITY)
  const writes = new RateCounter(1_000)

  let runStart = performance.now()
  let linesWritten = 0
  let guardLimitReachedMs: number | null = null

  // 幀時間。隱藏的分頁不會執行 requestAnimationFrame，所以這時中斷取樣，空白不列入計算。
  let rafId = 0
  const onFrame = (timestamp: number) => {
    frames.frame(timestamp)
    frames10s.frame(timestamp)
    runFrames.frame(timestamp)
    rafId = requestAnimationFrame(onFrame)
  }
  rafId = requestAnimationFrame(onFrame)

  const onVisibilityChange = () => {
    frames.interrupt()
    frames10s.interrupt()
    runFrames.interrupt()
  }
  document.addEventListener('visibilitychange', onVisibilityChange)

  // Long task：超過 50 ms 的主執行緒工作。只有 Chromium 支援。
  const longTasksSupported =
    typeof PerformanceObserver !== 'undefined' &&
    PerformanceObserver.supportedEntryTypes?.includes('longtask')
  const longTasks = { count: 0, totalMs: 0 }
  let observer: PerformanceObserver | undefined
  if (longTasksSupported) {
    observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        longTasks.count++
        longTasks.totalMs += entry.duration
      }
    })
    observer.observe({ type: 'longtask', buffered: false })
  }

  return {
    recordWrite(count) {
      const now = performance.now()
      writes.add(count, now)
      linesWritten += count
      if (guardLimitReachedMs === null && getBuffer().lines >= GUARD_LIMIT) {
        guardLimitReachedMs = now - runStart
      }
    },
    resetRun() {
      runStart = performance.now()
      linesWritten = 0
      guardLimitReachedMs = null
      runFrames.reset()
      writes.reset()
      longTasks.count = 0
      longTasks.totalMs = 0
    },
    snapshot() {
      const now = performance.now()
      const buffer = getBuffer()
      return {
        linesPerSecond: writes.perSecond(now),
        bufferLines: buffer.lines,
        droppedLines: buffer.dropped,
        frame: frames.stats(now),
        frameP95Last10s: frames10s.stats(now)?.p95 ?? null,
        recentFrames: frames.recent(SPARKLINE_FRAMES),
        longTasks: longTasksSupported ? { ...longTasks } : null,
        // 每次都要重新讀：Chromium 每次存取都回傳新的快照物件，存起來的參照會停在頁面載入時的值。
        heapBytes: (performance as PerformanceWithMemory).memory?.usedJSHeapSize ?? null,
        domNodes: document.getElementsByTagName('*').length,
        run: {
          elapsedMs: now - runStart,
          linesWritten,
          frame: runFrames.stats(now),
          guardLimitReachedMs,
        },
      }
    },
    dispose() {
      cancelAnimationFrame(rafId)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      observer?.disconnect()
    },
  }
}
