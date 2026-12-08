import { describe, expect, it } from 'vitest'
import { Batcher, type BatchScheduler } from '../batcher'

/** 幀與計時器只在測試指示時才觸發的 scheduler。 */
class ManualScheduler implements BatchScheduler {
  private next = 1
  frames = new Map<number, () => void>()
  timers = new Map<number, { callback: () => void; ms: number }>()

  requestFrame(callback: () => void): number {
    const handle = this.next++
    this.frames.set(handle, callback)
    return handle
  }
  cancelFrame(handle: number): void {
    this.frames.delete(handle)
  }
  setTimer(callback: () => void, ms: number): number {
    const handle = this.next++
    this.timers.set(handle, { callback, ms })
    return handle
  }
  clearTimer(handle: number): void {
    this.timers.delete(handle)
  }

  fireFrame(): void {
    const frames = [...this.frames.values()]
    this.frames.clear()
    for (const callback of frames) callback()
  }
  fireTimers(): void {
    const timers = [...this.timers.values()]
    this.timers.clear()
    for (const { callback } of timers) callback()
  }
}

function setup(options: { maxItems?: number } = {}) {
  const scheduler = new ManualScheduler()
  const flushed: number[][] = []
  const batcher = new Batcher<number>((items) => flushed.push(items), { scheduler, ...options })
  return { scheduler, flushed, batcher }
}

describe('Batcher', () => {
  it('writes everything that arrived before the next frame in one call', () => {
    const { scheduler, flushed, batcher } = setup()
    batcher.push([1, 2])
    batcher.push([3])
    expect(flushed).toEqual([])
    scheduler.fireFrame()
    expect(flushed).toEqual([[1, 2, 3]])
  })

  it('writes after 250 ms when no frame ever comes, as in a hidden tab', () => {
    const { scheduler, flushed, batcher } = setup()
    batcher.push([1, 2, 3])
    expect([...scheduler.timers.values()][0]?.ms).toBe(250)
    scheduler.fireTimers()
    expect(flushed).toEqual([[1, 2, 3]])
  })

  it('writes right away once 10,000 items are waiting', () => {
    const { flushed, batcher } = setup()
    batcher.push(Array.from({ length: 9_999 }, (_, i) => i))
    expect(flushed).toHaveLength(0)
    batcher.push([9_999])
    expect(flushed).toHaveLength(1)
    expect(flushed[0]).toHaveLength(10_000)
  })

  it('cancels the other triggers after a write', () => {
    const { scheduler, flushed, batcher } = setup()
    batcher.push([1])
    scheduler.fireFrame()
    expect(scheduler.timers.size).toBe(0)
    batcher.push([2])
    scheduler.fireTimers()
    expect(scheduler.frames.size).toBe(0)
    expect(flushed).toEqual([[1], [2]])
  })

  it('schedules one frame and one timer however many pushes come in', () => {
    const { scheduler, batcher } = setup()
    for (let i = 0; i < 100; i++) batcher.push([i])
    expect(scheduler.frames.size).toBe(1)
    expect(scheduler.timers.size).toBe(1)
  })

  it('drops waiting items on clear', () => {
    const { scheduler, flushed, batcher } = setup()
    batcher.push([1, 2])
    batcher.clear()
    scheduler.fireFrame()
    scheduler.fireTimers()
    expect(flushed).toEqual([])
    expect(batcher.pending).toBe(0)
  })

  it('stops writing after dispose', () => {
    const { scheduler, flushed, batcher } = setup()
    batcher.push([1])
    batcher.dispose()
    batcher.push([2])
    scheduler.fireFrame()
    scheduler.fireTimers()
    expect(flushed).toEqual([])
    expect(scheduler.frames.size).toBe(0)
    expect(scheduler.timers.size).toBe(0)
  })
})
