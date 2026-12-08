import { describe, expect, it } from 'vitest'
import { LogBuffer } from '../logBuffer'
import type { LogLine } from '../logLine'

const lines = (from: number, count: number): LogLine[] =>
  Array.from({ length: count }, (_, i) => ({
    seq: from + i,
    ts: 0,
    level: 'INFO',
    text: `line ${from + i}`,
  }))

describe('LogBuffer', () => {
  it('starts empty', () => {
    const buffer = new LogBuffer()
    expect(buffer.length).toBe(0)
    expect(buffer.at(0)).toBeUndefined()
  })

  it('appends batches in order', () => {
    const buffer = new LogBuffer()
    buffer.append(lines(0, 3))
    buffer.append(lines(3, 2))
    expect(buffer.length).toBe(5)
    expect(buffer.at(0)?.seq).toBe(0)
    expect(buffer.at(4)?.seq).toBe(4)
    expect(buffer.at(5)).toBeUndefined()
  })

  it('keeps the same line objects instead of copying them', () => {
    const buffer = new LogBuffer()
    const batch = lines(0, 1)
    buffer.append(batch)
    expect(buffer.at(0)).toBe(batch[0])
  })

  it('changes the exposed array in place', () => {
    const buffer = new LogBuffer()
    const view = buffer.lines
    buffer.append(lines(0, 2))
    expect(view).toHaveLength(2)
    expect(buffer.lines).toBe(view)
  })

  it('handles batches larger than the argument limit of push(...)', () => {
    const buffer = new LogBuffer()
    buffer.append(lines(0, 200_000))
    expect(buffer.length).toBe(200_000)
  })

  it('empties on clear', () => {
    const buffer = new LogBuffer()
    buffer.append(lines(0, 10))
    buffer.clear()
    expect(buffer.length).toBe(0)
    expect(buffer.at(0)).toBeUndefined()
  })
})

describe('LogBuffer with a cap', () => {
  const cap = { keep: 300_000, slack: 30_000 }

  it('does not trim below keep + slack', () => {
    const buffer = new LogBuffer(cap)
    buffer.append(lines(0, 329_999))
    expect(buffer.length).toBe(329_999)
    expect(buffer.dropped).toBe(0)
  })

  it('trims back to keep once keep + slack is reached', () => {
    const buffer = new LogBuffer(cap)
    buffer.append(lines(0, 329_999))
    const dropped = buffer.append(lines(329_999, 1))
    expect(dropped).toBe(30_000)
    expect(buffer.length).toBe(300_000)
    expect(buffer.dropped).toBe(30_000)
  })

  it('keeps the newest lines, so at(i) maps to the right line', () => {
    const buffer = new LogBuffer(cap)
    buffer.append(lines(0, 330_000))
    expect(buffer.at(0)?.seq).toBe(30_000)
    expect(buffer.at(299_999)?.seq).toBe(329_999)
    expect(buffer.at(300_000)).toBeUndefined()
  })

  it('adds up dropped lines over several trims', () => {
    const buffer = new LogBuffer(cap)
    let seq = 0
    for (let i = 0; i < 400; i++) {
      buffer.append(lines(seq, 2_500))
      seq += 2_500
    }
    expect(seq).toBe(1_000_000)
    expect(buffer.dropped + buffer.length).toBe(1_000_000)
    expect(buffer.at(0)?.seq).toBe(buffer.dropped)
    expect(buffer.at(buffer.length - 1)?.seq).toBe(999_999)
  })

  it('handles a single batch larger than the slack', () => {
    const buffer = new LogBuffer(cap)
    buffer.append(lines(0, 299_000))
    buffer.append(lines(299_000, 50_000))
    expect(buffer.length).toBe(300_000)
    expect(buffer.dropped).toBe(49_000)
    expect(buffer.at(0)?.seq).toBe(49_000)
  })

  it('handles a single batch larger than the cap itself', () => {
    const buffer = new LogBuffer({ keep: 100, slack: 10 })
    buffer.append(lines(0, 500))
    expect(buffer.length).toBe(100)
    expect(buffer.at(0)?.seq).toBe(400)
  })

  it('resets the dropped count on clear', () => {
    const buffer = new LogBuffer({ keep: 10, slack: 5 })
    buffer.append(lines(0, 20))
    buffer.clear()
    expect(buffer.dropped).toBe(0)
    expect(buffer.length).toBe(0)
  })

  it('never trims without a cap', () => {
    const buffer = new LogBuffer()
    buffer.append(lines(0, 400_000))
    expect(buffer.length).toBe(400_000)
    expect(buffer.dropped).toBe(0)
  })
})
