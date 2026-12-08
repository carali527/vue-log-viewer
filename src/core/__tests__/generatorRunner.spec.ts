import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { normalizeParams, type GeneratorParams } from '../generatorParams'
import { createGeneratorRunner } from '../generatorRunner'
import type { LogLine } from '../logLine'

function setup(params: Partial<GeneratorParams> = {}) {
  const batches: LogLine[][] = []
  const runner = createGeneratorRunner({
    params: normalizeParams(params),
    emit: (lines) => batches.push(lines),
    now: () => Date.now(),
    intervalMs: 50,
  })
  const lines = () => batches.flat()
  return { runner, batches, lines }
}

describe('createGeneratorRunner', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it.each([100, 1_000, 10_000, 50_000])('emits %i lines/s within 5%% over 10 s', (rate) => {
    const { runner, lines } = setup({ rate })
    runner.start()
    vi.advanceTimersByTime(10_000)
    expect(lines().length).toBeGreaterThanOrEqual(rate * 10 * 0.95)
    expect(lines().length).toBeLessThanOrEqual(rate * 10 * 1.05)
    runner.dispose()
  })

  it('emits one batch per tick instead of one message per line', () => {
    const { runner, batches } = setup({ rate: 10_000 })
    runner.start()
    vi.advanceTimersByTime(1_000)
    expect(batches.length).toBe(20)
    runner.dispose()
  })

  it('keeps seq continuous and unique across ticks and bursts', () => {
    const { runner, lines } = setup({ rate: 2_000, burst: true, burstEveryMs: 1_000 })
    runner.start()
    vi.advanceTimersByTime(5_000)
    const seqs = lines().map((line) => line.seq)
    expect(seqs).toEqual(Array.from({ length: seqs.length }, (_, i) => i))
    runner.dispose()
  })

  it('adds a burst on top of the normal rate', () => {
    const { runner, lines } = setup({
      rate: 1_000,
      burst: true,
      burstEveryMs: 2_000,
      burstLines: 5_000,
    })
    runner.start()
    vi.advanceTimersByTime(10_000)
    // 每秒 1,000 行跑 10 秒，加上五次突發。
    expect(lines().length).toBe(10_000 + 5 * 5_000)
    runner.dispose()
  })

  it('does not catch up on paused time', () => {
    const { runner, lines } = setup({ rate: 1_000 })
    runner.start()
    vi.advanceTimersByTime(1_000)
    runner.pause()
    vi.advanceTimersByTime(60_000)
    expect(lines().length).toBe(1_000)
    runner.resume()
    vi.advanceTimersByTime(1_000)
    expect(lines().length).toBe(2_000)
    runner.dispose()
  })

  it('skips a backlog longer than a second instead of flooding', () => {
    const { runner, batches } = setup({ rate: 1_000 })
    runner.start()
    vi.advanceTimersByTime(1_000)
    // 計時器 30 秒沒有觸發，就像被節流的背景分頁。
    vi.setSystemTime(Date.now() + 30_000)
    vi.advanceTimersByTime(50)
    expect(batches[batches.length - 1]?.length).toBe(1_000)
    runner.dispose()
  })

  it('applies a new rate from now on, without a spike', () => {
    const { runner, lines } = setup({ rate: 1_000 })
    runner.start()
    vi.advanceTimersByTime(5_000)
    runner.configure(normalizeParams({ rate: 10_000 }))
    vi.advanceTimersByTime(1_000)
    expect(lines().length).toBe(5_000 + 10_000)
    runner.dispose()
  })

  it('starts over from seq 0 with the same lines after reset', () => {
    const { runner, lines, batches } = setup({ rate: 1_000 })
    runner.start()
    vi.advanceTimersByTime(1_000)
    const before = lines().map(({ seq, text }) => ({ seq, text }))
    batches.length = 0
    runner.reset()
    vi.advanceTimersByTime(1_000)
    expect(lines().map(({ seq, text }) => ({ seq, text }))).toEqual(before)
    runner.dispose()
  })

  it('stops emitting after dispose', () => {
    const { runner, lines } = setup({ rate: 1_000 })
    runner.start()
    vi.advanceTimersByTime(500)
    runner.dispose()
    const count = lines().length
    vi.advanceTimersByTime(5_000)
    expect(lines().length).toBe(count)
  })
})
