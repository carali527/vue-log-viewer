import { describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { mount } from '@vue/test-utils'
import { useLogBuffer } from '@/composables/useLogBuffer'
import { useSectionRows } from '@/composables/useSectionRows'
import { createFilteredView } from '@/composables/useVisibleLines'
import { createMatcher, DEFAULT_CRITERIA } from '@/core/logFilter'
import type { LogLevel, LogLine } from '@/core/logLine'
import LogView from '../LogView.vue'

/** 一組 store 與列表模型，和 App 裡的接法一樣。 */
function setup() {
  const store = useLogBuffer(null)
  const matcher = createMatcher(DEFAULT_CRITERIA)
  const visible = createFilteredView(store, () => matcher)
  const { rows, controls } = useSectionRows({ store, visible, filterActive: () => false })
  return { store, rows, controls }
}

function append(store: ReturnType<typeof setup>['store'], ...entries: [string, LogLevel?][]): void {
  store.append(
    entries.map(([text, level = 'INFO'], seq): LogLine => ({ seq, ts: seq * 10, level, text })),
  )
}

function mountWith(rows: ReturnType<typeof setup>['rows']) {
  return mount(LogView, { props: { lines: rows, render: 'all', query: '' } })
}

describe('LogView with sections', () => {
  it('shows a collapsed section as one header row', () => {
    const { store, rows } = setup()
    append(store, ['::section build'], ['compile'], ['link'], ['::endsection'], ['after'])
    const wrapper = mountWith(rows)

    expect(wrapper.findAll('[data-test=section-row]')).toHaveLength(1)
    const lines = wrapper.findAll('[data-test=log-row]')
    expect(lines).toHaveLength(1)
    expect(lines[0]?.text()).toContain('after')
    expect(wrapper.get('[data-test=section-toggle]').attributes('aria-expanded')).toBe('false')
  })

  it('shows the lines of an expanded section and hides the markers', () => {
    const { store, rows, controls } = setup()
    append(store, ['::section build'], ['compile'], ['link'], ['::endsection'], ['after'])
    controls.toggle(0)
    const wrapper = mountWith(rows)

    const lines = wrapper.findAll('[data-test=log-row]').map((row) => row.text())
    expect(lines).toHaveLength(3)
    expect(lines.some((text) => text.includes('::'))).toBe(false)
    expect(wrapper.get('[data-test=section-toggle]').attributes('aria-expanded')).toBe('true')
  })

  it('asks for a toggle when the header is clicked', async () => {
    const { store, rows } = setup()
    append(store, ['::section build'], ['compile'], ['::endsection'])
    const wrapper = mountWith(rows)

    await wrapper.get('[data-test=section-toggle]').trigger('click')
    expect(wrapper.emitted('sectionToggle')).toEqual([[0]])
  })

  it('marks a failing section, and hides its lines once everything is collapsed', async () => {
    const { store, rows, controls } = setup()
    append(store, ['::section build'], ['boom', 'ERROR'], ['::endsection'])
    const wrapper = mountWith(rows)

    // 含錯誤的區段預設展開，標題列要標示。
    expect(wrapper.find('[data-test=section-error]').exists()).toBe(true)
    expect(wrapper.findAll('[data-test=log-row]')).toHaveLength(1)

    controls.collapseAll()
    await nextTick()
    expect(wrapper.findAll('[data-test=log-row]')).toHaveLength(0)
  })

  it('opens the section that holds a line when that line is revealed', async () => {
    const { store, rows } = setup()
    append(store, ['::section build'], ['compile'], ['link'], ['::endsection'], ['after'])
    const wrapper = mountWith(rows)
    expect(wrapper.findAll('[data-test=log-row]')).toHaveLength(1)

    const view = wrapper.vm as unknown as { revealSeq(seq: number): boolean }
    expect(view.revealSeq(2)).toBe(true)
    await nextTick()

    expect(wrapper.findAll('[data-test=log-row]')).toHaveLength(3)
    expect(wrapper.get('[data-test=section-toggle]').attributes('aria-expanded')).toBe('true')
  })

  it('does not reveal a line that is not in any section list', () => {
    const { store, rows } = setup()
    append(store, ['::section build'], ['compile'], ['::endsection'], ['after'])
    const wrapper = mountWith(rows)
    const view = wrapper.vm as unknown as { revealSeq(seq: number): boolean }
    // seq 99 不在 buffer 裡。
    expect(view.revealSeq(99)).toBe(false)
  })
})
