/** 在滑動時間窗內計算每秒事件數。 */
export class RateCounter {
  private readonly windowMs: number
  private times: number[] = []
  private counts: number[] = []
  private head = 0
  private sum = 0

  constructor(windowMs = 1_000) {
    this.windowMs = windowMs
  }

  add(count: number, now: number): void {
    this.times.push(now)
    this.counts.push(count)
    this.sum += count
    this.evict(now)
  }

  perSecond(now: number): number {
    this.evict(now)
    return (this.sum * 1_000) / this.windowMs
  }

  reset(): void {
    this.times = []
    this.counts = []
    this.head = 0
    this.sum = 0
  }

  private evict(now: number): void {
    const cutoff = now - this.windowMs
    while (this.head < this.times.length && (this.times[this.head] as number) <= cutoff) {
      this.sum -= this.counts[this.head] as number
      this.head++
    }
    if (this.head > 1_024 && this.head * 2 > this.times.length) {
      this.times = this.times.slice(this.head)
      this.counts = this.counts.slice(this.head)
      this.head = 0
    }
  }
}
