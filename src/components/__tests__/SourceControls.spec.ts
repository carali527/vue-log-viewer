import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { DEFAULT_PARAMS } from '@/core/generatorParams'
import SourceControls from '../SourceControls.vue'

const mountControls = (showGenerator?: boolean) =>
  mount(SourceControls, {
    props: { params: { ...DEFAULT_PARAMS }, status: 'idle', showGenerator },
  })

describe('SourceControls', () => {
  it('shows the generator controls by default', () => {
    const wrapper = mountControls()
    expect(wrapper.find('[data-test=rate]').exists()).toBe(true)
    expect(wrapper.find('[data-test=seed]').exists()).toBe(true)
    expect(wrapper.find('[data-test=burst]').exists()).toBe(true)
    expect(wrapper.find('[data-test=server-controlled]').exists()).toBe(false)
  })

  it('hides them when the server decides, and keeps start and clear', () => {
    const wrapper = mountControls(false)
    expect(wrapper.find('[data-test=rate]').exists()).toBe(false)
    expect(wrapper.find('[data-test=seed]').exists()).toBe(false)
    expect(wrapper.find('[data-test=burst]').exists()).toBe(false)
    expect(wrapper.get('[data-test=server-controlled]').text()).toContain('伺服器決定')
    expect(wrapper.get('[data-test=toggle]').text()).toBe('開始')
    expect(wrapper.find('[data-test=clear]').exists()).toBe(true)
  })
})
