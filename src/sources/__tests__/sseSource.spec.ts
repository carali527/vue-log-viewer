import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LogLine } from '@/core/logLine'
import {
  HIDDEN_RELEASE_MS,
  IDLE_LIMIT_MS,
  SseSource,
  type EventSourceLike,
  type SseStatus,
} from '../sseSource'

/** 假的 EventSource：測試決定何時開啟、送訊息、失敗。 */
class FakeEventSource implements EventSourceLike {
  static instances: FakeEventSource[] = []
  onopen: ((event: Event) => void) | null = null
  onerror: ((event: Event) => void) | null = null
  closed = false
  readonly url: string
  private readonly listeners = new Map<string, ((event: MessageEvent<string>) => void)[]>()

  constructor(url: string) {
    this.url = url
    FakeEventSource.instances.push(this)
  }

  addEventListener(type: string, listener: (event: MessageEvent<string>) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener])
  }

  close(): void {
    this.closed = true
  }

  open(): void {
    this.onopen?.(new Event('open'))
  }

  fail(): void {
    this.onerror?.(new Event('error'))
  }

  send(type: string, data: string): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener({ data } as MessageEvent<string>)
    }
  }

  line(seq: number): void {
    this.send('message', JSON.stringify(log(seq)))
  }
}

const log = (seq: number): LogLine => ({ seq, ts: 0, level: 'INFO', text: `line ${seq}` })

const latest = (): FakeEventSource => {
  const source = FakeEventSource.instances[FakeEventSource.instances.length - 1]
  if (!source) throw new Error('沒有建立過 EventSource')
  return source
}

let visibility: ((hidden: boolean) => void) | undefined
let source: SseSource
let statuses: SseStatus[]
let received: number[]

const lastStatus = (): SseStatus => {
  const status = statuses[statuses.length - 1]
  if (!status) throw new Error('沒有狀態')
  return status
}

/** 讓批次的計時器（50 毫秒）跑完，讓已經收到的行送到 listener。 */
function flushBatch(): void {
  vi.advanceTimersByTime(50)
}

beforeEach(() => {
  vi.useFakeTimers()
  FakeEventSource.instances = []
  visibility = undefined
  received = []
  statuses = []
  source = new SseSource('http://test/logs', {
    createEventSource: (url) => new FakeEventSource(url),
    subscribeVisibility: (onChange) => {
      visibility = onChange
      return () => {
        visibility = undefined
      }
    },
  })
  source.onStatus((status) => statuses.push(status))
  source.onLines((lines) => {
    for (const line of lines) received.push(line.seq)
  })
})

afterEach(() => {
  source.dispose()
  vi.useRealTimers()
})

describe('SseSource 重連', () => {
  it('第一次連線不帶 lastEventId', () => {
    source.start()
    expect(latest().url).toBe('http://test/logs')
  })

  it('連線失敗後依 1、2、4、8 秒退避，之後上限 10 秒', () => {
    source.start()
    const delays: number[] = []
    for (let attempt = 0; attempt < 6; attempt += 1) {
      latest().fail()
      const status = lastStatus()
      if (status.state !== 'retrying') throw new Error(`預期 retrying，實際 ${status.state}`)
      delays.push(status.delayMs)
      vi.advanceTimersByTime(status.delayMs)
    }
    expect(delays).toEqual([1000, 2000, 4000, 8000, 10000, 10000])
    expect(FakeEventSource.instances).toHaveLength(7)
  })

  it('狀態顯示第幾次嘗試', () => {
    source.start()
    latest().fail()
    expect(lastStatus()).toEqual({ state: 'retrying', attempt: 1, delayMs: 1000 })
    vi.advanceTimersByTime(1000)
    expect(lastStatus()).toEqual({ state: 'connecting', attempt: 1 })
  })

  it('連上之後退避歸零', () => {
    source.start()
    latest().fail()
    vi.advanceTimersByTime(1000)
    latest().fail()
    vi.advanceTimersByTime(2000)
    latest().open()
    latest().fail()
    expect(lastStatus()).toEqual({ state: 'retrying', attempt: 1, delayMs: 1000 })
  })

  it('重連時帶上最後收到的 seq；重複的行被丟掉', () => {
    source.start()
    latest().open()
    latest().line(0)
    latest().line(1)
    latest().line(2)
    flushBatch()
    latest().fail()
    vi.advanceTimersByTime(1000)

    expect(latest().url).toBe('http://test/logs?lastEventId=2')
    latest().line(2)
    latest().line(3)
    flushBatch()
    expect(received).toEqual([0, 1, 2, 3])
  })

  it('伺服器重開後行號變小：接受新的行，但仍丟掉重複的行', () => {
    source.start()
    latest().open()
    latest().line(5000)
    flushBatch()
    latest().fail()
    vi.advanceTimersByTime(1000)
    expect(latest().url).toBe('http://test/logs?lastEventId=5000')

    latest().line(464)
    latest().line(465)
    latest().line(465)
    flushBatch()
    expect(received).toEqual([5000, 464, 465])
  })

  it('同一段時間內收到的行合成一批送出', () => {
    const batches: number[][] = []
    source.onLines((lines) => batches.push(lines.map((line) => line.seq)))
    source.start()
    latest().open()
    latest().line(0)
    latest().line(1)
    latest().line(2)
    expect(batches).toEqual([])
    flushBatch()
    expect(batches).toEqual([[0, 1, 2]])
  })
})

describe('SseSource 結束與閒置', () => {
  it('收到 end 之後關閉連線，不再重連，並送出還沒送出的行', () => {
    source.start()
    latest().open()
    latest().line(0)
    latest().send('end', '{"total":1}')
    expect(received).toEqual([0])
    expect(lastStatus()).toEqual({ state: 'ended' })
    expect(latest().closed).toBe(true)

    vi.advanceTimersByTime(60_000)
    expect(FakeEventSource.instances).toHaveLength(1)
  })

  it('閒置看門狗：超過 20 秒沒有資料就重連，心跳會重設計時', () => {
    source.start()
    latest().open()
    vi.advanceTimersByTime(15_000)
    latest().send('ping', '1')
    vi.advanceTimersByTime(IDLE_LIMIT_MS - 1)
    expect(lastStatus().state).toBe('open')

    vi.advanceTimersByTime(1)
    expect(lastStatus().state).toBe('retrying')
    expect(latest().closed).toBe(true)
  })
})

describe('SseSource 背景分頁與生命週期', () => {
  it('隱藏超過 30 秒就釋放連線；回到前景時帶著 lastEventId 續傳', () => {
    source.start()
    latest().open()
    latest().line(0)
    flushBatch()
    const first = latest()

    visibility?.(true)
    // 隱藏期間心跳照常送來（伺服器每 10 秒一次），閒置看門狗不會誤觸發。
    vi.advanceTimersByTime(10_000)
    first.send('ping', '1')
    vi.advanceTimersByTime(10_000)
    first.send('ping', '1')
    vi.advanceTimersByTime(HIDDEN_RELEASE_MS - 1 - 20_000)
    expect(first.closed).toBe(false)

    vi.advanceTimersByTime(1)
    expect(first.closed).toBe(true)
    expect(lastStatus()).toEqual({ state: 'released' })

    visibility?.(false)
    expect(latest().url).toBe('http://test/logs?lastEventId=0')
  })

  it('隱藏不到 30 秒就回到前景，之後的計時不會誤釋放連線', () => {
    source.start()
    latest().open()
    visibility?.(true)
    vi.advanceTimersByTime(10_000)
    visibility?.(false)
    // 回到前景之後，心跳照常送來；隱藏時排定的釋放計時器不能再生效。
    for (let beat = 0; beat < 4; beat += 1) {
      latest().send('ping', '1')
      vi.advanceTimersByTime(10_000)
    }
    expect(FakeEventSource.instances).toHaveLength(1)
    expect(latest().closed).toBe(false)
    expect(statuses.some((status) => status.state === 'released')).toBe(false)
  })

  it('pause 關閉連線；resume 從暫停的地方續傳', () => {
    source.start()
    latest().open()
    latest().line(0)
    flushBatch()
    source.pause()
    expect(latest().closed).toBe(true)

    vi.advanceTimersByTime(60_000)
    expect(FakeEventSource.instances).toHaveLength(1)

    source.resume()
    expect(latest().url).toBe('http://test/logs?lastEventId=0')
  })

  it('clear 從第一行重新開始，並丟掉尚未送出的行', () => {
    source.start()
    latest().open()
    latest().line(0)
    source.clear()
    flushBatch()
    expect(received).toEqual([])

    expect(latest().url).toBe('http://test/logs')
    latest().line(0)
    flushBatch()
    expect(received).toEqual([0])
  })

  it('dispose 關閉連線與計時器，之後不會再建立連線', () => {
    source.start()
    latest().open()
    source.dispose()
    expect(latest().closed).toBe(true)

    vi.advanceTimersByTime(60_000)
    expect(FakeEventSource.instances).toHaveLength(1)
  })
})
