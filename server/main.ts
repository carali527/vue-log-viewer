/**
 * 啟動本機的 SSE 伺服器，讓 app 以 `?source=sse` 接上來。
 *
 *   npm run server
 *   npm run server -- --rate 200 --total 5000 --chaos off --port 4300
 *   npm run server -- --sections 1000    （每 1000 行一個區段，見 docs/adr/0009）
 */
import { parseArgs } from 'node:util'
import { startLogServer } from './logServer'

const { values } = parseArgs({
  options: {
    port: { type: 'string', default: '4300' },
    rate: { type: 'string', default: '1000' },
    total: { type: 'string' },
    chaos: { type: 'string', default: 'on' },
    seed: { type: 'string', default: '42' },
    sections: { type: 'string', default: '0' },
  },
})

const chaos = values.chaos !== 'off'
const server = await startLogServer({
  port: Number(values.port),
  rate: Number(values.rate),
  total: values.total === undefined ? undefined : Number(values.total),
  chaos,
  seed: Number(values.seed),
  sectionLines: Number(values.sections),
})

console.log(`SSE 伺服器已啟動：${server.url}`)
console.log(
  `每秒 ${values.rate} 行；${chaos ? '每個連線在 15 到 25 秒之間隨機切斷' : '不切斷連線'}。Ctrl+C 結束。`,
)
