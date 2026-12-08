/** @vitest-environment node */
import { afterEach, describe, expect, it } from 'vitest'
import { startLogServer, type RunningLogServer } from '../logServer'
import { NodeEventSource } from './nodeEventSource'

let running: RunningLogServer | undefined

afterEach(async () => {
  await running?.close()
  running = undefined
})

/** 把串流讀到 `end` 為止，回傳收到的行號。 */
function readUntilEnd(url: string): Promise<number[]> {
  return new Promise((resolve, reject) => {
    const seqs: number[] = []
    const source = new NodeEventSource(url)
    source.addEventListener('message', (event) => {
      seqs.push((JSON.parse(event.data) as { seq: number }).seq)
    })
    source.addEventListener('end', () => {
      source.close()
      resolve(seqs)
    })
    source.onerror = () => reject(new Error('連線中斷，但還沒收到 end'))
  })
}

describe('SSE 伺服器', () => {
  it('依序送出每一行，最後送出 end', async () => {
    running = await startLogServer({ rate: 2000, total: 120, chaos: false, seed: 7 })
    const seqs = await readUntilEnd(running.url)
    expect(seqs).toEqual(Array.from({ length: 120 }, (_, index) => index))
  })

  it('帶 lastEventId 連線時，從那一行的下一行開始', async () => {
    running = await startLogServer({ rate: 2000, total: 120, chaos: false, seed: 7 })
    const seqs = await readUntilEnd(`${running.url}?lastEventId=99`)
    expect(seqs).toEqual(Array.from({ length: 20 }, (_, index) => 100 + index))
  })

  it('同一個 seq 在不同連線上是同一行（種子固定）', async () => {
    running = await startLogServer({ rate: 2000, total: 30, chaos: false, seed: 7 })
    const first = await fetchLines(running.url)
    const again = await fetchLines(`${running.url}?lastEventId=9`)
    expect(again).toEqual(first.slice(10))
  })
})

/** 直接讀 HTTP 串流的原始文字，回傳每一行（message 事件）的 data。 */
async function fetchLines(url: string): Promise<string[]> {
  const response = await fetch(url)
  const body = await response.text()
  return body
    .split('\n\n')
    .filter((block) => !block.startsWith('event:') && block.startsWith('id:'))
    .map((block) => block.split('\n').find((line) => line.startsWith('data: ')) ?? '')
    .map((line) => line.slice('data: '.length))
}

describe('SSE 伺服器的參數', () => {
  it('total 之後不再產生新行', async () => {
    running = await startLogServer({ rate: 2000, total: 10, chaos: false })
    const seqs = await readUntilEnd(running.url)
    expect(seqs).toHaveLength(10)
    expect(running.produced()).toBe(10)
  })

  it('沒有 total 時會一直產生，直到關閉', async () => {
    running = await startLogServer({ rate: 2000, chaos: false })
    await new Promise((resolve) => setTimeout(resolve, 150))
    expect(running.produced()).toBeGreaterThan(0)
  })
})
