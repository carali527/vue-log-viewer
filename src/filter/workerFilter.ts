import type { FilterCriteria } from '@/core/logFilter'
import type { LogLine } from '@/core/logLine'
import { FilterCore } from './filterCore'
import type { FromFilterWorker, ToFilterWorker } from './filterProtocol'

/** 這個 class 用到的 Worker 介面，測試可以傳入假的。 */
export interface FilterWorkerLike {
  onmessage: ((event: MessageEvent<FromFilterWorker>) => void) | null
  postMessage(message: ToFilterWorker): void
  terminate(): void
}

export type FilterWorkerFactory = () => FilterWorkerLike

const createFilterWorker = (): FilterWorkerLike =>
  new Worker(new URL('./filter.worker.ts', import.meta.url), {
    type: 'module',
    name: 'log-filter',
  })

/**
 * 沒有 Worker 的環境（測試）用的替代品：訊息在主執行緒處理，結果在下一個微任務送回。
 * 呼叫端看到的時序和真的 worker 一樣是非同步的，只是不會跨執行緒。
 */
export function createInlineFilterWorker(): FilterWorkerLike {
  const core = new FilterCore()
  const worker: FilterWorkerLike = {
    onmessage: null,
    postMessage(message) {
      // 和真的 Worker 一樣複製訊息：不能複製的資料（例如響應式的 Proxy）在這裡就會丟出錯誤。
      const replies = core.handle(structuredClone(message))
      queueMicrotask(() => {
        for (const reply of replies) worker.onmessage?.({ data: reply } as MessageEvent<FromFilterWorker>)
      })
    },
    terminate() {
      worker.onmessage = null
    },
  }
  return worker
}

/** 有 Worker 就用 Worker；否則用主執行緒的替代品。 */
export const defaultFilterWorkerFactory: FilterWorkerFactory = () =>
  typeof Worker === 'function' ? createFilterWorker() : createInlineFilterWorker()

/** 第一個 >= `value` 的索引。`sorted` 必須遞增。 */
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

/**
 * 一個視圖：一組條件，與它目前符合的行的位置。由 WorkerFilter 開啟與管理。
 *
 * 結果以世代區分。每次換條件或清空都開始新的世代，之後才到達的舊世代結果直接丟掉，
 * 快速連續改條件時，舊條件的結果不會蓋過新的。
 * 換條件到新結果回來之前，畫面保留舊的結果；清空則立即丟掉。
 */
export class FilterChannel {
  private gen = 0
  private criteria: FilterCriteria | undefined
  /** 符合行的絕對位置，遞增。 */
  private positions: number[] = []
  private readonly listeners = new Set<() => void>()

  constructor(
    readonly id: number,
    private readonly client: WorkerFilter,
  ) {}

  /** 位置 `dropped`（含）之後的符合行。截斷後 worker 還沒回報的位置會被跳過。 */
  visibleStart(dropped: number): number {
    return firstAtLeast(this.positions, dropped)
  }

  /** 第 `index` 個符合行的絕對位置。 */
  positionAt(index: number): number | undefined {
    return this.positions[index]
  }

  get count(): number {
    return this.positions.length
  }

  setCriteria(criteria: FilterCriteria): void {
    // 複製成一般物件：條件常來自響應式的 store，Proxy 不能用 postMessage 傳送。
    this.criteria = { levels: [...criteria.levels], query: criteria.query }
    this.send()
  }

  /** 清空時呼叫：丟掉目前的結果，並開始新的世代重送條件（見 WorkerFilter.reset）。 */
  clear(): void {
    this.positions = []
    this.emit()
    this.send()
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** 有條件才送出，並開始新的世代。 */
  private send(): void {
    if (this.criteria === undefined) return
    this.gen += 1
    this.client.postCriteria(this.id, this.gen, this.criteria)
  }

  /** 收到屬於這個視圖、且世代相符的結果。 */
  receive(message: FromFilterWorker): void {
    if (message.gen !== this.gen) return
    if (message.reset) {
      this.positions = Array.from(message.positions)
    } else {
      this.positions.splice(0, message.removed)
      for (const position of message.positions) this.positions.push(position)
    }
    this.emit()
  }

  private emit(): void {
    for (const listener of this.listeners) listener()
  }
}

/**
 * 主執行緒這一端：一個 worker、一份 buffer 副本，可以同時開啟多個視圖（見 FilterChannel）。
 *
 * 呼叫端送出 buffer 的變動（`append`）與清空（`reset`），各視圖各自的條件與結果互不影響。
 */
export class WorkerFilter {
  private readonly worker: FilterWorkerLike
  private readonly channels = new Map<number, FilterChannel>()
  private nextId = 0
  /** 預設視圖：沒有明確開啟視圖時，條件與結果都由它處理。 */
  private readonly primary: FilterChannel

  constructor(createWorker: FilterWorkerFactory = defaultFilterWorkerFactory) {
    this.worker = createWorker()
    this.worker.onmessage = (event) => this.receive(event.data)
    this.primary = this.open()
  }

  /** 開啟一個新的視圖。 */
  open(): FilterChannel {
    const channel = new FilterChannel(this.nextId, this)
    this.channels.set(channel.id, channel)
    this.nextId += 1
    return channel
  }

  visibleStart(dropped: number): number {
    return this.primary.visibleStart(dropped)
  }

  positionAt(index: number): number | undefined {
    return this.primary.positionAt(index)
  }

  get count(): number {
    return this.primary.count
  }

  setCriteria(criteria: FilterCriteria): void {
    this.primary.setCriteria(criteria)
  }

  onChange(listener: () => void): () => void {
    return this.primary.onChange(listener)
  }

  /**
   * buffer 被清空：所有視圖的結果立即丟掉，並以新的世代重送條件。
   * 清空前送出、還沒送達的舊結果因為世代過期，不會再套用。
   */
  reset(): void {
    this.post({ type: 'reset' })
    for (const channel of this.channels.values()) channel.clear()
  }

  /** 送出 buffer 的變動。見 ToFilterWorker 的 `lines`。 */
  append(dropped: number, lines: LogLine[]): void {
    // 複製成一般物件：深層響應式的 store 給的是 Proxy，不能用 postMessage 傳送。
    this.post({ type: 'lines', dropped, lines: lines.map((line) => ({ ...line })) })
  }

  dispose(): void {
    this.channels.clear()
    this.worker.onmessage = null
    this.worker.terminate()
  }

  /** @internal 由 FilterChannel 呼叫。 */
  postCriteria(view: number, gen: number, criteria: FilterCriteria): void {
    this.post({ type: 'criteria', view, gen, criteria })
  }

  private receive(message: FromFilterWorker): void {
    this.channels.get(message.view)?.receive(message)
  }

  private post(message: ToFilterWorker): void {
    this.worker.postMessage(message)
  }
}
