import { describe, expect, it } from 'vitest'
import { FrameHistogram, FrameSampler, percentile } from '../frameSampler'
import { RateCounter } from '../rateCounter'

describe('percentile', () => {
  it('uses the nearest rank', () => {
    const values = Array.from({ length: 100 }, (_, i) => i + 1)
    expect(percentile(values, 0.5)).toBe(50)
    expect(percentile(values, 0.95)).toBe(95)
    expect(percentile(values, 1)).toBe(100)
    expect(percentile([7], 0.95)).toBe(7)
  })

  it('returns NaN for no values', () => {
    expect(percentile([], 0.5)).toBeNaN()
  })
})

describe('FrameSampler', () => {
  function run(sampler: FrameSampler, durations: number[], start = 0): number {
    let t = start
    sampler.frame(t)
    for (const d of durations) {
      t += d
      sampler.frame(t)
    }
    return t
  }

  it('reports p50 and p95 of the time between frames', () => {
    const sampler = new FrameSampler(60_000)
    // 95 個順暢的幀，5 個慢的。
    const end = run(sampler, [...Array<number>(95).fill(16), ...Array<number>(5).fill(100)])
    const stats = sampler.stats(end)
    expect(stats).toEqual({ count: 100, p50: 16, p95: 16, max: 100 })
  })

  it('lets slow frames show in p95 once they are more than 5%', () => {
    const sampler = new FrameSampler(60_000)
    const end = run(sampler, [...Array<number>(90).fill(16), ...Array<number>(10).fill(100)])
    expect(sampler.stats(end)?.p95).toBe(100)
  })

  it('only keeps frames inside the sliding window', () => {
    const sampler = new FrameSampler(5_000)
    // 先 10 秒的慢幀，再約 6 秒的順暢幀。
    let t = run(sampler, Array<number>(100).fill(100))
    t = run(sampler, Array<number>(400).fill(16), t)
    sampler.interrupt()
    const stats = sampler.stats(t)
    expect(stats?.max).toBe(16)
    expect(stats?.count).toBeLessThanOrEqual(Math.ceil(5_000 / 16))
  })

  it('returns null when the window is empty', () => {
    const sampler = new FrameSampler(5_000)
    run(sampler, [16, 16, 16])
    expect(sampler.stats(10_000)).toBeNull()
  })

  it('does not count the gap while the tab was hidden', () => {
    const sampler = new FrameSampler(60_000)
    const t = run(sampler, [16, 16, 16])
    sampler.interrupt()
    // 分頁 20 秒後回到前景。
    run(sampler, [16, 16], t + 20_000)
    expect(sampler.stats(t + 20_100)?.max).toBe(16)
  })

  it('returns the most recent frame times in order', () => {
    const sampler = new FrameSampler(60_000)
    run(sampler, [10, 20, 30, 40])
    expect(sampler.recent(2)).toEqual([30, 40])
    expect(sampler.recent(10)).toEqual([10, 20, 30, 40])
  })
})

describe('FrameHistogram', () => {
  it('gives the same p50, p95 and max as the kept frames, to the millisecond', () => {
    const histogram = new FrameHistogram()
    let t = 0
    histogram.frame(t)
    for (const d of [...Array<number>(95).fill(16), ...Array<number>(5).fill(100)]) {
      t += d
      histogram.frame(t)
    }
    expect(histogram.stats()).toEqual({ count: 100, p50: 16, p95: 16, max: 100 })
  })

  it('keeps the same size however many frames it sees', () => {
    const histogram = new FrameHistogram()
    let t = 0
    histogram.frame(t)
    for (let i = 0; i < 300_000; i++) {
      t += 16.7
      histogram.frame(t)
    }
    expect(histogram.stats()?.count).toBe(300_000)
  })

  it('returns null with no frames, and forgets everything on reset', () => {
    const histogram = new FrameHistogram()
    expect(histogram.stats()).toBeNull()
    histogram.frame(0)
    histogram.frame(16)
    histogram.reset()
    expect(histogram.stats()).toBeNull()
  })
})

describe('RateCounter', () => {
  it('sums the counts of the last second', () => {
    const counter = new RateCounter(1_000)
    for (let t = 0; t <= 2_000; t += 50) counter.add(500, t)
    expect(counter.perSecond(2_000)).toBe(10_000)
  })

  it('drops counts older than the window', () => {
    const counter = new RateCounter(1_000)
    counter.add(5_000, 0)
    counter.add(100, 900)
    expect(counter.perSecond(950)).toBe(5_100)
    expect(counter.perSecond(1_500)).toBe(100)
    expect(counter.perSecond(5_000)).toBe(0)
  })
})
