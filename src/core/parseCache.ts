import { parseLine, type ParsedLine } from './ansi'

/**
 * 最近解析過的行。列被渲染時才解析，捲動回來的列不必重算。
 * 以 seq 為鍵；同一個 seq 的文字變了（清除後重新開始）就重新解析。
 * 超過上限時丟掉最久沒用的一筆。
 */
export class ParsedLineCache {
  private readonly entries = new Map<number, ParsedLine>()
  private readonly capacity: number

  constructor(capacity: number) {
    this.capacity = capacity
  }

  get size(): number {
    return this.entries.size
  }

  get(seq: number, text: string): ParsedLine {
    const hit = this.entries.get(seq)
    if (hit !== undefined && hit.source === text) {
      // 移到最後，表示最近用過。
      this.entries.delete(seq)
      this.entries.set(seq, hit)
      return hit
    }
    const parsed = parseLine(text)
    this.entries.delete(seq)
    this.entries.set(seq, parsed)
    if (this.entries.size > this.capacity) {
      const oldest = this.entries.keys().next().value as number
      this.entries.delete(oldest)
    }
    return parsed
  }

  clear(): void {
    this.entries.clear()
  }
}
