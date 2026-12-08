import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import type { MetricsSnapshot } from '@/metrics/collector'
import MetricsPanel from '../MetricsPanel.vue'

const snapshot = (overrides: Partial<MetricsSnapshot> = {}): MetricsSnapshot => ({
  linesPerSecond: 10_042,
  bufferLines: 298_412,
  droppedLines: 0,
  frame: { count: 300, p50: 5.8, p95: 11.4, max: 20 },
  frameP95Last10s: 11.4,
  recentFrames: [16, 17, 16],
  longTasks: { count: 2, totalMs: 118 },
  heapBytes: 124.8 * 1_048_576,
  domNodes: 486,
  run: { elapsedMs: 0, linesWritten: 0, frame: null, guardLimitReachedMs: null },
  ...overrides,
})

const mountPanel = (metrics: MetricsSnapshot) =>
  mount(MetricsPanel, { props: { metrics, rate: 10_000, cap: null } })

describe('MetricsPanel', () => {
  it('shows the metrics', () => {
    const text = mountPanel(snapshot()).get('[data-test=metrics]').text()
    expect(text).toContain('10,042')
    expect(text).toContain('298,412')
    expect(text).toContain('11.4')
    expect(text).toContain('124.8')
    expect(text).toContain('118 ms 合計')
    expect(text).toContain('在每幀預算內')
  })

  it('says 不支援 (not supported) instead of 0 where the browser has no data', () => {
    const text = mountPanel(snapshot({ longTasks: null, heapBytes: null }))
      .get('[data-test=metrics]')
      .text()
    expect(text.match(/不支援/g)).toHaveLength(2)
    expect(text).not.toContain('0 ms 合計')
  })

  it('flags a page over the frame budget', () => {
    const wrapper = mountPanel(snapshot({ frameP95Last10s: 48 }))
    expect(wrapper.get('[data-test=health]').text()).toContain('超出每幀預算')
  })

  it('does not show a configured rate when the server sets it', () => {
    const wrapper = mount(MetricsPanel, { props: { metrics: snapshot(), rate: null, cap: null } })
    const text = wrapper.get('[data-test=metrics]').text()
    expect(text).toContain('速率由伺服器決定')
    expect(text).not.toContain('設定')
  })

  it('hides the metrics when collapsed', async () => {
    const wrapper = mountPanel(snapshot())
    await wrapper.get('[data-test=metrics-toggle]').trigger('click')
    expect(wrapper.find('[data-test=metrics]').exists()).toBe(false)
    expect(wrapper.emitted('update:collapsed')).toEqual([[true]])
  })
})
