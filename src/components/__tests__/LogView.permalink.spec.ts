import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { mount, type VueWrapper } from '@vue/test-utils'
import { FOLLOW_INTERVAL_MS } from '@/composables/useFollow'
import type { SeqRange } from '@/core/lineRange'
import type { LogLine } from '@/core/logLine'
import { liveLines } from '../../__tests__/liveLines'
import LogView from '../LogView.vue'

const ROW = 20
const VIEWPORT = 600

const line = (seq: number): LogLine => ({ seq, ts: 0, level: 'INFO', text: `line ${seq}` })

/** 從 0 開始，每隔 `step` 一行。 */
const rows = (count: number, step = 1): LogLine[] =>
  Array.from({ length: count }, (_, i) => line(i * step))

let wrappers: VueWrapper[] = []

beforeEach(() => {
  vi.useFakeTimers()
  // jsdom 沒有版面配置：給捲動容器一個高度與內容高度，virtualizer 才會算出可視範圍。
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(VIEWPORT)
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
    height: VIEWPORT,
    right: 800,
    bottom: VIEWPORT,
    toJSON: () => ({}),
  } as DOMRect)
})

afterEach(() => {
  for (const wrapper of wrappers) wrapper.unmount()
  wrappers = []
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function mountView(
  lines: LogLine[],
  render: 'virtual' | 'all' = 'virtual',
  selected: SeqRange | null = null,
) {
  const live = liveLines(lines)
  const wrapper = mount(LogView, {
    props: { lines: live.visible, render, query: '', selected },
    attachTo: document.body,
  })
  wrappers.push(wrapper)
  const scroller = wrapper.get('[data-test=log-scroller]').element as HTMLElement
  return { wrapper, scroller }
}

async function settle(): Promise<void> {
  await nextTick()
  await vi.advanceTimersByTimeAsync(FOLLOW_INTERVAL_MS)
  await nextTick()
}

function reveal(wrapper: VueWrapper, seq: number): boolean {
  return (wrapper.vm as unknown as { revealSeq(seq: number): boolean }).revealSeq(seq)
}

function rowWithText(wrapper: VueWrapper, text: string) {
  return wrapper.findAll('[data-test=log-row]').find((row) => row.get('.message').text() === text)
}

describe('revealing a line', () => {
  it('scrolls the line near the middle of the view and pauses following', async () => {
    const { wrapper, scroller } = mountView(rows(1_000))
    await settle()
    expect(reveal(wrapper, 500)).toBe(true)
    await settle()

    // 第 500 行大約在畫面中央：上方約半個畫面。
    expect(scroller.scrollTop).toBeGreaterThan(500 * ROW - VIEWPORT)
    expect(scroller.scrollTop).toBeLessThan(500 * ROW)
    expect(wrapper.find('[data-test=jump-to-latest]').exists()).toBe(true)
    expect(rowWithText(wrapper, 'line 500')).toBeDefined()
  })

  it('stays where it was revealed while new lines arrive', async () => {
    const live = liveLines(rows(1_000))
    const wrapper = mount(LogView, {
      props: { lines: live.visible, render: 'virtual', query: '' },
      attachTo: document.body,
    })
    wrappers.push(wrapper)
    const scroller = wrapper.get('[data-test=log-scroller]').element as HTMLElement
    await settle()
    reveal(wrapper, 500)
    await settle()
    const before = scroller.scrollTop

    const next = live.lines.length
    for (let i = 0; i < 300; i++) live.lines.push(line(next + i))
    live.changed()
    await settle()
    expect(scroller.scrollTop).toBe(before)
  })

  it('highlights the selected range', async () => {
    const { wrapper } = mountView(rows(1_000), 'virtual', { from: 300, to: 301 })
    await settle()
    reveal(wrapper, 300)
    await settle()
    expect(rowWithText(wrapper, 'line 300')?.classes()).toContain('selected')
    expect(rowWithText(wrapper, 'line 301')?.classes()).toContain('selected')
    expect(rowWithText(wrapper, 'line 302')?.classes()).not.toContain('selected')
  })

  it('scrolls the same way when every row is rendered', async () => {
    const { wrapper, scroller } = mountView(rows(1_000), 'all')
    await settle()
    expect(reveal(wrapper, 900)).toBe(true)
    await settle()
    expect(scroller.scrollTop).toBe(900 * ROW - (VIEWPORT - ROW) / 2)
    expect(wrapper.find('[data-test=jump-to-latest]').exists()).toBe(true)
  })

  it('returns false for a line the view does not have, and does not move', async () => {
    // 只有偶數行：第 3 行在篩選後看不到。
    const { wrapper, scroller } = mountView(rows(100, 2))
    await settle()
    const before = scroller.scrollTop
    expect(reveal(wrapper, 3)).toBe(false)
    await settle()
    expect(scroller.scrollTop).toBe(before)
    expect(wrapper.find('[data-test=jump-to-latest]').exists()).toBe(false)
  })

  it('stays paused when the target is near the end and the view clamps to the bottom', async () => {
    const live = liveLines(rows(500))
    const wrapper = mount(LogView, {
      props: { lines: live.visible, render: 'virtual', query: '' },
      attachTo: document.body,
    })
    wrappers.push(wrapper)
    const scroller = wrapper.get('[data-test=log-scroller]').element as HTMLElement
    await settle()

    // 第 499 行置中時位置會超過底部，所以被夾到最底。
    expect(reveal(wrapper, 499)).toBe(true)
    // 瀏覽器的捲動事件是非同步的，暫停之後才送達，這時位置已經在底部。
    scroller.dispatchEvent(new Event('scroll'))
    await settle()
    expect(wrapper.find('[data-test=jump-to-latest]').exists()).toBe(true)

    // 之後新進來的行不會把畫面拉走。
    const before = scroller.scrollTop
    for (let i = 0; i < 200; i++) live.lines.push(line(500 + i))
    live.changed()
    await settle()
    expect(scroller.scrollTop).toBe(before)
    expect(wrapper.find('[data-test=jump-to-latest]').exists()).toBe(true)
  })
})

describe('clicking a line number', () => {
  it('emits the line and whether Shift was held', async () => {
    const { wrapper } = mountView(rows(100))
    await settle()
    const button = wrapper.get('[data-test=log-row] button.line-number')
    const seq = Number(button.text()) - 1
    await button.trigger('click')
    await button.trigger('click', { shiftKey: true })
    expect(wrapper.emitted('lineClick')).toEqual([
      [seq, false],
      [seq, true],
    ])
  })
})
