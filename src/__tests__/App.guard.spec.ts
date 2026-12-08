import { afterEach, describe, expect, it } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import type { GeneratorParams } from '@/core/generatorParams'
import type { LogLine } from '@/core/logLine'
import type { LinesListener } from '@/sources/logSource'
import { GENERATOR_SOURCE_FACTORY, type GeneratorSource } from '@/sources/sourceFactory'
import { createPinia } from 'pinia'
import type { VisibleLines } from '@/composables/useVisibleLines'
import { GUARD_LIMIT } from '@/strategies'
import App from '../App.vue'

class FakeSource implements GeneratorSource {
  calls: string[] = []
  private listeners = new Set<LinesListener>()
  private seq = 0

  configure(params: GeneratorParams): void {
    void params
  }
  start(): void {
    this.calls.push('start')
    this.seq = 0
  }
  pause(): void {
    this.calls.push('pause')
  }
  resume(): void {
    this.calls.push('resume')
  }
  clear(): void {
    this.calls.push('clear')
    this.seq = 0
  }
  dispose(): void {}
  onLines(listener: LinesListener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  emit(count: number): void {
    const lines: LogLine[] = []
    for (let i = 0; i < count; i++) {
      lines.push({ seq: this.seq++, ts: 0, level: 'INFO', text: 'line' })
    }
    for (const listener of this.listeners) listener(lines)
  }
}

function mountApp(...query: string[]) {
  const search = query.filter(Boolean).join('&')
  history.replaceState(null, '', search ? `/?${search}` : '/')
  const source = new FakeSource()
  const wrapper = mount(App, {
    global: {
      plugins: [createPinia()],
      provide: { [GENERATOR_SOURCE_FACTORY as symbol]: () => source },
      // 這些測試不是在測渲染幾萬列。
      stubs: { LogView: true },
    },
  })
  return { wrapper, source }
}

// 批次寫入會在下一個動畫幀或 250 ms 後落地。
const settle = async () => {
  await new Promise((resolve) => setTimeout(resolve, 300))
  await flushPromises()
}

// 其他策略都是優化寫法時，只有 filter=computed 會啟動安全機制。
describe.each([
  ['batched writes', 'write=batched&filter=computed'],
  ['one write per line', 'write=each'],
])('safety guard with %s', (_, mode) => {
  afterEach(() => {
    history.replaceState(null, '', '/')
  })

  it(`stops the source at ${GUARD_LIMIT} lines while a naive strategy is on`, async () => {
    const { wrapper, source } = mountApp(mode)
    await wrapper.get('[data-test=toggle]').trigger('click')

    source.emit(GUARD_LIMIT - 1)
    await settle()
    expect(wrapper.find('[data-test=guard-stopped]').exists()).toBe(false)
    expect(source.calls).toEqual(['start'])

    source.emit(1)
    await settle()
    expect(source.calls).toEqual(['start', 'pause'])
    expect(wrapper.get('[data-test=guard-stopped]').text()).toContain(
      '已在 50,000 行時停止：目前有直覺寫法的策略',
    )
    // 停止不是暫停：按鈕會重新開始，而不是繼續。
    expect(wrapper.get('[data-test=toggle]').text()).toBe('開始')
  })

  it('drops lines that arrive after the guard stopped the source', async () => {
    const { wrapper, source } = mountApp(mode)
    await wrapper.get('[data-test=toggle]').trigger('click')
    // 一批越過上限，後面還有已經排隊的批次。
    source.emit(GUARD_LIMIT - 10)
    source.emit(500)
    source.emit(500)
    await settle()
    const lines = wrapper.findComponent({ name: 'LogView' }).props('lines') as VisibleLines
    expect(lines.length).toBe(GUARD_LIMIT)
    expect(source.calls).toEqual(['start', 'pause'])
  })

  it('removes the notice when the stream starts over', async () => {
    const { wrapper, source } = mountApp(mode)
    await wrapper.get('[data-test=toggle]').trigger('click')
    source.emit(GUARD_LIMIT)
    await settle()
    await wrapper.get('[data-test=toggle]').trigger('click')
    expect(wrapper.find('[data-test=guard-stopped]').exists()).toBe(false)
    expect(source.calls).toEqual(['start', 'pause', 'start'])
  })

  it('keeps running with guard=off and says so', async () => {
    const { wrapper, source } = mountApp(mode, 'guard=off')
    expect(wrapper.get('[data-test=guard-off]').text()).toBe('安全機制已關閉，僅供基準測試使用。')
    await wrapper.get('[data-test=toggle]').trigger('click')
    source.emit(GUARD_LIMIT * 2)
    await settle()
    expect(source.calls).toEqual(['start'])
    expect(wrapper.find('[data-test=guard-stopped]').exists()).toBe(false)
  })
})

describe('batched writes', () => {
  afterEach(() => {
    history.replaceState(null, '', '/')
  })

  it('drops lines still waiting for a frame when the stream is cleared', async () => {
    const { wrapper, source } = mountApp('write=batched')
    await wrapper.get('[data-test=toggle]').trigger('click')
    source.emit(100)
    await wrapper.get('[data-test=clear]').trigger('click')
    await settle()
    const lines = wrapper.findComponent({ name: 'LogView' }).props('lines') as VisibleLines
    expect(lines.length).toBe(0)
  })
})

describe('buffer cap', () => {
  afterEach(() => {
    history.replaceState(null, '', '/')
  })

  it('says how many older lines were dropped, and that the count is approximate', async () => {
    const { wrapper, source } = mountApp('guard=off')
    await wrapper.get('[data-test=toggle]').trigger('click')
    expect(wrapper.find('[data-test=dropped-notice]').exists()).toBe(false)
    source.emit(330_000)
    await settle()
    expect(wrapper.get('[data-test=dropped-notice]').text()).toBe(
      '已截斷較早的 30,000 行，只保留最近約 300,000 行。',
    )
  })

  it('keeps every line with buffer=unbounded', async () => {
    const { wrapper, source } = mountApp('guard=off', 'buffer=unbounded')
    await wrapper.get('[data-test=toggle]').trigger('click')
    source.emit(330_000)
    await settle()
    expect(wrapper.find('[data-test=dropped-notice]').exists()).toBe(false)
    const lines = wrapper.findComponent({ name: 'LogView' }).props('lines') as VisibleLines
    expect(lines.length).toBe(330_000)
  })
})

describe('safety guard defaults', () => {
  afterEach(() => {
    history.replaceState(null, '', '/')
  })

  it('does not stop the source when every strategy is optimized', async () => {
    const { wrapper, source } = mountApp()
    expect(wrapper.find('[data-test=guard-off]').exists()).toBe(false)
    await wrapper.get('[data-test=toggle]').trigger('click')
    source.emit(GUARD_LIMIT + 1_000)
    await settle()
    expect(source.calls).toEqual(['start'])
    expect(wrapper.find('[data-test=guard-stopped]').exists()).toBe(false)
  })
})
