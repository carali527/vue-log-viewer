import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia } from 'pinia'
import type { GeneratorParams } from '@/core/generatorParams'
import type { LogLine } from '@/core/logLine'
import type { LinesListener } from '@/sources/logSource'
import { GENERATOR_SOURCE_FACTORY, type GeneratorSource } from '@/sources/sourceFactory'
import App from '../App.vue'

/** 每 100 行有一行 ERROR（第 100、200、300 行……）。 */
class FakeSource implements GeneratorSource {
  private listeners = new Set<LinesListener>()
  private seq = 0

  configure(params: GeneratorParams): void {
    void params
  }
  start(): void {
    this.seq = 0
  }
  pause(): void {}
  resume(): void {}
  clear(): void {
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
      const seq = this.seq++
      lines.push({
        seq,
        ts: 0,
        level: seq % 100 === 99 ? 'ERROR' : 'INFO',
        text: `line ${seq}`,
      })
    }
    for (const listener of this.listeners) listener(lines)
  }
}

let mounted: VueWrapper[] = []

function mountApp(search = '', hash = '') {
  history.replaceState(null, '', `/${search}${hash}`)
  const source = new FakeSource()
  const wrapper = mount(App, {
    global: {
      plugins: [createPinia()],
      provide: { [GENERATOR_SOURCE_FACTORY as symbol]: () => source },
    },
    attachTo: document.body,
  })
  mounted.push(wrapper)
  return { wrapper, source }
}

async function start(wrapper: VueWrapper): Promise<void> {
  await wrapper.get('[data-test=toggle]').trigger('click')
}

// 批次寫入會在下一個動畫幀或 250 ms 後落地。
const settle = async () => {
  await new Promise((resolve) => setTimeout(resolve, 300))
  await flushPromises()
}

const press = (key: string) => window.dispatchEvent(new KeyboardEvent('keydown', { key }))

/** 列表裡行號顯示為 `text` 的那一列是否被選取。 */
function isSelected(wrapper: VueWrapper, text: string): boolean {
  return wrapper
    .findAll('[data-test=log-row].selected')
    .some((row) => row.get('.line-number').text() === text)
}

beforeEach(() => {
  // 版面配置：給捲動容器高度，virtualizer 才會渲染目標附近的列。
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600)
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return parseFloat(this.querySelector<HTMLElement>('.spacer')?.style.height ?? '0')
  })
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    width: 800,
    height: 600,
    right: 800,
    bottom: 600,
    toJSON: () => ({}),
  } as DOMRect)
})

afterEach(() => {
  // 卸載才會移除視窗上的快捷鍵監聽器，不然下一個測試會被前面的 App 處理。
  for (const wrapper of mounted) wrapper.unmount()
  mounted = []
  vi.restoreAllMocks()
  history.replaceState(null, '', '/')
})

describe('line links in the app', () => {
  it('waits for the line, then highlights it and pauses following', async () => {
    const { wrapper, source } = mountApp('', '#L500')
    await start(wrapper)
    source.emit(1_000)
    await settle()
    expect(wrapper.find('[data-test=line-notice]').exists()).toBe(false)
    expect(isSelected(wrapper, '500')).toBe(true)
    expect(wrapper.get('[data-test=follow-status]').text()).toBe('已暫停自動捲動')
  })

  it('says so when the line was dropped from the buffer', async () => {
    const { wrapper, source } = mountApp('', '#L2')
    await start(wrapper)
    source.emit(330_000)
    await settle()
    expect(wrapper.get('[data-test=line-notice]').text()).toBe(
      '第 2 行已被截斷，目前最早的是第 30,001 行。',
    )
  })

  it('offers to clear the filter when the filter hides the line, and shows it after', async () => {
    const { wrapper, source } = mountApp('?show=error', '#L10')
    await start(wrapper)
    source.emit(200)
    await settle()
    expect(wrapper.get('[data-test=line-notice]').text()).toContain('被目前的篩選條件排除')

    await wrapper.get('[data-test=line-clear-filter]').trigger('click')
    await settle()
    expect(wrapper.find('[data-test=line-notice]').exists()).toBe(false)
    expect(isSelected(wrapper, '10')).toBe(true)
  })

  it('clicking a line number writes the hash for it', async () => {
    const { wrapper, source } = mountApp()
    await start(wrapper)
    source.emit(50)
    await settle()
    const button = wrapper.get('[data-test=log-row] button.line-number')
    const text = button.text()
    await button.trigger('click')
    expect(location.hash).toBe(`#L${text}`)
  })
})

describe('keyboard shortcuts in the app', () => {
  it('moves between errors with e and E', async () => {
    const { wrapper, source } = mountApp()
    await start(wrapper)
    source.emit(350)
    await settle()

    press('e')
    expect(location.hash).toBe('#L100')
    press('e')
    expect(location.hash).toBe('#L200')
    press('E')
    expect(location.hash).toBe('#L100')
  })

  it('does not jump when n is typed into the search box', async () => {
    const { wrapper, source } = mountApp('?q=line')
    await start(wrapper)
    source.emit(50)
    await settle()

    wrapper
      .get('[data-test=search]')
      .element.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', bubbles: true }))
    expect(location.hash).toBe('')

    press('n')
    expect(location.hash).toBe('#L1')
  })

  it('opens the shortcut help with ? and closes it with Escape', async () => {
    const { wrapper } = mountApp()
    press('?')
    await flushPromises()
    expect(wrapper.find('[data-test=shortcut-help]').exists()).toBe(true)

    wrapper
      .get('[data-test=shortcut-help]')
      .element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flushPromises()
    expect(wrapper.find('[data-test=shortcut-help]').exists()).toBe(false)
  })

  it('shortcuts do nothing while the help dialog is open', async () => {
    const { wrapper, source } = mountApp()
    await start(wrapper)
    source.emit(350)
    await settle()
    press('?')
    await flushPromises()
    press('e')
    expect(location.hash).toBe('')
    expect(wrapper.find('[data-test=shortcut-help]').exists()).toBe(true)
  })

  it('/ focuses the search box', async () => {
    const { wrapper, source } = mountApp()
    await start(wrapper)
    source.emit(10)
    await settle()
    press('/')
    await flushPromises()
    expect(document.activeElement).toBe(wrapper.get('[data-test=search]').element)
  })

  it('Esc in the search box clears the keyword and leaves the box', async () => {
    const { wrapper, source } = mountApp('?q=line')
    await start(wrapper)
    source.emit(10)
    await settle()
    const box = wrapper.get('[data-test=search]').element as HTMLInputElement
    box.focus()
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await settle()
    expect(box.value).toBe('')
    expect(document.activeElement).not.toBe(box)
    expect(location.search).toBe('')
  })

  it('n and N move between search results in both directions', async () => {
    const { wrapper, source } = mountApp('?q=line')
    await start(wrapper)
    source.emit(50)
    await settle()
    press('n')
    press('n')
    expect(location.hash).toBe('#L2')
    press('N')
    expect(location.hash).toBe('#L1')
  })

  it('G jumps to the latest line and resumes following', async () => {
    const { wrapper, source } = mountApp()
    await start(wrapper)
    source.emit(350)
    await settle()
    press('e')
    await flushPromises()
    expect(wrapper.get('[data-test=follow-status]').text()).toBe('已暫停自動捲動')

    press('G')
    await flushPromises()
    expect(wrapper.get('[data-test=follow-status]').text()).toBe('跟隨中')
  })
})
