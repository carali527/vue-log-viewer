import { describe, expect, it } from 'vitest'
import { formatLineHash, parseLineHash, toLineRange, toSeqRange } from '@/core/lineRange'

describe('parseLineHash', () => {
  it('reads a single line', () => {
    expect(parseLineHash('#L1234')).toEqual({ first: 1234, last: 1234 })
  })

  it('reads a range', () => {
    expect(parseLineHash('#L1234-L1250')).toEqual({ first: 1234, last: 1250 })
  })

  it('swaps a reversed range', () => {
    expect(parseLineHash('#L20-L10')).toEqual({ first: 10, last: 20 })
  })

  it('accepts the largest safe integer', () => {
    const max = Number.MAX_SAFE_INTEGER
    expect(parseLineHash(`#L${max}`)).toEqual({ first: max, last: max })
  })

  it.each([
    '',
    '#',
    '1234',
    '#1234',
    '#l1234',
    '#L',
    '#L0',
    '#L-1',
    '#L1.5',
    '#L007',
    '#L5-',
    '#L5-5',
    '#L5-L',
    '#L1-L2-L3',
    '#L5 ',
    '#Lx',
    '#L9007199254740993',
  ])('rejects %j', (hash) => {
    expect(parseLineHash(hash)).toBeNull()
  })
})

describe('formatLineHash', () => {
  it('writes one line number for a single line', () => {
    expect(formatLineHash({ first: 7, last: 7 })).toBe('#L7')
  })

  it('writes both ends of a range', () => {
    expect(formatLineHash({ first: 10, last: 20 })).toBe('#L10-L20')
  })

  it('reads back what it wrote', () => {
    const range = { first: 300, last: 310 }
    expect(parseLineHash(formatLineHash(range))).toEqual(range)
  })
})

describe('seq and line number', () => {
  it('uses zero-based seq and one-based line numbers', () => {
    expect(toSeqRange({ first: 1, last: 3 })).toEqual({ from: 0, to: 2 })
    expect(toLineRange({ from: 499, to: 499 })).toEqual({ first: 500, last: 500 })
  })
})
