import { describe, expect, it, vi } from 'vitest'
import type { BufferCap } from '@/core/logBuffer'
import {
  createMatcher,
  DEFAULT_CRITERIA,
  type FilterCriteria,
  type LineMatcher,
} from '@/core/logFilter'
import type { LogLine } from '@/core/logLine'
import { isSectionHeader, SectionRows } from '@/core/sectionRows'
import { useLogBuffer } from '../useLogBuffer'
import { useSectionRows, type VisibleRows } from '../useSectionRows'
import { createFilteredView } from '../useVisibleLines'

type Entry = readonly [text: string, level?: LogLine['level']]

/** 接在 buffer 後面的行，seq 從 `from` 開始。 */
function linesFrom(from: number, ...entries: Entry[]): LogLine[] {
  return entries.map(([text, level = 'INFO'], i) => ({
    seq: from + i,
    ts: (from + i) * 10,
    level,
    text,
  }))
}

/**
 * 一組互相連接的 store、篩選結果與區段列表。`setFilter` 改變篩選條件：
 * 匹配函式要保持同一個參照，直到條件真的改變，和 app 裡的 `filter.matcher` 一樣。
 */
function setup(cap: BufferCap | null = null) {
  const store = useLogBuffer(cap)
  let matcher: LineMatcher = createMatcher(DEFAULT_CRITERIA)
  let active = false
  const visible = createFilteredView(store, () => matcher)
  const model = useSectionRows({ store, visible, filterActive: () => active })
  function setFilter(criteria: FilterCriteria | null): void {
    matcher = createMatcher(criteria ?? DEFAULT_CRITERIA)
    active = criteria !== null
  }
  return { store, setFilter, ...model }
}

/** 列表的摘要：標題列用名稱（收合會標示），一般行用文字。 */
function summary(rows: VisibleRows): string[] {
  const out: string[] = []
  for (let i = 0; i < rows.length; i++) {
    const row = rows.at(i)
    if (row === undefined) throw new Error(`row ${i} is missing`)
    out.push(isSectionHeader(row) ? `[${row.name}${row.expanded ? '' : ' 收合'}]` : row.text)
  }
  return out
}

describe('useSectionRows', () => {
  it('shows the lines as they are when there are no sections', () => {
    const { store, rows, controls } = setup()
    store.append(linesFrom(0, ['a'], ['b']))
    expect(rows.length).toBe(2)
    expect(summary(rows)).toEqual(['a', 'b'])
    expect(controls.count).toBe(0)
  })

  it('collapses a finished section to its header until it is toggled open', () => {
    const { store, rows, controls } = setup()
    store.append(linesFrom(0, ['::section a'], ['a1'], ['::endsection'], ['after']))
    expect(summary(rows)).toEqual(['[a 收合]', 'after'])
    expect(controls.count).toBe(1)

    expect(controls.toggle(0)).toBe(true)
    expect(summary(rows)).toEqual(['[a]', 'a1', 'after'])

    expect(controls.toggle(0)).toBe(true)
    expect(summary(rows)).toEqual(['[a 收合]', 'after'])
  })

  it('forgets manual choices on reset, so a new section at the same seq starts collapsed', () => {
    const { store, rows, controls } = setup()
    store.append(linesFrom(0, ['::section a'], ['a1'], ['::endsection']))
    controls.toggle(0)
    expect(summary(rows)).toEqual(['[a]', 'a1'])

    store.clear()
    controls.reset()
    store.append(linesFrom(0, ['::section b'], ['b1'], ['::endsection']))
    expect(summary(rows)).toEqual(['[b 收合]'])
  })

  it('refuses to collapse a section that is still in progress', () => {
    const { store, rows, controls } = setup()
    store.append(linesFrom(0, ['::section a'], ['x']))
    expect(controls.toggle(0)).toBe(false)
    expect(summary(rows)).toEqual(['[a]', 'x'])
  })

  it('opens the section that holds a line, and nothing for a marker or a line outside', () => {
    const { store, rows } = setup()
    store.append(linesFrom(0, ['x'], ['::section a'], ['a1'], ['::endsection'], ['after']))
    expect(summary(rows)).toEqual(['x', '[a 收合]', 'after'])

    expect(rows.expandSeq?.(2)).toBe(true)
    expect(summary(rows)).toEqual(['x', '[a]', 'a1', 'after'])

    expect(rows.expandSeq?.(1)).toBe(false)
    expect(rows.expandSeq?.(4)).toBe(false)
    expect(rows.expandSeq?.(0)).toBe(false)
  })

  it('expands and collapses every section with expand-all and collapse-all', () => {
    const { store, rows, controls } = setup()
    store.append(
      linesFrom(
        0,
        ['::section a'],
        ['a1'],
        ['::endsection'],
        ['::section b'],
        ['b1'],
        ['::endsection'],
      ),
    )
    expect(rows.length).toBe(2)
    controls.expandAll()
    expect(summary(rows)).toEqual(['[a]', 'a1', '[b]', 'b1'])
    controls.collapseAll()
    expect(summary(rows)).toEqual(['[a 收合]', '[b 收合]'])
  })

  it('shows new lines in an open section as they arrive', () => {
    const { store, rows } = setup()
    store.append(linesFrom(0, ['::section a'], ['a1']))
    expect(rows.length).toBe(2)
    store.append(linesFrom(2, ['a2']))
    expect(summary(rows)).toEqual(['[a]', 'a1', 'a2'])
  })

  it('under a filter, hides sections without matches and opens the ones with matches', () => {
    const { store, setFilter, rows } = setup()
    store.append(
      linesFrom(
        0,
        ['::section a'],
        ['w1', 'WARN'],
        ['::endsection'],
        ['::section b'],
        ['i2'],
        ['::endsection'],
      ),
    )
    expect(summary(rows)).toEqual(['[a 收合]', '[b 收合]'])

    setFilter({ levels: ['WARN'], query: '' })
    expect(summary(rows)).toEqual(['[a]', 'w1'])

    setFilter(null)
    expect(summary(rows)).toEqual(['[a 收合]', '[b 收合]'])
  })

  it('drops the sections that were truncated away and marks the one cut in half', () => {
    const { store, controls, rows } = setup({ keep: 4, slack: 0 })
    store.append(
      linesFrom(
        0,
        ['::section a'],
        ['a1'],
        ['::endsection'],
        ['::section b'],
        ['b1'],
        ['::endsection'],
        ['::section c'],
        ['c1'],
      ),
    )
    expect(controls.count).toBe(2)
    expect(summary(rows)).toEqual(['[b 收合]', '[c]', 'c1'])
    expect(rows.at(0)).toMatchObject({ kind: 'section', name: 'b', truncated: true })
  })
})

describe('useSectionRows 只更新最後一段', () => {
  it('gives the same rows as a full rebuild while lines keep arriving at the end', () => {
    // 有 epoch 的視圖（worker 的形狀）才會走只更新最後一段的路徑。
    const store = useLogBuffer(null)
    const view = {
      epoch: 0,
      get length() {
        return store.length
      },
      at: (index: number) => store.lines[index],
      positionAt: (index: number) => store.dropped + index,
    }
    const live = useSectionRows({ store, visible: view, filterActive: () => false })

    /** 同樣的資料從頭重建一次，當作正確答案。 */
    const expected = () =>
      summary(useSectionRows({ store, visible: view, filterActive: () => false }).rows)

    const batches: Entry[][] = [
      [['::section a'], ['a1']],
      [['a2'], ['a3', 'ERROR']],
      [['::endsection'], ['after']],
      [['::section b'], ['b1']],
      [['b2'], ['::endsection']],
      [['tail']],
    ]
    for (const batch of batches) {
      store.append(linesFrom(store.length, ...batch))
      expect(summary(live.rows)).toEqual(expected())
    }
  })
})

describe('useSectionRows 主執行緒的篩選視圖', () => {
  it('does not rebuild the whole section list for each batch that arrives at the end', () => {
    // parse=main 的視圖沒有 epoch，所以新行接在最後時也應該只更新最後一段，不整份重建。
    const { store, rows } = setup()
    store.append(linesFrom(0, ['::section a'], ['a1']))
    expect(rows.length).toBe(2)

    const rebuild = vi.spyOn(SectionRows.prototype, 'rebuild')
    try {
      for (let i = 0; i < 5; i++) {
        store.append(linesFrom(store.length, [`line ${i}`]))
        expect(rows.length).toBe(store.length)
      }
      expect(rebuild).toHaveBeenCalledTimes(0)
    } finally {
      rebuild.mockRestore()
    }
  })
})
