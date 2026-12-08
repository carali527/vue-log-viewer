/** 計時相關的函式，從外部注入，測試時可以手動驅動。 */
export interface BatchScheduler {
  requestFrame(callback: () => void): number
  cancelFrame(handle: number): void
  setTimer(callback: () => void, ms: number): number
  clearTimer(handle: number): void
}

export interface BatcherOptions {
  scheduler: BatchScheduler
  /** 沒有動畫幀時，項目最多等待多久。 */
  maxDelayMs?: number
  /** 等待中的項目達到這個數量就立刻送出。 */
  maxItems?: number
}

/**
 * 收集項目，在以下任一條件先發生時一次送出：
 *
 * - 下一個動畫幀，讓畫面每幀最多更新一次；
 * - 計時器，因為背景分頁完全沒有動畫幀，沒有它項目會在佇列裡無限累積；
 * - 數量上限，避免一次突發變成一個很長的幀。
 */
export class Batcher<T> {
  private readonly flushTo: (items: T[]) => void
  private readonly scheduler: BatchScheduler
  private readonly maxDelayMs: number
  private readonly maxItems: number
  private queue: T[] = []
  private frame: number | undefined
  private timer: number | undefined
  private disposed = false

  constructor(flushTo: (items: T[]) => void, options: BatcherOptions) {
    this.flushTo = flushTo
    this.scheduler = options.scheduler
    this.maxDelayMs = options.maxDelayMs ?? 250
    this.maxItems = options.maxItems ?? 10_000
  }

  get pending(): number {
    return this.queue.length
  }

  push(items: readonly T[]): void {
    if (this.disposed || items.length === 0) return
    for (let i = 0; i < items.length; i++) this.queue.push(items[i] as T)
    if (this.queue.length >= this.maxItems) {
      this.flush()
      return
    }
    if (this.frame === undefined) {
      this.frame = this.scheduler.requestFrame(() => {
        this.frame = undefined
        this.flush()
      })
    }
    if (this.timer === undefined) {
      this.timer = this.scheduler.setTimer(() => {
        this.timer = undefined
        this.flush()
      }, this.maxDelayMs)
    }
  }

  /** 立刻送出所有等待中的項目，並取消尚未觸發的排程。 */
  flush(): void {
    this.cancel()
    if (this.queue.length === 0) return
    const items = this.queue
    this.queue = []
    this.flushTo(items)
  }

  /** 丟掉所有等待中的項目，不送出。 */
  clear(): void {
    this.cancel()
    this.queue = []
  }

  dispose(): void {
    this.clear()
    this.disposed = true
  }

  private cancel(): void {
    if (this.frame !== undefined) this.scheduler.cancelFrame(this.frame)
    if (this.timer !== undefined) this.scheduler.clearTimer(this.timer)
    this.frame = undefined
    this.timer = undefined
  }
}
