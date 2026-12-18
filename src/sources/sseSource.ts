import type { LogLine } from '@/core/logLine'
import type { LinesListener, LogSource } from './logSource'

/** 這個 class 用到的 EventSource 介面，測試可以傳入假的。 */
export interface EventSourceLike {
  onopen: ((event: Event) => void) | null
  onerror: ((event: Event) => void) | null
  addEventListener(type: string, listener: (event: MessageEvent<string>) => void): void
  close(): void
}

export type SseStatus =
  /** 第一次連線，或重連中（`attempt` 是第幾次嘗試）。 */
  | { state: 'connecting'; attempt: number }
  | { state: 'open' }
  /** 連線失敗，`delayMs` 之後再試。 */
  | { state: 'retrying'; attempt: number; delayMs: number }
  /** 分頁隱藏太久而釋放連線，回到前景時會續傳。 */
  | { state: 'released' }
  /** 伺服器送出 `end`，不會再重連。 */
  | { state: 'ended' }
  | { state: 'paused' }

export type SseStatusListener = (status: SseStatus) => void

export interface SseSourceOptions {
  createEventSource?: (url: string) => EventSourceLike
  /**
   * 訂閱可見性變化。回傳取消訂閱的函式。預設用 `document`。
   * 回呼的參數是「是否隱藏」。
   */
  subscribeVisibility?: (onChange: (hidden: boolean) => void) => () => void
}

/** 退避：1、2、4、8 秒，之後固定 10 秒。 */
export const BACKOFF_BASE_MS = 1_000
export const BACKOFF_CAP_MS = 10_000
/** 超過這段時間沒有任何資料（包括心跳）就視為斷線。中間的 proxy 可能不會把斷線傳給瀏覽器。 */
export const IDLE_LIMIT_MS = 20_000
/** 分頁隱藏超過這段時間就釋放連線。 */
export const HIDDEN_RELEASE_MS = 30_000
/** 同一段時間內的行合成一批送出，避免每一行都觸發一次寫入。 */
const FLUSH_MS = 50

export function backoffDelay(failures: number): number {
  if (failures <= 0) return 0
  return Math.min(BACKOFF_BASE_MS * 2 ** (failures - 1), BACKOFF_CAP_MS)
}

const defaultCreate = (url: string): EventSourceLike => new EventSource(url)

const defaultSubscribeVisibility = (onChange: (hidden: boolean) => void): (() => void) => {
  const listener = () => onChange(document.hidden)
  document.addEventListener('visibilitychange', listener)
  return () => document.removeEventListener('visibilitychange', listener)
}

/**
 * 從伺服器的 SSE 串流接收 log。
 *
 * 重連由這個 class 自己管理，不用 EventSource 內建的重連：連線失敗時先關掉它，
 * 再依退避時間自己重新連線，並帶上最後收到的 seq，伺服器從下一行續傳。
 * 另外有三件事 EventSource 做不到：閒置看門狗、隱藏太久時釋放連線、收到 `end` 後不再重連。
 */
export class SseSource implements LogSource {
  private readonly url: string
  private readonly createEventSource: (url: string) => EventSourceLike
  private readonly subscribeVisibility: (onChange: (hidden: boolean) => void) => () => void
  private readonly lineListeners = new Set<LinesListener>()
  private readonly statusListeners = new Set<SseStatusListener>()
  private unsubscribeVisibility: (() => void) | undefined

  private source: EventSourceLike | undefined
  private lastSeq = -1
  private pending: LogLine[] = []
  private failures = 0
  private running = false
  private ended = false
  private hiddenReleased = false

  private retryTimer: ReturnType<typeof setTimeout> | undefined
  private idleTimer: ReturnType<typeof setTimeout> | undefined
  private hiddenTimer: ReturnType<typeof setTimeout> | undefined
  private flushTimer: ReturnType<typeof setTimeout> | undefined

  constructor(url: string, options: SseSourceOptions = {}) {
    this.url = url
    this.createEventSource = options.createEventSource ?? defaultCreate
    this.subscribeVisibility = options.subscribeVisibility ?? defaultSubscribeVisibility
  }

  /** 從第一行開始：重置目前的位置，連線時不帶 lastEventId。 */
  start(): void {
    this.lastSeq = -1
    this.pending = []
    this.ended = false
    this.failures = 0
    this.running = true
    this.hiddenReleased = false
    this.subscribeOnce()
    this.connect()
  }

  pause(): void {
    this.running = false
    this.release()
    this.emitStatus({ state: 'paused' })
  }

  /** 從暫停的地方續傳。暫停期間伺服器產生的行仍然保留著，會一併收到。 */
  resume(): void {
    if (this.running || this.ended) return
    this.running = true
    this.connect()
  }

  /** 從第一行重新開始。之前排定或送達途中的批次都丟掉。 */
  clear(): void {
    this.lastSeq = -1
    this.pending = []
    clearTimeout(this.flushTimer)
    this.flushTimer = undefined
    this.ended = false
    this.failures = 0
    if (this.running) this.connect()
  }

  dispose(): void {
    this.running = false
    this.release()
    this.unsubscribeVisibility?.()
    this.unsubscribeVisibility = undefined
    this.lineListeners.clear()
    this.statusListeners.clear()
  }

  onLines(listener: LinesListener): () => void {
    this.lineListeners.add(listener)
    return () => {
      this.lineListeners.delete(listener)
    }
  }

  onStatus(listener: SseStatusListener): () => void {
    this.statusListeners.add(listener)
    return () => {
      this.statusListeners.delete(listener)
    }
  }

  private subscribeOnce(): void {
    if (this.unsubscribeVisibility) return
    this.unsubscribeVisibility = this.subscribeVisibility((hidden) => this.onVisibility(hidden))
  }

  private connect(): void {
    this.closeSource()
    if (!this.running || this.ended || this.hiddenReleased) return
    this.emitStatus({ state: 'connecting', attempt: this.failures })
    const query = this.lastSeq >= 0 ? `?lastEventId=${this.lastSeq}` : ''
    const source = this.createEventSource(`${this.url}${query}`)
    this.source = source
    source.onopen = () => {
      this.failures = 0
      this.emitStatus({ state: 'open' })
      this.armIdle()
    }
    source.addEventListener('message', (event) => this.onLine(event))
    source.addEventListener('ping', () => this.armIdle())
    source.addEventListener('end', () => this.onEnd())
    // 由我們自己重連：先關掉 EventSource，它就不會自動重連。
    source.onerror = () => this.onFailure()
  }

  private onLine(event: MessageEvent<string>): void {
    this.armIdle()
    let line: LogLine
    try {
      line = JSON.parse(event.data) as LogLine
    } catch {
      return
    }
    // 伺服器重開過時，行號會從較小的數字重新開始：這時接受新的行號，不當成重複。
    if (line.seq < this.lastSeq) this.lastSeq = line.seq - 1
    // 其餘情況仍然以 seq 去重。
    if (line.seq <= this.lastSeq) return
    this.lastSeq = line.seq
    this.pending.push(line)
    this.flushTimer ??= setTimeout(() => this.flush(), FLUSH_MS)
  }

  private flush(): void {
    clearTimeout(this.flushTimer)
    this.flushTimer = undefined
    if (this.pending.length === 0) return
    const batch = this.pending
    this.pending = []
    for (const listener of this.lineListeners) listener(batch)
  }

  private onEnd(): void {
    this.ended = true
    this.closeSource()
    this.flush()
    this.emitStatus({ state: 'ended' })
  }

  private onFailure(): void {
    this.closeSource()
    if (!this.running || this.ended || this.hiddenReleased) return
    this.failures += 1
    const delayMs = backoffDelay(this.failures)
    this.emitStatus({ state: 'retrying', attempt: this.failures, delayMs })
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined
      this.connect()
    }, delayMs)
  }

  private armIdle(): void {
    clearTimeout(this.idleTimer)
    this.idleTimer = setTimeout(() => this.onFailure(), IDLE_LIMIT_MS)
  }

  private onVisibility(hidden: boolean): void {
    clearTimeout(this.hiddenTimer)
    this.hiddenTimer = undefined
    if (hidden) {
      if (!this.running || this.hiddenReleased) return
      this.hiddenTimer = setTimeout(() => {
        this.hiddenTimer = undefined
        this.hiddenReleased = true
        this.release()
        this.emitStatus({ state: 'released' })
      }, HIDDEN_RELEASE_MS)
      return
    }
    if (!this.hiddenReleased) return
    this.hiddenReleased = false
    this.connect()
  }

  /** 關掉連線與所有計時器，但不改變「是否執行中」。 */
  private release(): void {
    this.closeSource()
    clearTimeout(this.retryTimer)
    this.retryTimer = undefined
    clearTimeout(this.hiddenTimer)
    this.hiddenTimer = undefined
  }

  private closeSource(): void {
    clearTimeout(this.idleTimer)
    this.idleTimer = undefined
    clearTimeout(this.retryTimer)
    this.retryTimer = undefined
    if (this.source) {
      this.source.onopen = null
      this.source.onerror = null
      this.source.close()
      this.source = undefined
    }
  }

  private emitStatus(status: SseStatus): void {
    for (const listener of this.statusListeners) listener(status)
  }
}
