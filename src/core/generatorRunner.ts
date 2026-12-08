import type { GeneratorParams } from './generatorParams'
import { LogGenerator } from './logGenerator'
import type { LogLine } from './logLine'

export interface GeneratorRunnerOptions {
  params: GeneratorParams
  emit: (lines: LogLine[]) => void
  /** epoch 毫秒。從外部注入，測試可以用假的計時器。 */
  now?: () => number
  /** 多久送出一批。 */
  intervalMs?: number
}

export interface GeneratorRunner {
  readonly running: boolean
  /** 從 seq 0 開始。 */
  start(): void
  pause(): void
  /** 從暫停的地方繼續，不補上暫停期間的行。 */
  resume(): void
  /** 回到 seq 0，維持目前是否執行中的狀態。 */
  reset(): void
  configure(params: GeneratorParams): void
  dispose(): void
}

const defaultNow = () => performance.timeOrigin + performance.now()

/**
 * 用計時器驅動 LogGenerator，每次觸發送出一批。
 *
 * 計時器會漂移、也會被瀏覽器節流，所以每次觸發不假設固定間隔，
 * 而是依目前速度算出到現在應該要有多少行，送出差額。
 */
export function createGeneratorRunner(options: GeneratorRunnerOptions): GeneratorRunner {
  const now = options.now ?? defaultNow
  const intervalMs = options.intervalMs ?? 50
  const generator = new LogGenerator(options.params)
  let params = options.params

  let timer: ReturnType<typeof setInterval> | undefined
  // 速度計算：到 `anchorTime` 時應有 `anchorLines` 行，之後每秒再多 `rate` 行。
  let anchorTime = 0
  let anchorLines = 0
  let rateLines = 0
  let lastTick = 0
  let activeMs = 0
  let nextBurstAt = 0

  function rebase(at: number): void {
    anchorTime = at
    anchorLines = rateLines
  }

  function resetCounters(at: number): void {
    rateLines = 0
    activeMs = 0
    nextBurstAt = params.burstEveryMs
    lastTick = at
    rebase(at)
  }

  function tick(): void {
    const t = now()
    activeMs += t - lastTick

    const due = anchorLines + Math.floor(((t - anchorTime) * params.rate) / 1000)
    let count = due - rateLines
    if (count > params.rate) {
      // 落後超過一秒，例如計時器被節流之後。直接跳過，不把積壓的行一次灌給接收端。
      count = params.rate
      rateLines += count
      rebase(t)
    } else {
      rateLines += count
    }

    if (params.burst && activeMs >= nextBurstAt) {
      count += params.burstLines
      nextBurstAt = activeMs + params.burstEveryMs
    }

    if (count > 0) options.emit(generator.next(count, lastTick, t))
    lastTick = t
  }

  function startTimer(): void {
    if (timer === undefined) timer = setInterval(tick, intervalMs)
  }

  function stopTimer(): void {
    if (timer !== undefined) {
      clearInterval(timer)
      timer = undefined
    }
  }

  return {
    get running() {
      return timer !== undefined
    },
    start() {
      stopTimer()
      generator.reset()
      resetCounters(now())
      startTimer()
    },
    pause() {
      stopTimer()
    },
    resume() {
      if (timer !== undefined) return
      const t = now()
      lastTick = t
      rebase(t)
      startTimer()
    },
    reset() {
      generator.reset()
      resetCounters(now())
    },
    configure(next) {
      const rateChanged = next.rate !== params.rate
      params = next
      generator.setParams(next)
      if (rateChanged) rebase(now())
      if (!next.burst) nextBurstAt = activeMs + next.burstEveryMs
    },
    dispose() {
      stopTimer()
    },
  }
}
