import { afterEach, describe, expect, it } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { SHORTCUTS } from '@/core/shortcuts'
import ShortcutHelp from '../ShortcutHelp.vue'

let wrappers: VueWrapper[] = []

function mountHelp(open: boolean) {
  const wrapper = mount(ShortcutHelp, { props: { open }, attachTo: document.body })
  wrappers.push(wrapper)
  return wrapper
}

afterEach(() => {
  for (const wrapper of wrappers) wrapper.unmount()
  wrappers = []
  document.body.innerHTML = ''
})

describe('shortcut help', () => {
  it('lists every shortcut from the shared definitions', () => {
    const wrapper = mountHelp(true)
    expect(wrapper.findAll('dt')).toHaveLength(SHORTCUTS.length)
    expect(wrapper.get('[data-test=shortcut-help]').text()).toContain('Shift+E')
  })

  it('is not rendered while closed', () => {
    const wrapper = mountHelp(false)
    expect(wrapper.find('[data-test=shortcut-help]').exists()).toBe(false)
  })

  it('moves focus into the dialog, and back to the element that opened it', async () => {
    const trigger = document.createElement('button')
    document.body.append(trigger)
    trigger.focus()

    const wrapper = mountHelp(false)
    await wrapper.setProps({ open: true })
    await flushPromises()
    expect(document.activeElement).toBe(wrapper.get('[data-test=shortcut-help]').element)

    await wrapper.setProps({ open: false })
    await flushPromises()
    expect(document.activeElement).toBe(trigger)
  })

  it('closes on Escape', async () => {
    const wrapper = mountHelp(true)
    await wrapper.get('[data-test=shortcut-help]').trigger('keydown', { key: 'Escape' })
    expect(wrapper.emitted('update:open')).toEqual([[false]])
  })

  it('closes on a press on the backdrop, but not inside the dialog', async () => {
    const wrapper = mountHelp(true)
    await wrapper.get('[data-test=shortcut-help]').trigger('mousedown')
    expect(wrapper.emitted('update:open')).toBeUndefined()

    // 根元素就是背景層。
    await wrapper.trigger('mousedown')
    expect(wrapper.emitted('update:open')).toEqual([[false]])
  })

  it('keeps Shift+Tab inside the dialog, wrapping to the last control', async () => {
    const wrapper = mountHelp(true)
    const dialog = wrapper.get('[data-test=shortcut-help]')
    const close = wrapper.get('button.close').element as HTMLElement
    ;(dialog.element as HTMLElement).focus()
    await dialog.trigger('keydown', { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(close)
  })
})
