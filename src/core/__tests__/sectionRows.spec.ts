import { describe, expect, it } from 'vitest'
import type { LogLine } from '../logLine'
import {
  createExpansionState,
  isExpanded,
  isSectionHeader,
  SectionRows,
  type ExpansionState,
  type PositionedLines,
} from '../sectionRows'
import { SectionTracker } from '../sections'

type Entry = readonly [text: string, level?: LogLine['level']]

/** 依序產生完整的串流，seq 與絕對位置都從 0 開始。 */
function streamOf(...entries: Entry[]): LogLine[] {
  return entries.map(([text, level = 'INFO'], seq) => ({ seq, ts: seq * 10, level, text }))
}

/**
 * 篩選後的可見行。`remaining` 是 buffer 裡還在的行，第一行的絕對位置是 `first`。
 */
function view(
  remaining: readonly LogLine[],
  keep: (line: LogLine) => boolean,
  first = 0,
): PositionedLines {
  const matches = remaining.flatMap((item, index) =>
    keep(item) ? [{ item, position: first + index }] : [],
  )
  return {
    get length() {
      return matches.length
    },
    positionAt: (index) => matches[index]?.position,
    at: (index) => matches[index]?.item,
  }
}

/** 不是標記的行：標記永遠不是可見的行。 */
const notMarker = (line: LogLine) => !line.text.startsWith('::')
const onlyWarn = (line: LogLine) => line.level === 'WARN' && notMarker(line)

/** 用追蹤器與 SectionRows 排出整份列表（沒有截斷）。 */
function layout(
  all: readonly LogLine[],
  options: {
    keep?: (line: LogLine) => boolean
    state?: ExpansionState
    filterActive?: boolean
  } = {},
) {
  const tracker = new SectionTracker()
  tracker.push(all)
  const rows = new SectionRows()
  const state = options.state ?? createExpansionState()
  rows.rebuild(
    view(all, options.keep ?? notMarker),
    tracker.records,
    state,
    options.filterActive ?? false,
  )
  return { rows, state, records: tracker.records }
}

/** 把整份列表變成可以比較的摘要：標題列用名稱，一般行用文字。 */
function summary(rows: SectionRows): string[] {
  const out: string[] = []
  for (let i = 0; i < rows.length; i++) {
    const row = rows.rowAt(i)
    if (row === undefined) throw new Error(`row ${i} is missing`)
    out.push(isSectionHeader(row) ? `[${row.name}${row.expanded ? '' : ' 收合'}]` : row.text)
  }
  return out
}

describe('SectionRows', () => {
  it('shows the visible lines as they are when there are no sections', () => {
    const { rows } = layout(streamOf(['a'], ['b'], ['c']))
    expect(rows.length).toBe(3)
    expect(summary(rows)).toEqual(['a', 'b', 'c'])
  })

  it('collapses a finished section without errors to its header', () => {
    const { rows } = layout(streamOf(['::section a'], ['a1'], ['a2'], ['::endsection'], ['after']))
    expect(summary(rows)).toEqual(['[a 收合]', 'after'])
    const header = rows.rowAt(0)
    expect(header).toMatchObject({
      kind: 'section',
      name: 'a',
      lines: 2,
      expanded: false,
      matches: null,
    })
  })

  it('opens a finished section that contains an error', () => {
    const { rows } = layout(streamOf(['::section a'], ['a1'], ['boom', 'ERROR'], ['::endsection']))
    expect(summary(rows)).toEqual(['[a]', 'a1', 'boom'])
    expect(rows.rowAt(0)).toMatchObject({ hasError: true, expanded: true })
  })

  it('keeps an open section expanded even when everything is collapsed', () => {
    const state = createExpansionState()
    state.defaultMode = 'collapsed'
    const { rows } = layout(streamOf(['::section a'], ['a1']), { state })
    expect(summary(rows)).toEqual(['[a]', 'a1'])
    expect(rows.rowAt(0)).toMatchObject({ open: true, expanded: true })
  })

  it('applies the user choice first, then the all-expanded and all-collapsed defaults', () => {
    const all = streamOf(
      ['::section a'],
      ['a1'],
      ['::endsection'],
      ['::section b'],
      ['b1'],
      ['::endsection'],
    )
    const seqA = 0
    const { rows, state, records } = layout(all)
    // 改變收合狀態後要重建，和 useSectionRows 的做法一樣。
    const refresh = () => rows.rebuild(view(all, notMarker), records, state, false)
    expect(summary(rows)).toEqual(['[a 收合]', '[b 收合]'])

    state.overrides.set(seqA, true)
    refresh()
    expect(summary(rows)).toEqual(['[a]', 'a1', '[b 收合]'])

    state.overrides.clear()
    state.defaultMode = 'expanded'
    refresh()
    expect(summary(rows)).toEqual(['[a]', 'a1', '[b]', 'b1'])

    state.defaultMode = 'collapsed'
    refresh()
    expect(summary(rows)).toEqual(['[a 收合]', '[b 收合]'])
  })

  it('collapses error sections too when everything is collapsed', () => {
    const state = createExpansionState()
    state.defaultMode = 'collapsed'
    const { rows } = layout(streamOf(['::section a'], ['boom', 'ERROR'], ['::endsection']), {
      state,
    })
    expect(summary(rows)).toEqual(['[a 收合]'])
  })

  it('under a filter, hides sections without matches and opens the ones with matches', () => {
    const all = streamOf(
      ['::section a'],
      ['w1', 'WARN'],
      ['i1'],
      ['::endsection'],
      ['::section b'],
      ['i2'],
      ['::endsection'],
    )
    const { rows } = layout(all, { keep: onlyWarn, filterActive: true })
    expect(summary(rows)).toEqual(['[a]', 'w1'])
    expect(rows.rowAt(0)).toMatchObject({ kind: 'section', name: 'a', matches: 1, expanded: true })
  })

  it('under a filter, keeps a section the user collapsed collapsed', () => {
    const state = createExpansionState()
    state.overrides.set(0, false)
    const { rows } = layout(streamOf(['::section a'], ['w1', 'WARN'], ['::endsection']), {
      keep: onlyWarn,
      filterActive: true,
      state,
    })
    expect(summary(rows)).toEqual(['[a 收合]'])
  })

  it('without a filter, shows the header of an empty section', () => {
    const { rows } = layout(streamOf(['::section empty'], ['::endsection']))
    expect(summary(rows)).toEqual(['[empty 收合]'])
    expect(rows.rowAt(0)).toMatchObject({ lines: 0, matches: null })
  })

  it('marks a section whose start was truncated, and counts its lines as the whole section', () => {
    const all = streamOf(
      ['::section a'],
      ['a1'],
      ['a2'],
      ['::endsection'],
      ['::section b'],
      ['b1'],
      ['::endsection'],
    )
    const tracker = new SectionTracker()
    tracker.push(all)
    tracker.prune(2)
    const remaining = all.slice(2)
    const rows = new SectionRows()
    const state = createExpansionState()
    rows.rebuild(view(remaining, notMarker, 2), tracker.records, state, false)
    expect(summary(rows)).toEqual(['[a 收合]', '[b 收合]'])
    expect(rows.rowAt(0)).toMatchObject({ truncated: true, lines: 2 })

    state.overrides.set(0, true)
    rows.rebuild(view(remaining, notMarker, 2), tracker.records, state, false)
    expect(summary(rows)).toEqual(['[a]', 'a2', '[b 收合]'])
  })

  it('reports the state of a section by its seq', () => {
    const { rows } = layout(
      streamOf(['::section a'], ['x'], ['::endsection'], ['::section b'], ['y']),
    )
    expect(rows.stateOf(0)).toEqual({ expanded: false, open: false })
    expect(rows.stateOf(3)).toEqual({ expanded: true, open: true })
    expect(rows.stateOf(99)).toBeUndefined()
  })

  it('returns undefined for rows outside the list', () => {
    const { rows } = layout(streamOf(['x'], ['y']))
    expect(rows.rowAt(-1)).toBeUndefined()
    expect(rows.rowAt(2)).toBeUndefined()
  })
})

describe('isExpanded', () => {
  const finished = {
    seq: 4,
    position: 4,
    name: 'a',
    startTs: 0,
    lines: 3,
    lastTs: 30,
    end: 'marked' as const,
    endSeq: 8,
    endPosition: 8,
    endTs: 80,
    hasError: false,
    truncated: false,
  }

  it('lets a filter match open a section over the default, and an override over the filter', () => {
    const state = createExpansionState()
    expect(isExpanded(finished, 0, false, state)).toBe(false)
    expect(isExpanded(finished, 2, true, state)).toBe(true)
    state.overrides.set(4, false)
    expect(isExpanded(finished, 2, true, state)).toBe(false)
  })

  it('never collapses an open section', () => {
    const state = createExpansionState()
    state.overrides.set(4, false)
    expect(
      isExpanded(
        { ...finished, end: 'open', endSeq: null, endPosition: null, endTs: null },
        0,
        false,
        state,
      ),
    ).toBe(true)
  })
})
