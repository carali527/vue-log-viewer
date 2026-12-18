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

/** 最長記到 1 秒，更慢的幀都算在最後一格。 */
const HISTOGRAM_MAX_MS = 1_000

/**
 * 整段執行的幀時間統計。每毫秒一格，記憶體固定，不管跑多久都不會增加。
 * 百分位數取到毫秒（無條件捨去），最大值是精確的。
 * 不能用 FrameSampler：它要保留每一幀，跑一小時就有 21 萬多筆，每次統計都要排序。
 */
export class FrameHistogram {
  private readonly counts = new Uint32Array(HISTOGRAM_MAX_MS + 1)
  private total = 0
  private max = 0
  private last: number | undefined

  /** 每個動畫幀呼叫一次，傳入該幀的時間戳。 */
  frame(timestamp: number): void {
    if (this.last !== undefined) {
      const duration = timestamp - this.last
      const ms = Math.min(HISTOGRAM_MAX_MS, Math.floor(duration))
      this.counts[ms] = (this.counts[ms] ?? 0) + 1
      this.total += 1
      this.max = Math.max(this.max, duration)
    }
    this.last = timestamp
  }

  /** 分頁隱藏時使用，和 FrameSampler.interrupt 相同。 */
  interrupt(): void {
    this.last = undefined
  }

  reset(): void {
    this.counts.fill(0)
    this.total = 0
    this.max = 0
    this.last = undefined
  }

  stats(): FrameStats | null {
    if (this.total === 0) return null
    return { count: this.total, p50: this.at(0.5), p95: this.at(0.95), max: this.max }
  }

  /** nearest-rank，和 percentile 相同，只是精度到毫秒。 */
  private at(p: number): number {
    const rank = Math.ceil(p * this.total)
    let seen = 0
    for (let ms = 0; ms <= HISTOGRAM_MAX_MS; ms++) {
      seen += this.counts[ms] as number
      if (seen >= rank) return ms
    }
    return HISTOGRAM_MAX_MS
  }
}
