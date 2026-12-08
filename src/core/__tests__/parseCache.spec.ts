import { describe, expect, it } from 'vitest'
import { ParsedLineCache } from '@/core/parseCache'

describe('ParsedLineCache', () => {
  it('同一個 seq 與文字第二次取得時不重新解析', () => {
    const cache = new ParsedLineCache(10)
    const first = cache.get(1, '\x1b[31mred\x1b[0m')
    expect(cache.get(1, '\x1b[31mred\x1b[0m')).toBe(first)
  })

  it('同一個 seq 的文字變了（清除後重新開始）就重新解析', () => {
    const cache = new ParsedLineCache(10)
    cache.get(1, 'old')
    const next = cache.get(1, 'new')
    expect(next.source).toBe('new')
    expect(cache.size).toBe(1)
  })

  it('超過上限時丟掉最久沒用的一筆，最近用過的留下', () => {
    const cache = new ParsedLineCache(2)
    const a = cache.get(1, 'a')
    cache.get(2, 'b')
    cache.get(1, 'a') // 1 變成最近用過
    cache.get(3, 'c') // 丟掉 2
    expect(cache.size).toBe(2)
    expect(cache.get(1, 'a')).toBe(a)
  })

  it('clear 之後全部重新解析', () => {
    const cache = new ParsedLineCache(10)
    const first = cache.get(1, 'a')
    cache.clear()
    expect(cache.size).toBe(0)
    expect(cache.get(1, 'a')).not.toBe(first)
  })
})
