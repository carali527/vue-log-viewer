import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { mount, type VueWrapper } from '@vue/test-utils'
import { FOLLOW_INTERVAL_MS } from '@/composables/useFollow'
import type { LogLine } from '@/core/logLine'
import { liveLines } from '../../__tests__/liveLines'
import LogView from '../LogView.vue'

// 這組測試是「沒有操作時不能自己停下來」的主要防護。每一種會造成誤判的
// 錯誤寫法都有一個對應的測試。

const ROW = 20
const VIEWPORT = 600

const line = (seq: number): LogLine => ({ seq, ts: 0, level: 'INFO', text: `line ${seq}` })

let lines: LogLine[]
let changed: () => void
let wrapper: VueWrapper
let scroller: HTMLElement

beforeEach(async () => {
  vi.useFakeTimers()
  // jsdom 沒有版面配置：給捲動容器一個高度，內容高度取自 spacer。
  // scrollTo 由 src/__tests__/setup.ts 補上。
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(VIEWPORT)
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return parseFloat(this.querySelector<HTMLElement>('.spacer')?.style.height ?? '0')
  })

  const live = liveLines(Array.from({ length: 1_000 }, (_, i) => line(i)))
  lines = live.lines
  changed = live.changed
  wrapper = mount(LogView, {
    props: { lines: live.visible, render: 'virtual', query: '' },
    attachTo: document.body,
  })
  scroller = wrapper.get('[data-test=log-scroller]').element as HTMLElement
  await settle()
})

afterEach(() => {
  wrapper.unmount()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const scrollTo = (element: HTMLElement, top: number) => element.scrollTo({ top })

const bottom = () => lines.length * ROW - VIEWPORT
/** 畫面上是否在跟隨：暫停時才會出現「回到最新」。 */
async function following(): Promise<boolean> {
  await nextTick()
  return !wrapper.find('[data-test=jump-to-latest]').exists()
}

async function settle(ms = FOLLOW_INTERVAL_MS): Promise<void> {
  await nextTick()
  await vi.advanceTimersByTimeAsync(ms)
  await nextTick()
}

const lastEmitted = () => {
  const events = wrapper.emitted('update:following') ?? []
  return events[events.length - 1]
}

/** 新增行（可選擇同時截斷前面的行），不推進時間。 */
async function append(count: number, drop = 0): Promise<void> {
  const next = lines[lines.length - 1]!.seq + 1
  for (let i = 0; i < count; i++) lines.push(line(next + i))
  if (drop > 0) lines.splice(0, drop)
  changed()
  await nextTick()
  await nextTick()
}

function wheelUp(px: number): void {
  scroller.dispatchEvent(new WheelEvent('wheel', { deltaY: -px }))
  scrollTo(scroller, scroller.scrollTop - px)
}

describe('auto-follow', () => {
  it('follows the newest line while nobody touches anything', async () => {
    expect(scroller.scrollTop).toBe(bottom())
    for (let i = 0; i < 20; i++) {
      await append(50)
      await settle()
      expect(await following()).toBe(true)
      expect(scroller.scrollTop).toBe(bottom())
    }
  })

  // 錯誤寫法 1：以「不在底部」判斷。
  it('keeps following when new rows arrive between two follow scrolls', async () => {
    await settle()
    await append(50)
    expect(scroller.scrollTop).toBe(bottom())
    // 頻率上限內又來了新的列：畫面暫時不在底部，期間發生任何捲動事件都不能暫停。
    await append(50)
    expect(scroller.scrollTop).toBeLessThan(bottom())
    scroller.dispatchEvent(new Event('scroll'))
    expect(await following()).toBe(true)
    await settle()
    expect(scroller.scrollTop).toBe(bottom())
  })

  // 錯誤寫法 2：以「捲動位置往上移」判斷。
  it('keeps following when the position moves up a few pixels on its own', async () => {
    await append(50)
    await settle()
    scrollTo(scroller, scroller.scrollTop - ROW * 3)
    expect(await following()).toBe(true)
    await append(10)
    await settle()
    expect(scroller.scrollTop).toBe(bottom())
  })

  // 錯誤寫法 3：「回到最新」沒有清除輸入的時間窗。
  it('keeps following after jump to latest even if the wheel input was a moment ago', async () => {
    wheelUp(400)
    expect(await following()).toBe(false)
    await wrapper.get('[data-test=jump-to-latest]').trigger('click')
    expect(scroller.scrollTop).toBe(bottom())
    // 還在滾輪輸入後的 500 ms 內，捲動位置又被微調往上。
    vi.advanceTimersByTime(50)
    scrollTo(scroller, scroller.scrollTop - ROW * 3)
    expect(await following()).toBe(true)
  })

  it('pauses when the wheel scrolls up and counts new lines', async () => {
    wheelUp(400)
    expect(await following()).toBe(false)
    const reading = scroller.scrollTop
    await append(1_240)
    await settle()
    expect(scroller.scrollTop).toBe(reading)
    expect(wrapper.get('[data-test=jump-to-latest]').text()).toBe('回到最新 · 1,240 行新內容')
  })

  it('emits the follow state for the toolbar', async () => {
    wheelUp(400)
    await nextTick()
    expect(lastEmitted()).toEqual([false])
    await wrapper.get('[data-test=jump-to-latest]').trigger('click')
    expect(lastEmitted()).toEqual([true])
  })

  it('pauses on keys that scroll up, but not on other keys', async () => {
    scroller.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }))
    scrollTo(scroller, scroller.scrollTop - 400)
    expect(await following()).toBe(true)
    await settle()

    scroller.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageUp' }))
    scrollTo(scroller, scroller.scrollTop - 400)
    expect(await following()).toBe(false)
  })

  it('does not count a wheel scroll down as scrolling up', async () => {
    scrollTo(scroller, scroller.scrollTop - 400)
    scroller.dispatchEvent(new WheelEvent('wheel', { deltaY: 100 }))
    scrollTo(scroller, scroller.scrollTop - 10)
    expect(await following()).toBe(true)
  })

  it('does not count input from more than 500 ms ago', async () => {
    scroller.dispatchEvent(new WheelEvent('wheel', { deltaY: -100 }))
    vi.advanceTimersByTime(600)
    scrollTo(scroller, scroller.scrollTop - 400)
    expect(await following()).toBe(true)
  })

  it('resumes when the user scrolls back to the bottom', async () => {
    wheelUp(400)
    await append(100)
    expect(await following()).toBe(false)
    scrollTo(scroller, bottom())
    expect(await following()).toBe(true)
    await append(10)
    await settle()
    expect(scroller.scrollTop).toBe(bottom())
  })

  it('keeps the reading position when old lines are trimmed while paused', async () => {
    wheelUp(4_000)
    const firstVisible = Math.floor(scroller.scrollTop / ROW)
    const seqInView = lines[firstVisible]!.seq
    await append(300, 200)
    await settle()
    expect(await following()).toBe(false)
    // 同一行仍在同一個位置。
    expect(lines[Math.floor(scroller.scrollTop / ROW)]!.seq).toBe(seqInView)
  })

  it('goes back to following after the stream is cleared', async () => {
    wheelUp(400)
    lines.length = 0
    changed()
    await nextTick()
    await settle()
    expect(await following()).toBe(true)
  })

  it('jumps to the newest match when told to, as after a filter change', async () => {
    wheelUp(4_000)
    expect(await following()).toBe(false)
    // 篩選後只剩一部分的行。
    lines.splice(0, lines.length, ...lines.filter((entry) => entry.seq % 10 === 0))
    changed()
    await nextTick()
    ;(wrapper.vm as unknown as { jumpToLatest(): void }).jumpToLatest()
    await settle()
    expect(await following()).toBe(true)
    expect(scroller.scrollTop).toBe(bottom())
  })
})
