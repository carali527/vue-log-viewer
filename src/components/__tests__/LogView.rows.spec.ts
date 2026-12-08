import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { mount, type VueWrapper } from '@vue/test-utils'
import type { LogLine } from '@/core/logLine'
import { liveLines } from '../../__tests__/liveLines'
import LogView from '../LogView.vue'

const ROW = 20
const VIEWPORT = 600
/** 展開後的列高。 */
const EXPANDED = 60

const line = (seq: number, text: string): LogLine => ({ seq, ts: 0, level: 'INFO', text })

let wrappers: VueWrapper[] = []

beforeEach(() => {
  // jsdom 沒有版面配置：給捲動容器一個高度，virtualizer 才會算出可視範圍。
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(VIEWPORT)
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return parseFloat(this.querySelector<HTMLElement>('.spacer')?.style.height ?? '0')
  })
  // virtualizer 用捲動容器的矩形算可視範圍；只給捲動容器一個高度。
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    const height = this.classList.contains('scroller') ? VIEWPORT : 0
    return {
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      width: 800,
      height,
      right: 800,
      bottom: height,
      toJSON: () => ({}),
    } as DOMRect
  })
  // 展開的列量起來比較高，其他列是預設高度。
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.classList.contains('expanded') ? EXPANDED : ROW
  })
})

afterEach(() => {
  for (const wrapper of wrappers) wrapper.unmount()
  wrappers = []
  vi.restoreAllMocks()
})

async function mountView(
  lines: LogLine[],
  options: { render?: 'virtual' | 'all'; rows?: 'fixed' | 'measure'; query?: string } = {},
) {
  const live = liveLines(lines)
  const wrapper = mount(LogView, {
    props: {
      lines: live.visible,
      render: options.render ?? 'virtual',
      rows: options.rows ?? 'measure',
      query: options.query ?? '',
      selected: null,
    },
    attachTo: document.body,
  })
  wrappers.push(wrapper)
  await flush()
  return wrapper
}

/** 等 virtualizer 量完、畫面重新渲染。 */
async function flush(): Promise<void> {
  for (let i = 0; i < 3; i++) await nextTick()
}

function rowAt(wrapper: VueWrapper, seq: number) {
  return wrapper
    .findAll('[data-test=log-row]')
    .find((row) => row.get('.line-number').text() === String(seq + 1))
}

function offsetOf(wrapper: VueWrapper, seq: number): number {
  const style = rowAt(wrapper, seq)?.attributes('style') ?? ''
  const match = /translateY\((-?\d+(?:\.\d+)?)px\)/.exec(style)
  return match ? Number(match[1]) : Number.NaN
}

describe('ANSI 色碼', () => {
  it('色碼變成帶 class 的片段，色碼本身不出現在文字裡', async () => {
    const wrapper = await mountView([line(0, '\x1b[31mred\x1b[0m plain')])
    const message = wrapper.get('[data-test=log-row] .message')
    expect(message.text()).toBe('red plain')
    expect(message.get('.ansi-31').text()).toBe('red')
  })

  it('看起來像 HTML 的文字以文字顯示，不會產生元素', async () => {
    const wrapper = await mountView([line(0, '\x1b[33m<img src=x onerror=alert(1)>\x1b[0m')])
    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.get('[data-test=log-row] .message').text()).toBe('<img src=x onerror=alert(1)>')
  })

  it('關鍵字跨過色碼也能標出，每一段各自標記', async () => {
    const wrapper = await mountView([line(0, '\x1b[31mERR\x1b[0mOR here')], { query: 'error' })
    expect(wrapper.findAll('mark').map((mark) => mark.text())).toEqual(['ERR', 'OR'])
    expect(wrapper.get('mark').classes()).toContain('ansi-31')
  })
})

describe('超長行', () => {
  const long = 'a'.repeat(1200)

  it('預設只顯示前 500 字元，並提供展開按鈕（字數不含色碼）', async () => {
    const wrapper = await mountView([line(0, long)])
    const row = wrapper.get('[data-test=log-row]')
    expect(row.get('.message').text()).toHaveLength(500)
    expect(row.get('.expand').text()).toBe('展開（共 1,200 字元）')
  })

  it('按展開顯示全文，再按收合回到截斷', async () => {
    const wrapper = await mountView([line(0, long)])
    await wrapper.get('[data-test=expand-line]').trigger('click')
    await flush()
    const row = wrapper.get('[data-test=log-row]')
    expect(row.get('.message').text()).toHaveLength(1200)
    expect(row.classes()).toContain('expanded')
    expect(row.get('.expand').text()).toBe('收合')

    await wrapper.get('[data-test=expand-line]').trigger('click')
    await flush()
    expect(wrapper.get('[data-test=log-row]').get('.message').text()).toHaveLength(500)
  })

  it('展開後下一列緊接在它下面，不重疊', async () => {
    const wrapper = await mountView([line(0, long), line(1, 'second'), line(2, 'third')])
    await flush()
    expect(offsetOf(wrapper, 1)).toBe(ROW)
    expect(offsetOf(wrapper, 2)).toBe(2 * ROW)

    await wrapper.get('[data-test=expand-line]').trigger('click')
    await flush()
    expect(offsetOf(wrapper, 0)).toBe(0)
    expect(offsetOf(wrapper, 1)).toBe(EXPANDED)
    expect(offsetOf(wrapper, 2)).toBe(EXPANDED + ROW)
  })

  it('rows=fixed 時不提供展開，超長行保留全文交給省略號', async () => {
    const wrapper = await mountView([line(0, long)], { rows: 'fixed' })
    const row = wrapper.get('[data-test=log-row]')
    expect(wrapper.find('[data-test=expand-line]').exists()).toBe(false)
    expect(row.get('.message').text()).toHaveLength(1200)
  })

  it('render=all 時不提供展開', async () => {
    const wrapper = await mountView([line(0, long)], { render: 'all' })
    expect(wrapper.find('[data-test=expand-line]').exists()).toBe(false)
  })
})
