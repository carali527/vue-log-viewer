import { describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { mount } from '@vue/test-utils'
import { useLogBuffer } from '@/composables/useLogBuffer'
import { useSectionRows } from '@/composables/useSectionRows'
import { createFilteredView } from '@/composables/useVisibleLines'
import { createMatcher, DEFAULT_CRITERIA } from '@/core/logFilter'
import type { LogLine } from '@/core/logLine'
import LogView from '../LogView.vue'

const line = (seq: number, text: string, level: LogLine['level'] = 'INFO'): LogLine => ({
  seq,
  ts: seq * 10,
  level,
  text,
})

describe('LogView jumps into collapsed sections', () => {
  it('opens a collapsed section that holds an error when that error is revealed', async () => {
    const store = useLogBuffer(null)
    const matcher = createMatcher(DEFAULT_CRITERIA)
    const visible = createFilteredView(store, () => matcher)
    const { rows, controls } = useSectionRows({ store, visible, filterActive: () => false })
    store.append([
      line(0, '::section deploy'),
      line(1, 'rollout'),
      line(2, 'timeout waiting for pods', 'ERROR'),
      line(3, '::endsection'),
      line(4, 'after'),
    ])
    // 全部收合時，含錯誤的區段也收合；之後跳到它的錯誤，區段要自動展開。
    controls.collapseAll()
    const wrapper = mount(LogView, { props: { lines: rows, render: 'all', query: '' } })
    expect(wrapper.findAll('[data-test=log-row]').map((row) => row.text())).toEqual([
      expect.stringContaining('after'),
    ])

    const view = wrapper.vm as unknown as { revealSeq(seq: number): boolean }
    expect(view.revealSeq(2)).toBe(true)
    await nextTick()

    const texts = wrapper.findAll('[data-test=log-row]').map((row) => row.text())
    expect(texts.some((text) => text.includes('timeout waiting for pods'))).toBe(true)
    expect(wrapper.get('[data-test=section-toggle]').attributes('aria-expanded')).toBe('true')
  })
})
