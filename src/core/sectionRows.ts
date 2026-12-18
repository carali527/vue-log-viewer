import type { LogLine } from './logLine'
import type { SectionRecord } from './sections'

/**
 * 篩選後的行：依絕對位置遞增，可以用位置二分搜尋。`VisibleLines` 符合這個形狀。
 * 讀取 `length` 之後，`at` 與 `positionAt` 才是最新的（見 VisibleLines 的註解）。
 */
export interface PositionedLines {
  readonly length: number
  positionAt(index: number): number | undefined
  at(index: number): LogLine | undefined
}

/** 標題列。列的種類以 `kind` 區分；一般行沒有這個欄位。 */
export interface SectionHeader {
  readonly kind: 'section'
  /** 起始標記的 seq，也是收合狀態的鍵。 */
  readonly seq: number
  readonly name: string
  /** 區段內的行數（含被截斷的部分）。 */
  readonly lines: number
  /** 耗時（毫秒）。進行中的區段是到目前最後一行為止。 */
  readonly durationMs: number
  readonly hasError: boolean
  readonly open: boolean
  readonly truncated: boolean
  readonly expanded: boolean
  /** 篩選時符合的行數；沒有篩選時是 null。 */
  readonly matches: number | null
}

export type VisibleRow = LogLine | SectionHeader

export function isSectionHeader(row: VisibleRow): row is SectionHeader {
  return 'kind' in row
}

/** 「全部展開」「全部收合」：沒有覆寫的區段用這個預設。`auto` 依錯誤決定。 */
export type DefaultExpansion = 'auto' | 'expanded' | 'collapsed'

/** 收合狀態：使用者對個別區段的選擇，加上全部的預設。 */
export interface ExpansionState {
  /** 以起始 seq 為鍵，`true` 展開、`false` 收合。 */
  readonly overrides: Map<number, boolean>
  defaultMode: DefaultExpansion
}

export function createExpansionState(): ExpansionState {
  return { overrides: new Map(), defaultMode: 'auto' }
}

/**
 * 區段是否展開，依序判斷（見 docs/adr/0009-sections-and-the-visible-row-index.md）：
 * 1. 進行中的區段永遠展開。
 * 2. 使用者對這個區段的選擇優先。
 * 3. 篩選時，有符合的行就展開。
 * 4. 「全部展開」「全部收合」設定的預設。
 * 5. 預設：含錯誤的展開，其他收合。
 */
export function isExpanded(
  section: SectionRecord,
  matches: number,
  filterActive: boolean,
  state: ExpansionState,
): boolean {
  if (section.end === 'open') return true
  const chosen = state.overrides.get(section.seq)
  if (chosen !== undefined) return chosen
  if (filterActive && matches > 0) return true
  if (state.defaultMode !== 'auto') return state.defaultMode === 'expanded'
  return section.hasError
}

/**
 * 一段連續的可見列。區段是一個 block（標題列加上區段內的符合行）；
 * 區段之間的一般行也是 block，沒有標題列。
 */
interface Block {
  readonly section: SectionRecord | null
  /** 這個 block 的行在篩選結果裡的範圍 [from, to)。 */
  readonly from: number
  readonly to: number
  /** 標題列是否可見：沒有篩選時一定可見，篩選時只有有符合的行才可見。 */
  readonly header: boolean
  readonly expanded: boolean
  /** 這個 block 佔的可見列數。 */
  readonly rows: number
  /** 第一列在所有可見列裡的索引。 */
  readonly offset: number
}

/**
 * 可見列索引：把篩選結果和區段合成一串列（標題列與行）。
 *
 * 每次重建只看區段的邊界（每個區段兩次二分搜尋），不逐行走過。
 * 讀取第 `i` 列時用前綴和二分搜尋所在的 block。收合或篩選改變時整份重建，成本是 O(區段數 × log n)。
 * 沒有區段時 `length` 就是篩選結果的長度，呼叫端可以直接用篩選結果。
 */
export class SectionRows {
  private blocks: Block[] = []
  private total = 0
  private lines: PositionedLines | null = null
  private filterOn = false
  private state: ExpansionState = createExpansionState()
  /** 最後一個 block 是一般行，或還在進行中的區段：新行只會讓它變長。 */
  private tailOpen = false

  /** 依目前的篩選結果、區段與收合狀態重建。呼叫端要在輸入改變時才呼叫。 */
  rebuild(
    lines: PositionedLines,
    records: readonly SectionRecord[],
    state: ExpansionState,
    filterActive: boolean,
  ): void {
    this.lines = lines
    this.filterOn = filterActive
    this.state = state
    const blocks: Block[] = []
    let offset = 0
    const add = (section: SectionRecord | null, from: number, to: number) => {
      const block = makeBlock(section, from, to, filterActive, state, offset)
      blocks.push(block)
      offset += block.rows
    }

    let cursor = 0
    for (const section of records) {
      const start = lowerBound(lines, section.position)
      if (start > cursor) add(null, cursor, start)
      const end =
        section.endPosition === null ? lines.length : lowerBound(lines, section.endPosition)
      add(section, start, end)
      cursor = end
    }
    if (cursor < lines.length) add(null, cursor, lines.length)

    const tail = blocks[blocks.length - 1]
    this.tailOpen = tail !== undefined && (tail.section === null || tail.section.end === 'open')
    this.blocks = blocks
    this.total = offset
  }

  /**
   * 只有最後一個 block 變長（新行接在後面），其他 block 不動時使用，免去整份重建。
   * 呼叫端必須先確認：`tailOpen` 為 true、其他輸入（區段、收合、篩選、截斷）都沒變。
   */
  extendTail(): void {
    const last = this.blocks.pop()
    if (last === undefined || this.lines === null) return
    const block = makeBlock(
      last.section,
      last.from,
      this.lines.length,
      this.filterOn,
      this.state,
      last.offset,
    )
    this.blocks.push(block)
    this.total = block.offset + block.rows
  }

  /** 最後一個 block 是否可以用 `extendTail` 更新。 */
  get canExtendTail(): boolean {
    return this.tailOpen
  }

  get length(): number {
    return this.total
  }

  /** 第 `index` 列。超出範圍時是 undefined。 */
  rowAt(index: number): VisibleRow | undefined {
    if (index < 0 || index >= this.total || this.lines === null) return undefined
    const block = this.blockAt(index)
    let local = index - block.offset
    if (block.section !== null && block.header) {
      if (local === 0) return this.headerOf(block.section, block)
      local -= 1
    }
    return this.lines.at(block.from + local)
  }

  /**
   * 區段目前是否展開、是否還在進行中，以及篩選時符合的行數。
   * 找不到（區段不在可見列裡）時是 undefined。
   */
  stateOf(seq: number): { expanded: boolean; open: boolean } | undefined {
    for (const block of this.blocks) {
      if (block.section?.seq === seq)
        return { expanded: block.expanded, open: block.section.end === 'open' }
    }
    return undefined
  }

  private blockAt(index: number): Block {
    let low = 0
    let high = this.blocks.length - 1
    while (low < high) {
      const middle = (low + high + 1) >>> 1
      if ((this.blocks[middle] as Block).offset <= index) low = middle
      else high = middle - 1
    }
    return this.blocks[low] as Block
  }

  private headerOf(section: SectionRecord, block: Block): SectionHeader {
    const end = section.endTs ?? section.lastTs
    return {
      kind: 'section',
      seq: section.seq,
      name: section.name,
      lines: section.lines,
      durationMs: Math.max(0, end - section.startTs),
      hasError: section.hasError,
      open: section.end === 'open',
      truncated: section.truncated,
      expanded: block.expanded,
      matches: this.filterOn ? block.to - block.from : null,
    }
  }
}

/**
 * 一個 block。區段的標題列在沒有篩選時一定可見，有篩選時只有範圍不是空的才可見。
 * 一般行（section 為 null）沒有標題列，一定展開。
 */
function makeBlock(
  section: SectionRecord | null,
  from: number,
  to: number,
  filterActive: boolean,
  state: ExpansionState,
  offset: number,
): Block {
  const header = section !== null && (!filterActive || to > from)
  const expanded = section === null ? true : isExpanded(section, to - from, filterActive, state)
  const rows = (header ? 1 : 0) + (expanded ? to - from : 0)
  return { section, from, to, header, expanded, rows, offset }
}

/** 第一個位置 >= `position` 的索引。位置遞增，`lines` 的 `length` 必須已經是最新的。 */
function lowerBound(lines: PositionedLines, position: number): number {
  let low = 0
  let high = lines.length
  while (low < high) {
    const middle = (low + high) >>> 1
    if ((lines.positionAt(middle) ?? Number.POSITIVE_INFINITY) < position) low = middle + 1
    else high = middle
  }
  return low
}
