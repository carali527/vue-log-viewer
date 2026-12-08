/** 遞增陣列的百分位數（nearest-rank）。`p` 介於 0 與 1。 */
export function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return Number.NaN
  const rank = Math.ceil(p * sorted.length)
  return sorted[Math.min(sorted.length - 1, Math.max(0, rank - 1))] as number
}

export interface FrameStats {
  count: number
  p50: number
  p95: number
  max: number
}

/**
 * 在滑動時間窗內收集相鄰動畫幀之間的時間。
 * 明顯超過 16.7 ms 代表主執行緒在忙，頁面沒能準時繪製。
 */
export class FrameSampler {
  private readonly windowMs: number
  private ends: number[] = []
  private durations: number[] = []
  private head = 0
  private last: number | undefined

  constructor(windowMs = 5_000) {
    this.windowMs = windowMs
  }

  /** 每個動畫幀呼叫一次，傳入該幀的時間戳。 */
  frame(timestamp: number): void {
    if (this.last !== undefined) {
      this.ends.push(timestamp)
      this.durations.push(timestamp - this.last)
    }
    this.last = timestamp
    this.evict(timestamp)
  }

  /**
   * 忘掉上一幀，下一幀從新的間隔開始算。
   * 分頁隱藏時使用：瀏覽器停止繪製，那段空白和頁面本身的工作無關。
   */
  interrupt(): void {
    this.last = undefined
  }

  reset(): void {
    this.ends = []
    this.durations = []
    this.head = 0
    this.last = undefined
  }

  stats(now: number): FrameStats | null {
    this.evict(now)
    const durations = this.durations.slice(this.head)
    if (durations.length === 0) return null
    durations.sort((a, b) => a - b)
    return {
      count: durations.length,
      p50: percentile(durations, 0.5),
      p95: percentile(durations, 0.95),
      max: durations[durations.length - 1] as number,
    }
  }

  /** 最近 `count` 個幀時間，舊的在前。 */
  recent(count: number): number[] {
    return this.durations.slice(Math.max(this.head, this.durations.length - count))
  }

  private evict(now: number): void {
    const cutoff = now - this.windowMs
    while (this.head < this.ends.length && (this.ends[this.head] as number) < cutoff) this.head++
    // 偶爾整理一次，而不是每幀都 shift。
    if (this.head > 1_024 && this.head * 2 > this.ends.length) {
      this.ends = this.ends.slice(this.head)
      this.durations = this.durations.slice(this.head)
      this.head = 0
    }
  }
}
