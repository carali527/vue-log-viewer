import { onScopeDispose, ref, shallowRef, watch } from 'vue'
import { createMetricsCollector, type BufferStats, type MetricsSnapshot } from '@/metrics/collector'
import { exposeMetrics } from '@/metrics/expose'

// 面板本身也會和它量測的頁面搶時間，所以更新得慢。用 requestAnimationFrame
// 而不是 setInterval 驅動：worker 訊息大量湧入時，Chromium 仍會繪製，
// 但計時器可能延後好幾秒，面板會在最需要看的時候停住。
const PANEL_REFRESH_MS = 500

export function useMetrics(getBuffer: () => BufferStats) {
  const collector = createMetricsCollector(getBuffer)
  const unexpose = exposeMetrics(collector)

  const snapshot = shallowRef<MetricsSnapshot | null>(null)
  const collapsed = ref(false)

  let rafId = 0
  let lastRefresh = Number.NEGATIVE_INFINITY
  const onFrame = (timestamp: number) => {
    if (timestamp - lastRefresh >= PANEL_REFRESH_MS) {
      lastRefresh = timestamp
      snapshot.value = collector.snapshot()
    }
    rafId = requestAnimationFrame(onFrame)
  }

  watch(
    collapsed,
    (isCollapsed) => {
      cancelAnimationFrame(rafId)
      if (!isCollapsed) {
        lastRefresh = Number.NEGATIVE_INFINITY
        rafId = requestAnimationFrame(onFrame)
      }
    },
    { immediate: true },
  )

  onScopeDispose(() => {
    cancelAnimationFrame(rafId)
    unexpose()
    collector.dispose()
  })

  return {
    snapshot,
    collapsed,
    recordWrite: collector.recordWrite,
    resetRun: collector.resetRun,
  }
}
