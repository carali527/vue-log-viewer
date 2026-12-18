import type { LineMatcher } from './logFilter'
import type { LogLine } from './logLine'

/**
 * 記錄 buffer 裡哪些行符合篩選條件，讓篩選結果不必每次從頭算。
 *
 * - 新進的行只掃描一次。
 * - 存的是「絕對位置」：buffer 索引加上至今截斷的行數。buffer 從前面截斷時，
 *   其他位置不用逐一修改，只要丟掉已被截斷的那一段。
 * - 條件改變時才整份重掃。
 */
export class FilteredIndex {
  private current: LineMatcher
  /** 符合條件的行的絕對位置，遞增。 */
  private positions: number[] = []
  /** 目前讀到的 buffer 截斷行數。 */
  private dropped = 0
  /** 已掃描到的絕對位置（不含）。 */
  private scannedTo = 0
  /** 最後掃描的那一行，用來發現 buffer 被清空後又寫入。 */
  private lastScanned: LogLine | undefined
  /** 每次整份重掃（reset）加一。已有的位置被改寫時才會變，新行接在後面不會。 */
  private resets = 0

  constructor(matcher: LineMatcher) {
    this.current = matcher
  }

  get matcher(): LineMatcher {
    return this.current
  }

  /** 符合條件的行數。 */
  get length(): number {
    return this.positions.length
  }

  /** 已有的位置被整份改寫的次數（換條件、清空後重掃）。 */
  get epoch(): number {
    return this.resets
  }

  /** 第 `i` 個符合條件的行在 buffer 裡的索引。 */
  bufferIndexAt(i: number): number | undefined {
    const position = this.positions[i]
    return position === undefined ? undefined : position - this.dropped
  }

  /** 第 `i` 個符合條件的行的絕對位置。 */
  positionAt(i: number): number | undefined {
    return this.positions[i]
  }

  /** 從第 `i` 個起的絕對位置（副本）。worker 版本用它把結果傳回主執行緒。 */
  positionsFrom(i: number): number[] {
    return this.positions.slice(i)
  }

  /** 換條件，之後的 `sync` 會整份重掃。 */
  setMatcher(matcher: LineMatcher): void {
    this.current = matcher
    this.reset()
  }

  /**
   * 讓索引跟上 buffer。`dropped` 是 buffer 至今截斷的總行數。
   * 回傳這次從索引前面移除的符合行數（被截斷的部分）。
   */
  sync(lines: readonly LogLine[], dropped: number): number {
    if (this.wasCleared(lines, dropped)) this.reset()

    let removed = 0
    if (dropped > this.dropped) {
      removed = firstAtLeast(this.positions, dropped)
      if (removed > 0) this.positions.splice(0, removed)
      this.dropped = dropped
    }

    const end = dropped + lines.length
    const match = this.current
    for (let position = Math.max(this.scannedTo, dropped); position < end; position++) {
      if (match(lines[position - dropped] as LogLine)) this.positions.push(position)
    }
    this.scannedTo = end
    this.lastScanned = lines[end - 1 - dropped]
    return removed
  }

  /**
   * buffer 是否在上次 sync 之後被清空過（之後可能又寫入了新行）：
   * 截斷數變小、總行數比已掃描的少，或最後掃描的那一行已經不在原位。
   */
  private wasCleared(lines: readonly LogLine[], dropped: number): boolean {
    if (dropped < this.dropped || dropped + lines.length < this.scannedTo) return true
    const last = this.scannedTo - 1 - dropped
    // 最後掃描的行已經被截斷時，無從比對；清空會讓截斷數歸零，前面已經處理。
    return last >= 0 && lines[last] !== this.lastScanned
  }

  private reset(): void {
    this.resets += 1
    this.positions = []
    this.dropped = 0
    this.scannedTo = 0
    this.lastScanned = undefined
  }
}

/** 遞增陣列裡第一個 >= value 的索引。 */
function firstAtLeast(sorted: readonly number[], value: number): number {
  let low = 0
  let high = sorted.length
  while (low < high) {
    const middle = (low + high) >>> 1
    if ((sorted[middle] as number) < value) low = middle + 1
    else high = middle
  }
  return low
}
