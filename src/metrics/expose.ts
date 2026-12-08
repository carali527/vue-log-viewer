import type { MetricsCollector, MetricsSnapshot } from './collector'

declare global {
  interface Window {
    /** 唯讀的指標快照。只在開發模式與 bench build 存在。 */
    __metrics?: () => MetricsSnapshot
    /** 由基準測試程式設定，每秒接收一次快照。 */
    __benchReport?: (snapshot: MetricsSnapshot) => void
  }
}

const REPORT_INTERVAL_MS = 1_000

/**
 * 讓頁面外（基準測試程式）可以讀取指標。回傳清除用的函式。
 */
export function exposeMetrics(collector: MetricsCollector): () => void {
  if (!import.meta.env.DEV && import.meta.env.MODE !== 'bench') return () => {}

  window.__metrics = () => collector.snapshot()

  // 忙碌的頁面可能來不及回應 page.evaluate()，所以每秒也主動推送一次快照。
  // 這裡用 requestAnimationFrame 而不是計時器：worker 訊息塞滿事件迴圈時，
  // Chromium 仍會繪製，但計時器可能被延後好幾秒。
  let rafId = 0
  let lastReport = 0
  const onFrame = (timestamp: number) => {
    if (window.__benchReport && timestamp - lastReport >= REPORT_INTERVAL_MS) {
      lastReport = timestamp
      window.__benchReport(collector.snapshot())
    }
    rafId = requestAnimationFrame(onFrame)
  }
  rafId = requestAnimationFrame(onFrame)

  return () => {
    cancelAnimationFrame(rafId)
    delete window.__metrics
  }
}
