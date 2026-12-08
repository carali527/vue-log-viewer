import { describe, expect, it } from 'vitest'
import { DEFAULT_PARAMS, normalizeParams } from '../generatorParams'
import { LogGenerator } from '../logGenerator'
import type { LogLine } from '../logLine'

const strip = (lines: LogLine[]) => lines.map(({ seq, level, text }) => ({ seq, level, text }))

describe('LogGenerator', () => {
  it('numbers lines from 0 without gaps across batches', () => {
    const generator = new LogGenerator(normalizeParams())
    const lines = [
      ...generator.next(500, 0, 50),
      ...generator.next(1, 50, 60),
      ...generator.next(999, 60, 100),
    ]
    expect(lines.map((line) => line.seq)).toEqual(Array.from({ length: 1500 }, (_, i) => i))
  })

  it('produces the same lines for the same seed and params', () => {
    const a = new LogGenerator(normalizeParams({ seed: 7 }))
    const b = new LogGenerator(normalizeParams({ seed: 7 }))
    expect(strip(a.next(2000, 0, 1000))).toEqual(strip(b.next(2000, 0, 1000)))
  })

  it('does not depend on how lines are split into batches', () => {
    const a = new LogGenerator(normalizeParams({ seed: 7 }))
    const b = new LogGenerator(normalizeParams({ seed: 7 }))
    const whole = a.next(1000, 0, 1000)
    const split = [...b.next(1, 0, 1), ...b.next(333, 1, 400), ...b.next(666, 400, 1000)]
    expect(strip(split)).toEqual(strip(whole))
  })

  it('produces different lines for a different seed', () => {
    const a = new LogGenerator(normalizeParams({ seed: 1 }))
    const b = new LogGenerator(normalizeParams({ seed: 2 }))
    expect(strip(a.next(100, 0, 100))).not.toEqual(strip(b.next(100, 0, 100)))
  })

  it('starts the same stream again after reset', () => {
    const generator = new LogGenerator(normalizeParams())
    const first = generator.next(300, 0, 100)
    generator.reset()
    expect(strip(generator.next(300, 0, 100))).toEqual(strip(first))
  })

  it('spreads timestamps over the batch interval', () => {
    const generator = new LogGenerator(normalizeParams())
    const lines = generator.next(4, 1000, 1040)
    expect(lines.map((line) => line.ts)).toEqual([1010, 1020, 1030, 1040])
  })

  it('follows the level weights', () => {
    const generator = new LogGenerator(normalizeParams())
    const lines = generator.next(100_000, 0, 1000)
    const total = Object.values(DEFAULT_PARAMS.levels).reduce((sum, weight) => sum + weight, 0)
    for (const [level, weight] of Object.entries(DEFAULT_PARAMS.levels)) {
      const share = lines.filter((line) => line.level === level).length / lines.length
      expect(share).toBeCloseTo(weight / total, 2)
    }
  })

  it('produces long lines capped at the configured length', () => {
    const generator = new LogGenerator(
      normalizeParams({ longLineRatio: 0.1, longLineLength: 10_000, ansiRatio: 0 }),
    )
    const lines = generator.next(5000, 0, 1000)
    const long = lines.filter((line) => line.text.length > 1000)
    expect(long.length / lines.length).toBeCloseTo(0.1, 1)
    for (const line of long) expect(line.text.length).toBe(10_000)
  })

  it('mixes in ANSI codes and HTML-looking text at the configured ratios', () => {
    const generator = new LogGenerator(normalizeParams({ ansiRatio: 0.2, htmlRatio: 0.2 }))
    const lines = generator.next(5000, 0, 1000)
    const ansi = lines.filter((line) => line.text.includes('\x1b[')).length / lines.length
    const html = lines.filter((line) => /<[a-z]+[\s>]/.test(line.text)).length / lines.length
    expect(ansi).toBeCloseTo(0.2, 1)
    expect(html).toBeCloseTo(0.2, 1)
    expect(lines.some((line) => line.text.includes('<img src=x onerror=alert(1)>'))).toBe(true)
    expect(lines.some((line) => line.text.includes('<script>'))).toBe(true)
  })
})
