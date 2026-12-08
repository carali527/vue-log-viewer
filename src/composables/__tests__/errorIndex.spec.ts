import { describe, expect, it } from 'vitest'
import { useJumps } from '@/composables/useJumps'
import { useLogBuffer } from '@/composables/useLogBuffer'
import type { LogStore } from '@/composables/logStore'
import { createFilteredView } from '@/composables/useVisibleLines'
import { createMatcher, errorsOnly, type LineMatcher } from '@/core/logFilter'
import { LOG_LEVELS, type LogLevel, type LogLine } from '@/core/logLine'
import type { SeqRange } from '@/core/lineRange'

/** 依 seq 產生等級：`isError` 為 true 的是 ERROR，其餘是 INFO。 */
function append(
  store: LogStore,
  from: number,
  count: number,
  isError: (seq: number) => boolean,
  text = (seq: number) => `line ${seq}`,
): void {
  const batch: LogLine[] = []
  for (let seq = from; seq < from + count; seq++) {
    const level: LogLevel = isError(seq) ? 'ERROR' : 'INFO'
    batch.push({ seq, ts: 0, level, text: text(seq) })
  }
  store.append(batch)
}

const everyFifth = (seq: number) => seq % 5 === 0

/** 測試用的導覽：記下跳到哪一行，並把選取移過去。 */
function makeNavigator(errors: ReturnType<typeof createFilteredView>) {
  let selection: SeqRange | null = null
  const jumped: number[] = []
  const jumps = useJumps({
    errors,
    results: errors,
    hasQuery: () => false,
    selection: () => selection,
    jumpTo: (range) => {
      selection = range
      jumped.push(range.from)
    },
  })
  return {
    jumps,
    jumped,
    select: (range: SeqRange | null) => (selection = range),
  }
}

describe('error index', () => {
  it('counts new errors incrementally', () => {
    const store = useLogBuffer()
    const matcher = errorsOnly(() => true)
    const errors = createFilteredView(store, () => matcher)

    append(store, 0, 100, (seq) => seq % 10 === 9)
    expect(errors.length).toBe(10)
    expect(errors.at(0)?.seq).toBe(9)

    append(store, 100, 50, (seq) => seq % 10 === 9)
    expect(errors.length).toBe(15)
    expect(errors.at(14)?.seq).toBe(149)
  })

  it('keeps only errors that match the level and keyword filter', () => {
    const store = useLogBuffer()
    const criteria = createMatcher({ levels: LOG_LEVELS, query: 'disk' })
    const matcher = errorsOnly(criteria)
    const errors = createFilteredView(store, () => matcher)

    append(store, 0, 20, everyFifth, (seq) => (seq === 5 ? 'disk full' : `line ${seq}`))
    // 0、5、10、15 是 ERROR，但只有第 5 行的文字有 disk。
    expect(errors.length).toBe(1)
    expect(errors.at(0)?.seq).toBe(5)
  })

  it('shifts its positions when the buffer drops old lines', () => {
    const store = useLogBuffer({ keep: 10, slack: 5 })
    const matcher = errorsOnly(() => true)
    const errors = createFilteredView(store, () => matcher)

    append(store, 0, 15, everyFifth)
    // 緩衝區截到剩 10 行，第 0 行的錯誤已被丟掉。
    expect(store.dropped).toBe(5)
    expect(errors.length).toBe(2)
    expect(errors.at(0)?.seq).toBe(5)

    append(store, 15, 5, everyFifth)
    expect(store.dropped).toBe(10)
    expect(errors.length).toBe(2)
    expect(errors.at(0)?.seq).toBe(10)
    expect(errors.at(1)?.seq).toBe(15)
  })
})

describe('error navigation', () => {
  it('moves to the first error, then to each following one, and stops at the end', () => {
    const store = useLogBuffer()
    const errors = createFilteredView(store, () => errorsOnly(() => true))
    append(store, 0, 12, everyFifth)
    // ERROR 在第 0、5、10 行。
    const nav = makeNavigator(errors)

    nav.jumps.nextError()
    nav.jumps.nextError()
    nav.jumps.nextError()
    nav.jumps.nextError()
    expect(nav.jumped).toEqual([0, 5, 10])
  })

  it('starts from the last error when going back without a selection', () => {
    const store = useLogBuffer()
    const errors = createFilteredView(store, () => errorsOnly(() => true))
    append(store, 0, 12, everyFifth)
    const nav = makeNavigator(errors)

    nav.jumps.previousError()
    nav.jumps.previousError()
    expect(nav.jumped).toEqual([10, 5])
  })

  it('goes to the first remaining error when the selection was truncated', () => {
    const store = useLogBuffer({ keep: 10, slack: 5 })
    const errors = createFilteredView(store, () => errorsOnly(() => true))
    append(store, 0, 15, everyFifth)
    const nav = makeNavigator(errors)

    // 選取的第 0 行已經被截斷。
    nav.select({ from: 0, to: 0 })
    nav.jumps.nextError()
    expect(nav.jumped).toEqual([5])
  })

  it('does not move when there is no error at all', () => {
    const store = useLogBuffer()
    const errors = createFilteredView(store, () => errorsOnly(() => true))
    append(store, 0, 12, () => false)
    const nav = makeNavigator(errors)

    nav.jumps.nextError()
    nav.jumps.previousError()
    expect(nav.jumped).toEqual([])
  })

  it('picks up errors that arrive after the last jump', () => {
    const store = useLogBuffer()
    const errors = createFilteredView(store, () => errorsOnly(() => true))
    append(store, 0, 6, everyFifth)
    const nav = makeNavigator(errors)
    nav.jumps.nextError()
    nav.jumps.nextError()
    expect(nav.jumped).toEqual([0, 5])

    append(store, 6, 10, everyFifth)
    nav.jumps.nextError()
    expect(nav.jumped).toEqual([0, 5, 10])
  })
})

describe('matcher identity', () => {
  it('keeps the same index while the matcher stays the same', () => {
    const store = useLogBuffer()
    const matcher: LineMatcher = errorsOnly(() => true)
    const errors = createFilteredView(store, () => matcher)
    append(store, 0, 10, everyFifth)
    expect(errors.length).toBe(2)
    append(store, 10, 10, everyFifth)
    expect(errors.length).toBe(4)
  })
})
