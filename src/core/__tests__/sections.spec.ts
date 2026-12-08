import { describe, expect, it } from 'vitest'
import { createMatcher } from '../logFilter'
import type { FilterCriteria } from '../logFilter'
import type { LogLine } from '../logLine'
import { parseMarker, SectionTracker, UNNAMED_SECTION } from '../sections'

const at = (
  seq: number,
  text: string,
  level: LogLine['level'] = 'INFO',
  ts = seq * 10,
): LogLine => ({
  seq,
  ts,
  level,
  text,
})

/** 把一串文字依序寫進追蹤器，seq 與絕對位置都從 0 開始。 */
function trackerOf(texts: string[]): SectionTracker {
  const tracker = new SectionTracker()
  tracker.push(texts.map((text, seq) => at(seq, text)))
  return tracker
}

describe('parseMarker', () => {
  it('reads a start marker and its name', () => {
    expect(parseMarker('::section build #1')).toEqual({ kind: 'start', name: 'build #1' })
  })

  it('gives an unnamed start marker a placeholder name', () => {
    expect(parseMarker('::section')).toEqual({ kind: 'start', name: UNNAMED_SECTION })
    expect(parseMarker('::section   ')).toEqual({ kind: 'start', name: UNNAMED_SECTION })
  })

  it('caps very long names', () => {
    const marker = parseMarker(`::section ${'x'.repeat(300)}`)
    expect(marker).toEqual({ kind: 'start', name: 'x'.repeat(200) })
  })

  it('reads an end marker, with trailing spaces allowed', () => {
    expect(parseMarker('::endsection')).toEqual({ kind: 'end' })
    expect(parseMarker('::endsection  ')).toEqual({ kind: 'end' })
  })

  it.each([
    '',
    '::',
    'section build',
    ' ::section build',
    '::sectionX',
    '::sections build',
    '::endsectionX',
    '::endsection now',
  ])('does not treat %j as a marker', (text) => {
    expect(parseMarker(text)).toBeNull()
  })
})

describe('section markers in filters', () => {
  const everything: FilterCriteria = { levels: ['ERROR', 'WARN', 'INFO', 'DEBUG'], query: '' }

  it('never shows a marker, whatever the criteria say', () => {
    const start = at(0, '::section build')
    const end = at(1, '::endsection')
    expect(createMatcher({ levels: ['ERROR', 'WARN', 'INFO', 'DEBUG'], query: '' })(start)).toBe(
      false,
    )
    expect(createMatcher({ levels: ['INFO'], query: '' })(end)).toBe(false)
    expect(createMatcher({ levels: ['INFO'], query: 'section' })(start)).toBe(false)
    expect(createMatcher(everything)(end)).toBe(false)
  })

  it('still shows text that only starts like a marker', () => {
    expect(createMatcher(everything)(at(2, '::sectionX is text'))).toBe(true)
  })
})

describe('SectionTracker', () => {
  it('records the lines, errors, duration and end of a section', () => {
    const tracker = new SectionTracker()
    tracker.push([
      at(0, '::section build', 'INFO', 1_000),
      at(1, 'compile', 'INFO', 1_200),
      at(2, 'boom', 'ERROR', 1_500),
      at(3, '::endsection', 'INFO', 2_000),
    ])
    expect(tracker.records).toHaveLength(1)
    expect(tracker.records[0]).toMatchObject({
      seq: 0,
      position: 0,
      name: 'build',
      startTs: 1_000,
      lines: 2,
      lastTs: 1_500,
      end: 'marked',
      endSeq: 3,
      endPosition: 3,
      endTs: 2_000,
      hasError: true,
      truncated: false,
    })
  })

  it('keeps a section without an end marker open', () => {
    const tracker = trackerOf(['::section a', 'x', 'y'])
    expect(tracker.records[0]).toMatchObject({
      end: 'open',
      endSeq: null,
      endPosition: null,
      endTs: null,
      lines: 2,
    })
  })

  it('closes the open section when the next section starts, without nesting', () => {
    const tracker = trackerOf(['::section a', 'x', '::section b', 'y', '::endsection'])
    expect(
      tracker.records.map((section) => [
        section.name,
        section.end,
        section.endPosition,
        section.lines,
      ]),
    ).toEqual([
      ['a', 'implicit', 2, 1],
      ['b', 'marked', 4, 1],
    ])
  })

  it('ignores an end marker that has no open section', () => {
    const tracker = trackerOf(['x', '::endsection', '::section a', 'y'])
    expect(tracker.records).toHaveLength(1)
    expect(tracker.records[0]).toMatchObject({ name: 'a', lines: 1, end: 'open' })
  })

  it('treats lines outside sections as nothing to record', () => {
    const tracker = trackerOf([
      'before',
      'ERROR-looking text',
      '::section a',
      '::endsection',
      'after',
    ])
    expect(tracker.records).toHaveLength(1)
    expect(tracker.records[0]).toMatchObject({ lines: 0, hasError: false, end: 'marked' })
  })

  it('does not mark a section as failing from an error outside it', () => {
    const tracker = new SectionTracker()
    tracker.push([at(0, 'bad', 'ERROR'), at(1, '::section a'), at(2, 'ok'), at(3, '::endsection')])
    expect(tracker.records[0]).toMatchObject({ hasError: false, lines: 1 })
  })

  it('removes a section whose lines were all truncated, and marks one cut in half', () => {
    const tracker = trackerOf([
      '::section a',
      'a1',
      'a2',
      '::endsection',
      '::section b',
      'b1',
      'b2',
      '::endsection',
      '::section c',
      'c1',
    ])
    expect(tracker.records.map((section) => section.name)).toEqual(['a', 'b', 'c'])

    tracker.prune(4)
    expect(tracker.records.map((section) => section.name)).toEqual(['b', 'c'])
    expect(tracker.records[0]?.truncated).toBe(false)

    // 截斷到 b 的起始標記之後：b 的前半段已經不見了，只剩後半段。
    tracker.prune(6)
    expect(tracker.records[0]).toMatchObject({ name: 'b', truncated: true, lines: 2 })

    tracker.prune(8)
    expect(tracker.records.map((section) => section.name)).toEqual(['c'])
    expect(tracker.records[0]?.truncated).toBe(false)
  })

  it('keeps an open section while its lines are being truncated', () => {
    const tracker = trackerOf(['::section a', 'x', 'y', 'z'])
    tracker.prune(2)
    expect(tracker.records).toHaveLength(1)
    expect(tracker.records[0]).toMatchObject({ end: 'open', truncated: true, lines: 3 })
  })

  it('bumps its version when it changes and forgets everything when cleared', () => {
    const tracker = new SectionTracker()
    const before = tracker.version
    tracker.push([at(0, '::section a'), at(1, 'x')])
    const afterPush = tracker.version
    expect(afterPush).toBeGreaterThan(before)
    tracker.clear()
    expect(tracker.version).toBeGreaterThan(afterPush)
    expect(tracker.records).toHaveLength(0)

    tracker.push([at(0, '::section again')])
    expect(tracker.records[0]).toMatchObject({ position: 0, name: 'again' })
  })
})
