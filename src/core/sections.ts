import type { LogLine } from './logLine'

/** 區段的起始標記。標記必須從行首開始。 */
export const SECTION_START = '::section'
/** 區段的結束標記。後面只能是空白。 */
export const SECTION_END = '::endsection'
/** 沒有寫名稱時顯示的名稱。 */
export const UNNAMED_SECTION = '（未命名）'

/** 名稱超過這個長度就截掉，避免撐破標題列。 */
const NAME_LIMIT = 200
const COLON = 58

export type SectionMarker =
  { readonly kind: 'start'; readonly name: string } | { readonly kind: 'end' }

/**
 * 判斷一行文字是不是區段標記。
 * - `::section 名稱`：前綴後面要是空白或行尾，所以 `::sectionX` 不是標記。
 * - `::endsection`：後面只能是空白。
 */
export function parseMarker(text: string): SectionMarker | null {
  if (text.charCodeAt(0) !== COLON) return null
  if (text.startsWith(SECTION_END)) {
    return text.slice(SECTION_END.length).trim() === '' ? { kind: 'end' } : null
  }
  if (text.startsWith(SECTION_START)) {
    const rest = text.slice(SECTION_START.length)
    if (rest !== '' && !/^\s/.test(rest)) return null
    const name = rest.trim().slice(0, NAME_LIMIT)
    return { kind: 'start', name: name === '' ? UNNAMED_SECTION : name }
  }
  return null
}

/**
 * 區段如何結束：
 * - `open`：還沒結束（沒有結束標記，也沒有下一個起始標記）。
 * - `marked`：有 `::endsection`。
 * - `implicit`：下一個 `::section` 出現時隱含結束（區段不巢狀）。
 */
export type SectionEnd = 'open' | 'marked' | 'implicit'

/** 一個區段的紀錄。位置是絕對位置：從清空後的第一行算起，截斷不會改變它。 */
export interface SectionRecord {
  /** 起始標記的 seq。收合狀態以它為鍵，截斷後不變。 */
  readonly seq: number
  /** 起始標記的絕對位置。 */
  readonly position: number
  readonly name: string
  readonly startTs: number
  /** 區段內的行數（不含標記）。進行中的區段會持續增加。 */
  readonly lines: number
  /** 區段內最後一行的時間戳。 */
  readonly lastTs: number
  readonly end: SectionEnd
  /** 結束標記（或隱含結束的下一個 `::section`）的 seq 與絕對位置；進行中是 null。 */
  readonly endSeq: number | null
  readonly endPosition: number | null
  readonly endTs: number | null
  readonly hasError: boolean
  /** 起始標記已被截斷，標題列要標示「較早的部分已截斷」。 */
  readonly truncated: boolean
}

class Section implements SectionRecord {
  // 不用建構子參數屬性：bench 用 Node 的 strip-only 模式執行，不支援這種語法。
  readonly seq: number
  readonly position: number
  readonly name: string
  readonly startTs: number
  lines = 0
  lastTs: number
  end: SectionEnd = 'open'
  endSeq: number | null = null
  endPosition: number | null = null
  endTs: number | null = null
  hasError = false
  truncated = false

  constructor(seq: number, position: number, name: string, startTs: number) {
    this.seq = seq
    this.position = position
    this.name = name
    this.startTs = startTs
    this.lastTs = startTs
  }
}

/**
 * 依寫入順序追蹤區段，和 buffer 同步：每次 `push` 逐行看過，所以即使行之後被截斷，
 * 標記也不會遺失。見 docs/adr/0009-sections-and-the-visible-row-index.md。
 *
 * 紀錄只保留 buffer 裡還有行的區段（整段被截斷的會刪除），數量與 buffer 同一個量級。
 */
export class SectionTracker {
  private items: Section[] = []
  private open: Section | null = null
  /** 目前為止寫入過的行數，也就是下一行的絕對位置。 */
  private appended = 0
  private changes = 0

  /** 區段紀錄，依起始位置遞增。 */
  get records(): readonly SectionRecord[] {
    return this.items
  }

  /** 紀錄或其中的計數改變時加一。 */
  get version(): number {
    return this.changes
  }

  /** 依寫入順序處理新行。 */
  push(lines: readonly LogLine[]): void {
    for (const line of lines) this.observe(line)
    if (lines.length > 0) this.changes++
  }

  /**
   * buffer 截斷到 `dropped` 行之後：起始位置在 `dropped` 之前的區段會被標為截斷；
   * 整個區段都在前面的，紀錄刪除。
   */
  prune(dropped: number): void {
    let gone = 0
    for (; gone < this.items.length; gone++) {
      const end = this.items[gone]?.endPosition
      if (end === null || end === undefined || end >= dropped) break
    }
    if (gone > 0) {
      this.items.splice(0, gone)
      this.changes++
    }
    // 只有第一個可能被截斷：它前面的區段已經整段刪除，後面的起始位置都比較大。
    const first = this.items[0]
    if (first !== undefined && !first.truncated && first.position < dropped) {
      first.truncated = true
      this.changes++
    }
  }

  clear(): void {
    this.items = []
    this.open = null
    this.appended = 0
    this.changes++
  }

  private observe(line: LogLine): void {
    const position = this.appended++
    const marker = parseMarker(line.text)
    if (marker?.kind === 'start') {
      // 不巢狀：還開著的區段在這裡隱含結束。
      this.close(line, position, 'implicit')
      const section = new Section(line.seq, position, marker.name, line.ts)
      this.items.push(section)
      this.open = section
    } else if (marker?.kind === 'end') {
      this.close(line, position, 'marked')
    } else if (this.open !== null) {
      this.open.lines++
      this.open.lastTs = line.ts
      if (line.level === 'ERROR') this.open.hasError = true
    }
  }

  private close(line: LogLine, position: number, end: SectionEnd): void {
    const section = this.open
    if (section === null) return
    section.end = end
    section.endSeq = line.seq
    section.endPosition = position
    section.endTs = line.ts
    this.open = null
  }
}
