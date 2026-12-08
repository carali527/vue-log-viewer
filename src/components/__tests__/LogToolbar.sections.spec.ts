import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { JumpStatus } from '@/core/seqSearch'
import LogToolbar from '../LogToolbar.vue'

const NONE: JumpStatus = { count: 0, position: 0, canPrevious: false, canNext: false }

let wrappers: VueWrapper[] = []

function mountToolbar(sections?: number) {
  const wrapper = mount(LogToolbar, {
    props: {
      shown: 10,
      total: 10,
      following: true,
      errors: NONE,
      results: NONE,
      sections,
    },
    attachTo: document.body,
  })
  wrappers.push(wrapper)
  return wrapper
}

beforeEach(() => {
  history.replaceState(null, '', '/')
  setActivePinia(createPinia())
})

afterEach(() => {
  for (const wrapper of wrappers) wrapper.unmount()
  wrappers = []
})

describe('LogToolbar section buttons', () => {
  it('hides expand-all and collapse-all when there are no sections', () => {
    const wrapper = mountToolbar(0)
    expect(wrapper.find('[data-test=expand-all]').exists()).toBe(false)
    expect(wrapper.find('[data-test=collapse-all]').exists()).toBe(false)
  })

  it('shows them when there are sections, and emits when clicked', async () => {
    const wrapper = mountToolbar(3)
    await wrapper.get('[data-test=expand-all]').trigger('click')
    await wrapper.get('[data-test=collapse-all]').trigger('click')
    expect(wrapper.emitted('expandAll')).toHaveLength(1)
    expect(wrapper.emitted('collapseAll')).toHaveLength(1)
  })
})
