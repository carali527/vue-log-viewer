import { afterEach, describe, expect, it } from 'vitest'
import { createMetricsCollector } from '../collector'

describe('createMetricsCollector', () => {
  afterEach(() => {
    delete (performance as { memory?: unknown }).memory
  })

  it('reads the JS heap on every snapshot', () => {
    // 和 Chromium 一樣，每次存取都回傳新的快照物件。
    let used = 10_000_000
    Object.defineProperty(performance, 'memory', {
      configurable: true,
      get: () => ({ usedJSHeapSize: (used += 1_000_000) }),
    })
    const collector = createMetricsCollector(() => ({ lines: 0, dropped: 0 }))
    const first = collector.snapshot().heapBytes
    const second = collector.snapshot().heapBytes
    expect(second).toBeGreaterThan(first ?? Number.POSITIVE_INFINITY)
    collector.dispose()
  })

  it('reports no heap where the browser has none', () => {
    const collector = createMetricsCollector(() => ({ lines: 0, dropped: 0 }))
    expect(collector.snapshot().heapBytes).toBeNull()
    collector.dispose()
  })

  it('counts lines written since the stream started', () => {
    let lines = 0
    const collector = createMetricsCollector(() => ({ lines, dropped: 0 }))
    lines = 500
    collector.recordWrite(500)
    collector.resetRun()
    lines = 200
    collector.recordWrite(200)
    expect(collector.snapshot().run.linesWritten).toBe(200)
    expect(collector.snapshot().run.guardLimitReachedMs).toBeNull()
    collector.dispose()
  })
})
