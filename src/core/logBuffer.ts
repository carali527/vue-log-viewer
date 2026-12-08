import type { LogLine } from './logLine'

export interface BufferCap {
  /** 截斷後保留的行數。 */
  keep: number
  /** 截斷前允許多出的行數，讓截斷一次處理一大段。 */
  slack: number
}

export const DEFAULT_CAP: Readonly<BufferCap> = Object.freeze({ keep: 300_000, slack: 30_000 })

/**
 * 存放 log 行的一般陣列，原地修改，不知道 Vue 的存在：
 * 擁有它的 composable 在每次變動後遞增版本號，Vue 只追蹤這一個數字，
 * 而不是每一行。
 *
 * 設了上限時，buffer 會長到 `keep + slack` 行，再一次把最舊的行丟到剩 `keep` 行。
 * 如果每次寫入都丟掉幾行，每一批都要搬動整個陣列；這樣做則每 `slack` 行才付一次成本。
 * 見 docs/adr/0001-log-buffer-cap.md。
 */
export class LogBuffer {
  private readonly items: LogLine[] = []
  private readonly cap: BufferCap | null
  private droppedCount = 0

  constructor(cap: BufferCap | null = null) {
    this.cap = cap
  }

  get length(): number {
    return this.items.length
  }

  /** 上次清除以來，從前面丟掉的行數。 */
  get dropped(): number {
    return this.droppedCount
  }

  /**
   * 底層陣列本身，不複製。呼叫端只能讀；每次寫入與截斷都會原地改變它。
   */
  get lines(): readonly LogLine[] {
    return this.items
  }

  at(index: number): LogLine | undefined {
    return this.items[index]
  }

  /** 回傳為了騰出空間丟掉的行數，通常是 0。 */
  append(lines: readonly LogLine[]): number {
    // 批次很大時，push(...lines) 可能讓呼叫堆疊溢位。
    for (let i = 0; i < lines.length; i++) this.items.push(lines[i] as LogLine)
    return this.trim()
  }

  clear(): void {
    this.items.length = 0
    this.droppedCount = 0
  }

  private trim(): number {
    const excess = excessOver(this.items.length, this.cap)
    if (excess === 0) return 0
    this.items.splice(0, excess)
    this.droppedCount += excess
    return excess
  }
}

/** 兩種 log store 共用，確保截斷的時間點完全相同。 */
export function excessOver(length: number, cap: BufferCap | null): number {
  return cap && length >= cap.keep + cap.slack ? length - cap.keep : 0
}
