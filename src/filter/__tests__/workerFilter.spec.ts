import { describe, expect, it } from 'vitest'
import { reactive } from 'vue'
import type { FilterCriteria } from '@/core/logFilter'
import { LOG_LEVELS, type LogLine } from '@/core/logLine'
import { FilterCore } from '../filterCore'
import type { FromFilterWorker, ToFilterWorker } from '../filterProtocol'
import { WorkerFilter, type FilterChannel, type FilterWorkerLike } from '../workerFilter'

const line = (seq: number, text: string): LogLine => ({ seq, ts: 0, level: 'INFO', text })

/**
 * 不自動回覆的假 worker：訊息照常交給 FilterCore 處理，但回覆先留著，
 * 由測試決定什麼時候、以什麼順序送回，用來模擬結果亂序到達。
 */
class ManualWorker implements FilterWorkerLike {
  onmessage: ((event: MessageEvent<FromFilterWorker>) => void) | null = null
  private readonly core = new FilterCore()
  readonly replies: FromFilterWorker[] = []

  postMessage(message: ToFilterWorker): void {
    // 和真的 Worker 一樣複製訊息：不能複製的資料（Proxy）會在這裡丟出錯誤。
    this.replies.push(...this.core.handle(structuredClone(message)))
  }

  /** 送回第 `index` 個尚未送達的回覆。 */
  deliver(index: number): void {
    const [reply] = this.replies.splice(index, 1)
    this.onmessage?.({ data: reply } as MessageEvent<FromFilterWorker>)
  }

  terminate(): void {
    this.onmessage = null
  }
}

function matchesOf(view: FilterChannel): number[] {
  return Array.from({ length: view.count }, (_, index) => view.positionAt(index) ?? -1)
}

const everything: FilterCriteria = { levels: LOG_LEVELS, query: '' }

describe('WorkerFilter 的世代', () => {
  it('能傳送響應式的條件與行（它們是 Proxy，直接傳送會失敗）', () => {
    const worker = new ManualWorker()
    const filter = new WorkerFilter(() => worker)
    const view = filter.open()
    const lines = reactive<LogLine[]>([{ seq: 0, ts: 0, level: 'ERROR', text: 'alpha' }])
    const criteria = reactive<FilterCriteria>({ levels: ['ERROR'], query: 'alpha' })

    expect(() => {
      filter.append(0, lines.slice())
      view.setCriteria(criteria)
    }).not.toThrow()

    // 條件之前已經送出的行在副本裡，條件的回覆就包含它。
    worker.deliver(0)
    expect(matchesOf(view)).toEqual([0])
  })

  it('換條件之後，舊條件的結果晚到也不會覆蓋新的結果', () => {
    const worker = new ManualWorker()
    const filter = new WorkerFilter(() => worker)
    const view = filter.open()
    // 回覆依序排在 replies：[0] 是 query=alpha（世代 1）、[1] 是 query=beta（世代 2）。
    filter.append(0, [line(0, 'alpha'), line(1, 'beta'), line(2, 'alpha beta')])
    view.setCriteria({ levels: LOG_LEVELS, query: 'alpha' })
    view.setCriteria({ levels: LOG_LEVELS, query: 'beta' })
    expect(worker.replies.map((reply) => reply.gen)).toEqual([1, 2])

    // 先送達目前世代（beta），之後舊世代的結果才到：畫面必須維持 beta 的結果。
    worker.deliver(1)
    expect(matchesOf(view)).toEqual([1, 2])
    worker.deliver(0)
    expect(matchesOf(view)).toEqual([1, 2])
  })

  it('清空後，之前的結果立即丟掉，舊世代的增量結果也不會再套用', () => {
    const worker = new ManualWorker()
    const filter = new WorkerFilter(() => worker)
    const view = filter.open()
    view.setCriteria(everything)
    worker.deliver(0)
    filter.append(0, [line(0, 'a'), line(1, 'b')])
    worker.deliver(0)
    expect(view.count).toBe(2)

    filter.append(0, [line(2, 'c')])
    filter.reset()
    expect(view.count).toBe(0)

    // 清空前送出的增量（世代已經過期）到達，不能讓結果重新出現。
    worker.deliver(0)
    expect(view.count).toBe(0)
  })

  it('只有目前世代的結果會改變畫面，並通知監聽者', () => {
    const worker = new ManualWorker()
    const filter = new WorkerFilter(() => worker)
    const view = filter.open()
    let notified = 0
    const stop = view.onChange(() => {
      notified += 1
    })
    view.setCriteria(everything)
    filter.append(0, [line(0, 'a')])
    worker.deliver(0)
    expect(notified).toBe(1)
    worker.deliver(0)
    expect(notified).toBe(2)
    stop()
    filter.append(1, [line(1, 'b')])
    worker.deliver(0)
    expect(notified).toBe(2)
  })

  it('visibleStart 跳過已截斷、但 worker 還沒回報移除的位置', () => {
    const worker = new ManualWorker()
    const filter = new WorkerFilter(() => worker)
    const view = filter.open()
    view.setCriteria(everything)
    filter.append(0, [line(0, 'a'), line(1, 'b'), line(2, 'c')])
    worker.deliver(0)
    worker.deliver(0)
    expect(view.visibleStart(2)).toBe(2)
    expect(view.count - view.visibleStart(2)).toBe(1)
  })

  it('epoch 只有在已有的位置被改寫時才改變：新行接在後面不變，重新篩選與清空會變', () => {
    const worker = new ManualWorker()
    const filter = new WorkerFilter(() => worker)
    const view = filter.open()
    view.setCriteria(everything)
    worker.deliver(0)
    const start = view.epoch

    filter.append(0, [line(0, 'a')])
    worker.deliver(0)
    expect(view.epoch).toBe(start)

    view.setCriteria({ levels: LOG_LEVELS, query: 'a' })
    worker.deliver(0)
    expect(view.epoch).toBe(start + 1)

    filter.reset()
    expect(view.epoch).toBe(start + 2)
  })
})

describe('WorkerFilter 的多個視圖', () => {
  it('同一個 worker 的兩個視圖各自的條件與結果互不影響', () => {
    const worker = new ManualWorker()
    const filter = new WorkerFilter(() => worker)
    const all = filter.open()
    const errors = filter.open()
    all.setCriteria(everything)
    errors.setCriteria({ levels: ['ERROR'], query: '' })
    filter.append(0, [line(0, 'a'), { ...line(1, 'b'), level: 'ERROR' }])

    // 每則訊息的結果都依視圖送回；全部送達後，兩個視圖各自的結果正確。
    while (worker.replies.length > 0) worker.deliver(0)
    expect(matchesOf(all)).toEqual([0, 1])
    expect(errors.count).toBe(1)
    expect(errors.positionAt(0)).toBe(1)
  })
})
