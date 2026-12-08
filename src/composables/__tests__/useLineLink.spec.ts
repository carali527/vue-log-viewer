import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { effectScope, nextTick, ref, type EffectScope } from 'vue'
import { BURST_MS, useLineLink, WAIT_NOTICE_MS } from '@/composables/useLineLink'
import type { LogStore } from '@/composables/logStore'
import { useLogBuffer } from '@/composables/useLogBuffer'
import type { BufferCap } from '@/core/logBuffer'
import type { LogLine } from '@/core/logLine'

const line = (seq: number): LogLine => ({ seq, ts: 0, level: 'INFO', text: `line ${seq}` })

let scope: EffectScope | undefined

beforeEach(() => {
  vi.useFakeTimers()
  history.replaceState(null, '', '/')
})

afterEach(() => {
  // 停止 scope 會移除視窗上的監聽器。
  scope?.stop()
  scope = undefined
  vi.restoreAllMocks()
  vi.useRealTimers()
  history.replaceState(null, '', '/')
})

interface Harness {
  store: LogStore
  link: ReturnType<typeof useLineLink>
  revealed: number[]
  syncQuery: Mock<() => void>
}

function setup(
  options: { cap?: BufferCap; visible?: (seq: number) => boolean; ready?: () => boolean } = {},
): Harness {
  const store = useLogBuffer(options.cap ?? null)
  const revealed: number[] = []
  const syncQuery = vi.fn<() => void>()
  scope = effectScope()
  const link = scope.run(() =>
    useLineLink({
      store,
      ready: options.ready ?? (() => true),
      reveal: (seq) => {
        revealed.push(seq)
        return options.visible?.(seq) ?? true
      },
      syncQuery,
    }),
  )!
  return { store, link, revealed, syncQuery }
}

async function append(store: LogStore, from: number, count: number): Promise<void> {
  store.append(Array.from({ length: count }, (_, i) => line(from + i)))
  await nextTick()
}

/** 讓 navigator.clipboard 的 Promise 跑完。 */
async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 5; i++) await Promise.resolve()
}

describe('opening a line link', () => {
  it('waits for the line to appear, then reveals it once', async () => {
    history.replaceState(null, '', '/#L5')
    const { store, link, revealed } = setup()
    await append(store, 0, 3)
    expect(revealed).toEqual([])
    expect(link.hasPending()).toBe(true)

    await append(store, 3, 5)
    expect(revealed).toEqual([4])
    expect(link.hasPending()).toBe(false)
    expect(link.selection.value).toEqual({ from: 4, to: 4 })
  })

  it('reveals a line once the list mounts, even if the lines arrived before it', async () => {
    history.replaceState(null, '', '/#L2')
    const listReady = ref(false)
    const { store, link, revealed } = setup({ ready: () => listReady.value })
    await append(store, 0, 5)
    expect(revealed).toEqual([])
    expect(link.hasPending()).toBe(true)

    listReady.value = true
    await nextTick()
    expect(revealed).toEqual([1])
    expect(link.hasPending()).toBe(false)
  })

  it('shows a notice after ten seconds of waiting, and cancel removes the link', () => {
    history.replaceState(null, '', '/#L100')
    const { link } = setup()
    vi.advanceTimersByTime(WAIT_NOTICE_MS - 1)
    expect(link.notice.value).toBeNull()
    vi.advanceTimersByTime(1)
    expect(link.notice.value).toEqual({ kind: 'waiting', line: 100 })

    link.cancel()
    expect(link.notice.value).toBeNull()
    expect(link.selection.value).toBeNull()
    expect(location.hash).toBe('')
  })

  it('reports a line that has already been dropped from the buffer', async () => {
    history.replaceState(null, '', '/#L2')
    const { store, link } = setup({ cap: { keep: 2, slack: 1 } })
    await append(store, 0, 10)
    expect(link.notice.value).toEqual({ kind: 'truncated', line: 2, earliest: 9 })
    expect(link.hasPending()).toBe(false)
  })

  it('keeps the line pending while a filter hides it, and reveals it after the filter changes', async () => {
    history.replaceState(null, '', '/#L3')
    let visible = false
    const { store, link, revealed } = setup({ visible: () => visible })
    await append(store, 0, 5)
    expect(link.notice.value).toEqual({ kind: 'filtered', line: 3 })
    expect(revealed).toEqual([2])
    expect(link.hasPending()).toBe(true)

    visible = true
    link.resolve()
    expect(link.notice.value).toBeNull()
    expect(link.hasPending()).toBe(false)
  })

  it('treats an invalid hash as no selection', () => {
    history.replaceState(null, '', '/#L0')
    const { link } = setup()
    expect(link.selection.value).toBeNull()
    expect(link.hasPending()).toBe(false)
  })
})

describe('clicking line numbers', () => {
  let writeText: Mock<(text: string) => Promise<void>>

  beforeEach(() => {
    writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  })

  afterEach(() => {
    Reflect.deleteProperty(navigator, 'clipboard')
  })

  it('selects the line, writes it to the hash, and copies the link', async () => {
    const { link } = setup()
    link.pick(4, false)
    expect(location.hash).toBe('#L5')
    expect(link.selection.value).toEqual({ from: 4, to: 4 })

    await flushMicrotasks()
    expect(writeText).toHaveBeenCalledWith(location.href)
    expect(link.message.value).toBe('已複製連結')
  })

  it('reports a failed copy and keeps the new hash', async () => {
    writeText.mockRejectedValue(new Error('denied'))
    const { link } = setup()
    link.pick(4, false)
    await flushMicrotasks()
    expect(link.message.value).toBe('無法複製，網址已更新')
    expect(location.hash).toBe('#L5')
  })

  it('extends a Shift click from the last plain click, in either direction', () => {
    const { link } = setup()
    link.pick(10, false)
    link.pick(7, true)
    expect(link.selection.value).toEqual({ from: 7, to: 10 })
    expect(location.hash).toBe('#L8-L11')

    link.pick(12, true)
    expect(link.selection.value).toEqual({ from: 10, to: 12 })
  })

  it('replaces the history entry for consecutive clicks, and adds one after a pause', () => {
    let now = 0
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    const { link } = setup()
    const before = history.length

    link.pick(1, false)
    now += BURST_MS - 1_000
    link.pick(2, false)
    expect(history.length).toBe(before + 1)

    now += BURST_MS + 1
    link.pick(3, false)
    expect(history.length).toBe(before + 2)
    expect(location.hash).toBe('#L4')
  })

  it('selects the line of the entry you go back to', () => {
    let now = 0
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    const { link, syncQuery } = setup()
    const before = history.length

    link.pick(1, false)
    now += BURST_MS + 1
    link.pick(5, false)
    // 隔了一段時間的兩次點選，各自佔一筆紀錄。
    expect(history.length).toBe(before + 2)
    expect(location.hash).toBe('#L6')

    // 上一頁：瀏覽器把網址換回前一筆紀錄的 hash，然後送出 popstate。
    history.replaceState(null, '', '/#L2')
    window.dispatchEvent(new PopStateEvent('popstate'))
    expect(link.selection.value).toEqual({ from: 1, to: 1 })
    expect(syncQuery).toHaveBeenCalled()

    history.replaceState(null, '', '/')
    window.dispatchEvent(new PopStateEvent('popstate'))
    expect(link.selection.value).toBeNull()
  })
})
