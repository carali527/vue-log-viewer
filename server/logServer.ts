/**
 * 本機的 SSE 伺服器：用 LogGenerator 產生 log，以 Server-Sent Events 送給瀏覽器。
 *
 * - 行號（seq）同時是 SSE 的 `id`。斷線之後，用 `lastEventId`（或 `Last-Event-ID` 標頭）
 *   從下一行續傳，所以不重複也不遺漏。
 * - 所有連線共用同一份產生的行（保留最近 `retain` 行），同一個 seq 在任何連線上都是同一行。
 * - 時間戳由 seq 決定（`START + seq * 1000 / rate`），和什麼時候產生、什麼時候連上無關。
 * - `chaos` 開啟時，每個連線在 15 到 25 秒之間被隨機切斷一次，用來練習重連。
 *
 * 只用 node:http，不引入框架。
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { DEFAULT_PARAMS } from '../src/core/generatorParams'
import { LogGenerator } from '../src/core/logGenerator'
import type { LogLine } from '../src/core/logLine'

/** 行的時間戳從這個時刻起算，固定不變，讓同一個 seq 永遠有相同的時間。 */
const START_MS = 1_700_000_000_000

export interface LogServerOptions {
  port?: number
  /** 每秒產生的行數。 */
  rate?: number
  /** 產生到這個行數就結束：送出 `end`，之後不再產生。沒有設定時不會結束。 */
  total?: number
  /** 每個連線在 15 到 25 秒之間被隨機切斷一次。 */
  chaos?: boolean
  /** 保留最近幾行供續傳。更早的行不再提供，續傳會從最早保留的行開始。 */
  retain?: number
  seed?: number
  /** 每個區段的行數，0 或沒有設定代表不產生區段標記。見 `sectionLines`（產生器參數）。 */
  sectionLines?: number
  /** 心跳間隔（毫秒）。前端的閒置看門狗靠它區分「沒有資料」與「斷線」。 */
  pingMs?: number
  /** 隨機數，切斷時機用。測試可以固定。 */
  random?: () => number
}

export interface RunningLogServer {
  readonly port: number
  readonly url: string
  /** 已經產生到第幾行（下一行的 seq）。 */
  produced(): number
  close(): Promise<void>
}

const TICK_MS = 50
const TRIM_SLACK = 10_000
const CHAOS_MIN_MS = 15_000
const CHAOS_SPREAD_MS = 10_000
/** 每個節拍每個連線最多送出的行數。 */
const FLUSH_LINES = 5_000

export async function startLogServer(options: LogServerOptions = {}): Promise<RunningLogServer> {
  const rate = options.rate ?? 1_000
  const retain = options.retain ?? 500_000
  const pingMs = options.pingMs ?? 10_000
  const random = options.random ?? Math.random
  const generator = new LogGenerator({
    ...DEFAULT_PARAMS,
    rate,
    seed: options.seed ?? DEFAULT_PARAMS.seed,
    sectionLines: options.sectionLines ?? DEFAULT_PARAMS.sectionLines,
  })
  const startedAt = Date.now()

  /** 保留中的行；`lines[0]` 的 seq 是 `base`。 */
  let lines: LogLine[] = []
  let base = 0
  /** 下一行的 seq，也就是目前已經產生的行數。 */
  let produced = 0
  let ended = false
  const connections = new Set<Connection>()

  function timestampOf(seq: number): number {
    return START_MS + (seq * 1000) / rate
  }

  function generate(): void {
    // 依真實時間決定應該有多少行，所以即使計時器延遲，平均速率仍然正確。
    let target = Math.floor(((Date.now() - startedAt) * rate) / 1000)
    if (options.total !== undefined) target = Math.min(target, options.total)
    const count = target - produced
    if (count > 0) {
      const batch = generator.next(count, timestampOf(produced), timestampOf(target))
      for (const line of batch) lines.push(line)
      produced = target
      // 超過保留範圍時一次截掉一段，不必每個節拍都複製整個陣列。
      if (lines.length > retain + TRIM_SLACK) {
        const drop = lines.length - retain
        lines = lines.slice(drop)
        base += drop
      }
    }
    if (options.total !== undefined && produced >= options.total) ended = true
  }

  function produce(): void {
    if (!ended) generate()
    // 結束之後仍然要 flush：還沒送完的續傳與 `end` 事件都靠這裡送出。
    for (const connection of connections) connection.flush()
  }

  class Connection {
    /** 下一個要送出的 seq。 */
    cursor: number
    private done = false
    /** 等待瀏覽器讀完已送出的資料（drain）。 */
    private waiting = false
    readonly res: ServerResponse
    readonly onDone: () => void

    constructor(res: ServerResponse, from: number, onDone: () => void) {
      this.res = res
      this.cursor = from
      this.onDone = onDone
    }

    flush(): void {
      if (this.done || this.waiting) return
      // 續傳的位置已經被截掉：從最早保留的行開始。
      if (this.cursor < base) this.cursor = base
      // 一次最多送 FLUSH_LINES 行，剩下的留到下一個節拍。續傳很長時，不讓整個事件迴圈停住。
      for (let sent = 0; this.cursor < produced && sent < FLUSH_LINES; sent++) {
        const line = lines[this.cursor - base]
        this.cursor += 1
        // 瀏覽器讀不完時 write 回傳 false：等 drain 再繼續，不把整段續傳排進記憶體。
        if (line && !this.res.write(`id: ${this.cursor - 1}\ndata: ${JSON.stringify(line)}\n\n`)) {
          this.waiting = true
          this.res.once('drain', () => {
            this.waiting = false
            this.flush()
          })
          return
        }
      }
      if (ended && this.cursor >= produced) {
        this.res.write(`event: end\ndata: ${JSON.stringify({ total: produced })}\n\n`)
        this.finish()
      }
    }

    finish(): void {
      if (this.done) return
      this.done = true
      this.onDone()
      if (!this.res.writableEnded && !this.res.destroyed) this.res.end()
    }
  }

  function handle(req: IncomingMessage, res: ServerResponse): void {
    const url = new URL(req.url ?? '/', 'http://localhost')
    if (url.pathname !== '/logs') {
      res.writeHead(404, { 'Access-Control-Allow-Origin': '*' }).end()
      return
    }
    const header = req.headers['last-event-id']
    const last = url.searchParams.get('lastEventId') ?? (typeof header === 'string' ? header : null)
    // 伺服器重開過時，lastEventId 可能比已產生的行數還大：從目前的行開始送，否則要等到追上它才有資料。
    const from = last !== null && /^\d+$/.test(last) ? Math.min(Number(last) + 1, produced) : 0

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'Access-Control-Allow-Origin': '*',
    })
    res.write(': connected\n\n')

    const heartbeat = setInterval(() => {
      if (!res.writableEnded) res.write(`event: ping\ndata: ${Date.now()}\n\n`)
    }, pingMs)
    let chaos: ReturnType<typeof setTimeout> | undefined
    const connection = new Connection(res, from, () => {
      connections.delete(connection)
      clearInterval(heartbeat)
      clearTimeout(chaos)
    })
    connections.add(connection)
    if (options.chaos) {
      chaos = setTimeout(() => res.destroy(), CHAOS_MIN_MS + random() * CHAOS_SPREAD_MS)
    }
    // 用 res 的 close 偵測斷線：連線提早中斷時 Node 文件保證它會觸發；req 的 close 沒有這個保證。
    res.on('close', () => connection.finish())
    connection.flush()
  }

  const server = createServer(handle)
  await new Promise<void>((resolve) => server.listen(options.port ?? 0, '127.0.0.1', resolve))
  const address = server.address()
  const port = typeof address === 'object' && address !== null ? address.port : 0
  const timer = setInterval(produce, TICK_MS)

  return {
    port,
    url: `http://127.0.0.1:${port}/logs`,
    produced: () => produced,
    async close() {
      clearInterval(timer)
      // finish() 會把自己從 connections 移除；Set 在迭代中刪除目前這一項是安全的。
      for (const connection of connections) connection.finish()
      server.closeAllConnections()
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      )
    },
  }
}
