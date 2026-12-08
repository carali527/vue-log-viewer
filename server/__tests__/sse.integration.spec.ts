/** @vitest-environment node */
import { describe, expect, it } from 'vitest'
import { SseSource, type SseStatus } from '@/sources/sseSource'
import { startLogServer } from '../logServer'
import { NodeEventSource } from './nodeEventSource'

/**
 * 整合測試：真的啟動伺服器，隨機斷線下跑 60 秒。收到的行號必須從 0 開始連續、不重複、不遺漏。
 *
 * 要跑 60 秒，所以只在設定 `SSE_INTEGRATION=1` 時執行，見 `npm run test:integration`。
 */
describe.runIf(process.env.SSE_INTEGRATION === '1')('SSE 整合測試', () => {
  it('隨機斷線下跑 60 秒，行號連續、不重複、不遺漏', async () => {
    const server = await startLogServer({ rate: 1_000, chaos: true, pingMs: 5_000 })
    const seqs: number[] = []
    const statuses: SseStatus[] = []
    const source = new SseSource(server.url, {
      createEventSource: (url) => new NodeEventSource(url),
      subscribeVisibility: () => () => {},
    })
    source.onLines((lines) => {
      for (const line of lines) seqs.push(line.seq)
    })
    source.onStatus((status) => statuses.push(status))

    source.start()
    await new Promise((resolve) => setTimeout(resolve, 60_000))
    source.dispose()
    await server.close()

    // 斷線確實發生過，測試才有意義。
    const reconnects = statuses.filter(
      (status) => status.state === 'connecting' && status.attempt > 0,
    )
    expect(reconnects.length).toBeGreaterThan(0)

    expect(seqs.length).toBeGreaterThan(50_000)
    const firstWrong = seqs.findIndex((seq, index) => seq !== index)
    expect(firstWrong).toBe(-1)
  }, 90_000)
})
