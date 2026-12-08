import { describe, expect, it } from 'vitest'
import {
  DEFAULT_CRITERIA,
  createMatcher,
  errorCriteria,
  errorsOnly,
  readCriteria,
  splitMatches,
  writeCriteria,
  type FilterCriteria,
} from '../logFilter'
import { LOG_LEVELS, type LogLevel, type LogLine } from '../logLine'

const line = (text: string, level: LogLevel = 'INFO'): LogLine => ({ seq: 0, ts: 0, level, text })

describe('createMatcher', () => {
  it('keeps every line with the default criteria', () => {
    const match = createMatcher(DEFAULT_CRITERIA)
    expect(match(line('anything', 'DEBUG'))).toBe(true)
  })

  it('比對去掉色碼之後的文字，色碼本身不會被搜尋到', () => {
    const match = createMatcher({ levels: ['INFO'], query: '31' })
    expect(match(line('\x1b[31mred\x1b[0m'))).toBe(false)
    expect(match(line('code 31 here'))).toBe(true)
    const red = createMatcher({ levels: ['INFO'], query: 'red' })
    expect(red(line('\x1b[31mred\x1b[0m'))).toBe(true)
  })

  it('keeps only the chosen levels', () => {
    const match = createMatcher({ levels: ['ERROR', 'WARN'], query: '' })
    expect(match(line('x', 'ERROR'))).toBe(true)
    expect(match(line('x', 'WARN'))).toBe(true)
    expect(match(line('x', 'INFO'))).toBe(false)
  })

  it('matches the keyword regardless of case', () => {
    const match = createMatcher({ levels: DEFAULT_CRITERIA.levels, query: 'TimeOut' })
    expect(match(line('read timeout after 3s'))).toBe(true)
    expect(match(line('READ TIMEOUT'))).toBe(true)
    expect(match(line('time out'))).toBe(false)
  })

  it('treats regular-expression characters literally', () => {
    const match = createMatcher({ levels: DEFAULT_CRITERIA.levels, query: '.*(' })
    expect(match(line('pattern .*( found'))).toBe(true)
    expect(match(line('anything else'))).toBe(false)
    expect(() => createMatcher({ levels: DEFAULT_CRITERIA.levels, query: '[' })).not.toThrow()
  })

  it('needs both the level and the keyword to match', () => {
    const match = createMatcher({ levels: ['ERROR'], query: 'disk' })
    expect(match(line('disk full', 'ERROR'))).toBe(true)
    expect(match(line('disk full', 'WARN'))).toBe(false)
    expect(match(line('oom', 'ERROR'))).toBe(false)
  })

  it('keeps nothing when every level is off', () => {
    const match = createMatcher({ levels: [], query: '' })
    expect(match(line('x', 'ERROR'))).toBe(false)
  })
})

describe('splitMatches', () => {
  it('returns the whole text when there is no keyword', () => {
    expect(splitMatches('abc', '')).toEqual([{ text: 'abc', match: false }])
  })

  it('marks every match and keeps the original case', () => {
    expect(splitMatches('Err: err, ERR', 'err')).toEqual([
      { text: 'Err', match: true },
      { text: ': ', match: false },
      { text: 'err', match: true },
      { text: ', ', match: false },
      { text: 'ERR', match: true },
    ])
  })

  it('does not overlap matches', () => {
    expect(splitMatches('aaa', 'aa')).toEqual([
      { text: 'aa', match: true },
      { text: 'a', match: false },
    ])
  })

  it('puts the pieces back into the original text', () => {
    const text = '<img onerror=x> Timeout timeout'
    expect(
      splitMatches(text, 'timeout')
        .map((segment) => segment.text)
        .join(''),
    ).toBe(text)
  })
})

describe('criteria in the URL', () => {
  it('reads the defaults from an empty query string', () => {
    expect(readCriteria(new URLSearchParams())).toEqual({
      levels: DEFAULT_CRITERIA.levels,
      query: '',
    })
  })

  it('reads levels in a fixed order and ignores unknown ones', () => {
    expect(readCriteria(new URLSearchParams('show=warn,bogus,error&q=disk'))).toEqual({
      levels: ['ERROR', 'WARN'],
      query: 'disk',
    })
  })

  it('writes nothing for the defaults and keeps other parameters', () => {
    const search = new URLSearchParams('seed=1&show=error&q=x')
    writeCriteria(search, DEFAULT_CRITERIA)
    expect(search.toString()).toBe('seed=1')
  })

  it('reads back what it wrote', () => {
    const criteria = { levels: ['WARN', 'DEBUG'] as LogLevel[], query: 'a&b=c' }
    const search = new URLSearchParams()
    writeCriteria(search, criteria)
    expect(readCriteria(new URLSearchParams(search.toString()))).toEqual(criteria)
  })

  it('keeps "every level off" distinct from the default', () => {
    const search = new URLSearchParams()
    writeCriteria(search, { levels: [], query: '' })
    expect(readCriteria(new URLSearchParams(search.toString())).levels).toEqual([])
  })
})

describe('errorCriteria', () => {
  const cases: FilterCriteria[] = [
    { levels: LOG_LEVELS, query: '' },
    { levels: LOG_LEVELS, query: 'timeout' },
    { levels: ['INFO', 'WARN'], query: 'timeout' },
    { levels: ['ERROR'], query: '' },
    { levels: [], query: 'x' },
  ]
  const lines: LogLine[] = LOG_LEVELS.flatMap((level) =>
    ['timeout', '\u001b[31mtimeout\u001b[0m', 'ok', '::section x'].map((text) => line(text, level)),
  )

  it('和 errorsOnly(createMatcher(c)) 符合相同的行', () => {
    for (const criteria of cases) {
      const reference = errorsOnly(createMatcher(criteria))
      const derived = createMatcher(errorCriteria(criteria))
      for (const sample of lines) expect(derived(sample)).toBe(reference(sample))
    }
  })
})
