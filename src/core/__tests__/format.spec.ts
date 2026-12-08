import { describe, expect, it } from 'vitest'
import { formatCount, formatTime } from '../format'

describe('formatCount', () => {
  it.each([
    [0, '0'],
    [7, '7'],
    [999, '999'],
    [1_000, '1,000'],
    [298_386, '298,386'],
    [12_345_678, '12,345,678'],
    [-1_500, '-1,500'],
  ])('formats %i as %s', (input, expected) => {
    expect(formatCount(input)).toBe(expected)
  })
})

describe('formatTime', () => {
  it('pads hours, minutes, seconds and milliseconds', () => {
    const ts = new Date(2026, 0, 1, 4, 5, 6, 7).getTime()
    expect(formatTime(ts)).toBe('04:05:06.007')
  })

  it('formats two- and three-digit parts as they are', () => {
    const ts = new Date(2026, 0, 1, 14, 32, 8, 401).getTime()
    expect(formatTime(ts)).toBe('14:32:08.401')
  })
})
