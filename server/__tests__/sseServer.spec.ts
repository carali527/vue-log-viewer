/** @vitest-environment node */
import { get } from 'node:http'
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
    // 第 99 行要先產生出來，這個連線才是正常的續傳（不是伺服器重開）。
    while (running.produced() <= 99) await new Promise((resolve) => setTimeout(resolve, 10))
    const seqs = await readUntilEnd(`${running.url}?lastEventId=99`)
    expect(seqs).toEqual(Array.from({ length: 20 }, (_, index) => 100 + index))
  })

  it('積壓很多行時分批送出，仍然依序送完，最後送出 end', async () => {
    // 超過一次 flush 的上限（5,000 行），確認剩下的行會在後續節拍送出，且 end 不會提早。
    running = await startLogServer({ rate: 100_000, total: 12_000, chaos: false, seed: 7 })
    await new Promise((resolve) => setTimeout(resolve, 300))
    const seqs = await readUntilEnd(running.url)
    expect(seqs).toEqual(Array.from({ length: 12_000 }, (_, index) => index))
  })

  it('慢的讀取端暫停讀取一段時間後，仍依序收到全部的行', async () => {
    running = await startLogServer({ rate: 100_000, total: 12_000, chaos: false, seed: 7 })
    await new Promise((resolve) => setTimeout(resolve, 300))
    const url = running.url
    const body = await new Promise<string>((resolve, reject) => {
      get(url, (response) => {
        // 先不讀，讓伺服器的寫入緩衝填滿（寫入回傳 false），之後再慢慢讀。
        response.pause()
        setTimeout(() => {
          let text = ''
          response.setEncoding('utf8')
          response.on('data', (chunk: string) => {
            text += chunk
          })
          response.on('end', () => resolve(text))
          response.on('error', reject)
          response.resume()
        }, 500)
      }).on('error', reject)
    })
    const ids = [...body.matchAll(/^id: (\d+)$/gm)].map((match) => Number(match[1]))
    expect(ids).toEqual(Array.from({ length: 12_000 }, (_, index) => index))
    expect(body).toContain('event: end')
  })

  it('lastEventId 比已產生的行數還大（伺服器重開過）時，從目前的行開始送', async () => {
    running = await startLogServer({ rate: 2000, chaos: false, seed: 7 })
    await new Promise((resolve) => setTimeout(resolve, 100))
    const seqs = await readFirst(`${running.url}?lastEventId=999999`, 3)
    const first = seqs[0] as number
    expect(first).toBeLessThanOrEqual(running.produced())
    expect(seqs).toEqual([first, first + 1, first + 2])
  })

  it('同一個 seq 在不同連線上是同一行（種子固定）', async () => {
    running = await startLogServer({ rate: 2000, total: 30, chaos: false, seed: 7 })
    const first = await fetchLines(running.url)
    const again = await fetchLines(`${running.url}?lastEventId=9`)
    expect(again).toEqual(first.slice(10))
  })
})

/** 讀到收到第 `count` 行為止，回傳收到的行號。 */
function readFirst(url: string, count: number): Promise<number[]> {
  return new Promise((resolve, reject) => {
    const seqs: number[] = []
    const source = new NodeEventSource(url)
    source.addEventListener('message', (event) => {
      seqs.push((JSON.parse(event.data) as { seq: number }).seq)
      if (seqs.length === count) {
        source.close()
        resolve(seqs)
      }
    })
    source.onerror = () => reject(new Error('連線中斷，還沒收到足夠的行'))
  })
}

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
