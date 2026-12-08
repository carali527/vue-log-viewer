import { describe, expect, it } from 'vitest'
import { defineComponent, h, isProxy, nextTick } from 'vue'
import { mount } from '@vue/test-utils'
import LogView from '@/components/LogView.vue'
import type { LogLine } from '@/core/logLine'
import type { LogStore } from '../logStore'
import { useLogBuffer } from '../useLogBuffer'
import { useLogLines } from '../useLogLines'

const lines = (from: number, count: number): LogLine[] =>
  Array.from({ length: count }, (_, i) => ({
    seq: from + i,
    ts: 0,
    level: 'INFO',
    text: `line ${from + i}`,
  }))

/** 像 App.vue 一樣，用 store 餵資料給 LogView 並掛載。 */
function mountWithStore(
  createStore: (cap?: { keep: number; slack: number }) => LogStore,
  cap?: { keep: number; slack: number },
) {
  let store!: LogStore
  const wrapper = mount(
    defineComponent({
      setup() {
        store = createStore(cap)
        const lines = {
          get length() {
            return store.length
          },
          at: (index: number) => store.lines[index],
        }
        return () => h(LogView, { lines, render: 'all', query: '' })
      },
    }),
  )
  return { wrapper, store }
}

describe.each([
  ['deep', useLogLines],
  ['shallow', useLogBuffer],
])('%s log store', (_, createStore) => {
  it('re-renders after an append and after clear', async () => {
    const { wrapper, store } = mountWithStore(createStore)
    store.append(lines(0, 3))
    await nextTick()
    expect(wrapper.findAll('[data-test=log-row]')).toHaveLength(3)
    store.append(lines(3, 2))
    await nextTick()
    expect(wrapper.findAll('[data-test=log-row]')).toHaveLength(5)
    store.clear()
    await nextTick()
    expect(wrapper.findAll('[data-test=log-row]')).toHaveLength(0)
  })

  it('drops the oldest lines past the cap and counts them', async () => {
    const { wrapper, store } = mountWithStore(createStore, { keep: 10, slack: 5 })
    store.append(lines(0, 14))
    expect(store.dropped).toBe(0)
    store.append(lines(14, 1))
    await nextTick()
    expect(store.length).toBe(10)
    expect(store.dropped).toBe(5)
    expect(store.lines[0]?.seq).toBe(5)
    expect(wrapper.findAll('[data-test=log-row]')).toHaveLength(10)
    store.clear()
    expect(store.dropped).toBe(0)
  })

  it('reports the length', () => {
    const { store } = mountWithStore(createStore)
    store.append(lines(0, 4))
    expect(store.length).toBe(4)
  })
})

describe('shallow log store', () => {
  it('keeps lines out of Vue reactivity', () => {
    const { store } = mountWithStore(useLogBuffer)
    store.append(lines(0, 2))
    expect(isProxy(store.lines)).toBe(false)
    expect(isProxy(store.lines[0])).toBe(false)
  })

  it('bumps the version on every write', () => {
    const { store } = mountWithStore(useLogBuffer)
    const before = store.version
    store.append(lines(0, 1))
    store.append(lines(1, 1))
    expect(store.version).toBe(before + 2)
  })
})

describe('deep log store', () => {
  it('wraps lines in reactive proxies', () => {
    const { store } = mountWithStore(useLogLines)
    store.append(lines(0, 1))
    expect(isProxy(store.lines)).toBe(true)
    expect(isProxy(store.lines[0])).toBe(true)
  })
})
