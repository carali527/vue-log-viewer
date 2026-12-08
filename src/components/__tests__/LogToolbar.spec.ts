import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { JumpStatus } from '@/core/seqSearch'
import { useFilterStore } from '@/stores/filter'
import LogToolbar from '../LogToolbar.vue'

const NONE: JumpStatus = { count: 0, position: 0, canPrevious: false, canNext: false }

let wrappers: VueWrapper[] = []

function mountToolbar(
  shown = 10,
  total = 10,
  errors: Partial<JumpStatus> = {},
  results: Partial<JumpStatus> = {},
) {
  const wrapper = mount(LogToolbar, {
    props: {
      shown,
      total,
      following: true,
      errors: { ...NONE, ...errors },
      results: { ...NONE, ...results },
    },
    attachTo: document.body,
  })
  wrappers.push(wrapper)
  return wrapper
}

beforeEach(() => {
  vi.useFakeTimers()
  history.replaceState(null, '', '/')
  setActivePinia(createPinia())
})

afterEach(() => {
  for (const wrapper of wrappers) wrapper.unmount()
  wrappers = []
  vi.useRealTimers()
  history.replaceState(null, '', '/')
})

describe('level chips', () => {
  it('turns a level off and on again', async () => {
    const wrapper = mountToolbar()
    const filter = useFilterStore()
    const chip = wrapper.get('[data-test=level-INFO]')
    expect(chip.attributes('aria-pressed')).toBe('true')

    await chip.trigger('click')
    expect(filter.levels).toEqual(['ERROR', 'WARN', 'DEBUG'])
    expect(chip.attributes('aria-pressed')).toBe('false')

    await chip.trigger('click')
    expect(filter.levels).toEqual(['ERROR', 'WARN', 'INFO', 'DEBUG'])
  })

  it('writes the levels to the URL after a short delay', async () => {
    const wrapper = mountToolbar()
    await wrapper.get('[data-test=level-DEBUG]').trigger('click')
    await wrapper.get('[data-test=level-INFO]').trigger('click')
    expect(location.search).toBe('')
    await vi.advanceTimersByTimeAsync(300)
    expect(location.search).toBe('?show=error%2Cwarn')
  })
})

describe('search', () => {
  it('waits until typing stops before filtering', async () => {
    const wrapper = mountToolbar()
    const filter = useFilterStore()
    const input = wrapper.get('[data-test=search]')
    await input.setValue('tim')
    await vi.advanceTimersByTimeAsync(100)
    await input.setValue('timeout')
    await vi.advanceTimersByTimeAsync(150)
    expect(filter.query).toBe('')
    await vi.advanceTimersByTimeAsync(100)
    expect(filter.query).toBe('timeout')
  })

  it('starts from the keyword in the URL', () => {
    history.replaceState(null, '', '/?q=disk')
    setActivePinia(createPinia())
    const wrapper = mountToolbar()
    expect((wrapper.get('[data-test=search]').element as HTMLInputElement).value).toBe('disk')
  })
})

describe('line count', () => {
  it('shows only the total without a filter', () => {
    const wrapper = mountToolbar(1_234, 1_234)
    expect(wrapper.get('[data-test=line-count]').text()).toBe('1,234 行')
  })

  it('shows matches out of the total while a filter is on', async () => {
    const wrapper = mountToolbar(12, 1_234)
    await wrapper.get('[data-test=level-INFO]').trigger('click')
    expect(wrapper.get('[data-test=line-count]').text()).toBe('12 / 1,234 行')
  })
})

describe('error jumps', () => {
  it('says there are no errors and disables both buttons', () => {
    const wrapper = mountToolbar()
    expect(wrapper.get('[data-test=error-count]').text()).toBe('沒有錯誤')
    expect(wrapper.get('[data-test=prev-error]').attributes('disabled')).toBeDefined()
    expect(wrapper.get('[data-test=next-error]').attributes('disabled')).toBeDefined()
  })

  it('shows the position among the errors', () => {
    const wrapper = mountToolbar(10, 1_000, {
      count: 57,
      position: 3,
      canPrevious: true,
      canNext: true,
    })
    expect(wrapper.get('[data-test=error-count]').text()).toBe('第 3 / 57 個錯誤')
    expect(wrapper.get('[data-test=next-error]').attributes('disabled')).toBeUndefined()
  })

  it('shows only the count before the first jump', () => {
    const wrapper = mountToolbar(10, 1_000, {
      count: 57,
      position: 0,
      canPrevious: true,
      canNext: true,
    })
    expect(wrapper.get('[data-test=error-count]').text()).toBe('57 個錯誤')
  })

  it('disables next on the last error', () => {
    const wrapper = mountToolbar(10, 1_000, {
      count: 57,
      position: 57,
      canPrevious: true,
      canNext: false,
    })
    expect(wrapper.get('[data-test=next-error]').attributes('disabled')).toBeDefined()
    expect(wrapper.get('[data-test=prev-error]').attributes('disabled')).toBeUndefined()
  })

  it('emits previous and next error when the buttons are clicked', async () => {
    const wrapper = mountToolbar(10, 1_000, {
      count: 3,
      position: 1,
      canPrevious: true,
      canNext: true,
    })
    await wrapper.get('[data-test=next-error]').trigger('click')
    await wrapper.get('[data-test=prev-error]').trigger('click')
    expect(wrapper.emitted('nextError')).toHaveLength(1)
    expect(wrapper.emitted('previousError')).toHaveLength(1)
  })
})

describe('search result jumps', () => {
  it('appear only while there is a keyword', async () => {
    const wrapper = mountToolbar(
      10,
      1_000,
      {},
      {
        count: 120,
        position: 3,
        canPrevious: true,
        canNext: true,
      },
    )
    expect(wrapper.find('[data-test=result-count]').exists()).toBe(false)
    useFilterStore().setQuery('timeout')
    await nextTick()
    expect(wrapper.get('[data-test=result-count]').text()).toBe('第 3 / 120 個')
    await wrapper.get('[data-test=next-result]').trigger('click')
    expect(wrapper.emitted('nextResult')).toHaveLength(1)
  })
})

describe('keyboard entry points', () => {
  it('focuses the search box when asked to', () => {
    const wrapper = mountToolbar()
    ;(wrapper.vm as unknown as { focusSearch(): void }).focusSearch()
    expect(document.activeElement).toBe(wrapper.get('[data-test=search]').element)
  })

  it('leaves the search box and clears the keyword right away', async () => {
    const wrapper = mountToolbar()
    const filter = useFilterStore()
    const vm = wrapper.vm as unknown as { focusSearch(): void; leaveSearch(): boolean }
    vm.focusSearch()
    await wrapper.get('[data-test=search]').setValue('disk')
    await vi.advanceTimersByTimeAsync(300)
    expect(filter.query).toBe('disk')

    expect(vm.leaveSearch()).toBe(true)
    await nextTick()
    expect(filter.query).toBe('')
    expect((wrapper.get('[data-test=search]').element as HTMLInputElement).value).toBe('')
    expect(document.activeElement).not.toBe(wrapper.get('[data-test=search]').element)
  })

  it('does nothing when the search box does not have focus', () => {
    const wrapper = mountToolbar()
    expect((wrapper.vm as unknown as { leaveSearch(): boolean }).leaveSearch()).toBe(false)
  })

  it('emits help from the ? button', async () => {
    const wrapper = mountToolbar()
    await wrapper.get('[data-test=help]').trigger('click')
    expect(wrapper.emitted('help')).toHaveLength(1)
  })
})
