import { describe, expect, it } from 'vitest'
import { formatDuration } from '../format'

describe('formatDuration', () => {
  it.each([
    [0, '0 ms'],
    [-5, '0 ms'],
    [850, '850 ms'],
    [999.4, '999 ms'],
    [1_234, '1.2 秒'],
    [61_000, '1 分 01 秒'],
    [3_599_000, '59 分 59 秒'],
    [3_600_000, '1 小時 00 分'],
    [3_725_000, '1 小時 02 分'],
  ])('formats %p ms as %j', (ms, text) => {
    expect(formatDuration(ms)).toBe(text)
  })
})
