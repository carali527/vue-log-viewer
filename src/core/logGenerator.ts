import type { GeneratorParams } from './generatorParams'
import { LOG_LEVELS, type LogLevel, type LogLine } from './logLine'
import { mulberry32, pick, randomHex, randomInt, type Random } from './random'
import { SECTION_END, SECTION_START } from './sections'

const SERVICES = ['payments', 'search', 'analytics', 'auth', 'billing', 'ingest', 'notify']
const METHODS = ['GET', 'GET', 'GET', 'POST', 'PUT', 'DELETE']
const PATHS = ['/v1/events', '/v1/ingest', '/v1/streams', '/v1/users/me', '/health', '/v1/search']
const STATUSES = [200, 200, 200, 201, 204, 304]

type Template = (r: Random) => string

const TEMPLATES: Record<LogLevel, readonly Template[]> = {
  ERROR: [
    (r) =>
      `connection refused upstream=${pick(r, SERVICES)}-api:443 attempt=${randomInt(r, 1, 5)}/5`,
    (r) =>
      `deadline exceeded read timeout service=${pick(r, SERVICES)} duration=${randomInt(r, 3000, 9000)}ms`,
    (r) =>
      `invalid checksum chunk=${randomInt(r, 1, 4096)} expected=${randomHex(r, 8)} got=${randomHex(r, 8)}`,
    (r) => `circuit breaker state CLOSED -> OPEN service=${pick(r, SERVICES)}`,
    (r) => `unhandled rejection in job=${randomHex(r, 12)} reason="socket hang up"`,
  ],
  WARN: [
    (r) =>
      `consumer lag above threshold partition=${randomInt(r, 0, 15)} lag=${randomInt(r, 5000, 90000)}`,
    (r) => `upstream timeout after ${randomInt(r, 1, 5) * 1000}ms service=${pick(r, SERVICES)}`,
    (r) => `retry scheduled backoff=${randomInt(r, 1, 8) * 250}ms request=req_${randomHex(r, 6)}`,
    (r) => `rate limit approaching ${randomInt(r, 8000, 9900)} / 10000 window=60s`,
    (r) =>
      `disk utilization ${randomInt(r, 80, 97)}.${randomInt(r, 0, 9)}% mount=/data available=${randomInt(r, 20, 400)}gb`,
  ],
  INFO: [
    (r) =>
      `request completed ${pick(r, STATUSES)} ${pick(r, METHODS)} ${pick(r, PATHS)} ${randomInt(r, 1, 400)}.${randomInt(r, 0, 9)}ms ${randomInt(r, 1, 90)}.${randomInt(r, 0, 9)}kb`,
    (r) =>
      `worker-${String(randomInt(r, 1, 16)).padStart(2, '0')} ready pid=${randomInt(r, 1000, 65000)} queue=${pick(r, SERVICES)}`,
    (r) =>
      `snapshot written path=/data/snapshots/${randomHex(r, 6)}.bin ${randomInt(r, 1, 900)}.${randomInt(r, 0, 9)}mb`,
    (r) =>
      `consumer rebalanced partitions=[${randomInt(r, 0, 3)}, ${randomInt(r, 4, 7)}, ${randomInt(r, 8, 11)}] generation=${randomInt(r, 1, 500)}`,
    (r) => `health check ok upstream=${pick(r, SERVICES)} latency=${randomInt(r, 1, 80)}ms`,
  ],
  DEBUG: [
    (r) => `cache hit key=user:${randomInt(r, 1, 99999)}:permissions ttl=${randomInt(r, 1, 600)}s`,
    (r) =>
      `pool: initialized ${randomInt(r, 4, 64)} connections in ${randomInt(r, 1, 40)}.${randomInt(r, 0, 9)}ms`,
    (r) => `payload decoded format=json fields=${randomInt(r, 3, 120)} trace=${randomHex(r, 16)}`,
    (r) => `span finished name=db.query rows=${randomInt(r, 0, 5000)} span=${randomHex(r, 8)}`,
  ],
}

const PADDING_KEYS = ['trace', 'span', 'region', 'node', 'tenant', 'build', 'shard']

// 如果被當成 HTML 渲染就會被執行的文字。
const HTML_SNIPPETS = [
  'rejected input value="<img src=x onerror=alert(1)>"',
  'user-agent=<script>alert(document.cookie)</script>',
  'template rendered <b>bold</b> <a href="javascript:alert(1)">link</a>',
  'unexpected tag <iframe src=//example.com></iframe> in comment body',
  'parsed shape <tensor shape=[3,224,224] dtype=float32>',
]

const ANSI_COLORS = [31, 32, 33, 34, 35, 36, 90]

/** 區段的名稱，依序使用，超過時循環。 */
const STEP_NAMES = [
  'checkout',
  'install',
  'build',
  'unit tests',
  'lint',
  'integration',
  'package',
  'deploy',
]

/** 含錯誤的區段比例。其餘區段不產生 ERROR 行，預設收合的規則才看得出效果。 */
const FAILING_SECTION_RATIO = 0.3

interface WeightTable {
  /** 各等級的累積權重，順序同 LOG_LEVELS。 */
  readonly cumulative: readonly number[]
  readonly total: number
}

/** `clean` 時 ERROR 的權重為 0。 */
function weightTable(levels: Record<LogLevel, number>, clean: boolean): WeightTable {
  let total = 0
  const cumulative = LOG_LEVELS.map(
    (level) => (total += clean && level === 'ERROR' ? 0 : levels[level]),
  )
  return { cumulative, total }
}

/**
 * 用指定 seed 的亂數產生 log 行。內容只取決於 seed、參數與前面已有幾行，
 * 與時間無關，所以同一個 seed 永遠產生同樣的串流。
 */
export class LogGenerator {
  private params: GeneratorParams
  private random: Random
  private seq = 0
  private weights: WeightTable = { cumulative: [], total: 0 }
  private cleanWeights: WeightTable = { cumulative: [], total: 0 }
  /** 目前是否在區段標記之間。 */
  private inSection = false
  /** 目前區段還剩幾行內容。 */
  private sectionLeft = 0
  /** 目前區段是否含錯誤。 */
  private failing = false
  /** 已開始的區段數，用來命名。 */
  private sectionCount = 0

  constructor(params: GeneratorParams) {
    this.params = params
    this.random = mulberry32(params.seed)
    this.updateWeights()
  }

  /** 目前已產生的行數，也就是下一行的 seq。 */
  get generated(): number {
    return this.seq
  }

  /** 從下一行開始生效。新的 seed 要在 `reset()` 之後才套用。 */
  setParams(params: GeneratorParams): void {
    this.params = params
    this.updateWeights()
  }

  /** 回到 seq 0，並用目前的 seed 重新建立亂數產生器。 */
  reset(): void {
    this.seq = 0
    this.random = mulberry32(this.params.seed)
    this.inSection = false
    this.sectionLeft = 0
    this.failing = false
    this.sectionCount = 0
  }

  /**
   * 產生 `count` 行，時間戳平均分布在 (fromTs, toTs]。
   * `sectionLines` 不是 0 時，標記也佔一行（起始標記、N 行內容、結束標記，然後下一個區段）。
   */
  next(count: number, fromTs: number, toTs: number): LogLine[] {
    const lines: LogLine[] = []
    const step = count > 0 ? (toTs - fromTs) / count : 0
    for (let i = 0; i < count; i++) {
      const ts = Math.round(fromTs + step * (i + 1))
      const marker = this.nextMarker()
      if (marker !== null) {
        lines.push({ seq: this.seq++, ts, level: 'INFO', text: marker })
        continue
      }
      const level = this.pickLevel()
      lines.push({ seq: this.seq++, ts, level, text: this.makeText(level) })
    }
    return lines
  }

  private updateWeights(): void {
    this.weights = weightTable(this.params.levels, false)
    this.cleanWeights = weightTable(this.params.levels, true)
  }

  /** 這一行是區段標記時回傳標記的文字；是一般行時回傳 null。 */
  private nextMarker(): string | null {
    if (this.params.sectionLines <= 0) {
      // 區段在途中被關掉：先把開著的區段結束，不留下沒有結束的區段。
      if (!this.inSection) return null
      this.inSection = false
      return SECTION_END
    }
    if (!this.inSection) {
      this.inSection = true
      this.sectionLeft = this.params.sectionLines
      // 只在開始區段時抽一次，決定整個區段是否含錯誤。
      this.failing = this.random() < FAILING_SECTION_RATIO
      this.sectionCount += 1
      const name = STEP_NAMES[(this.sectionCount - 1) % STEP_NAMES.length]
      return `${SECTION_START} ${name} #${this.sectionCount}`
    }
    if (this.sectionLeft === 0) {
      this.inSection = false
      return SECTION_END
    }
    this.sectionLeft -= 1
    return null
  }

  private pickLevel(): LogLevel {
    const clean = this.params.sectionLines > 0 && !this.failing && this.cleanWeights.total > 0
    const table = clean ? this.cleanWeights : this.weights
    const x = this.random() * table.total
    for (let i = 0; i < LOG_LEVELS.length; i++) {
      if (x < (table.cumulative[i] as number)) return LOG_LEVELS[i] as LogLevel
    }
    return 'INFO'
  }

  private makeText(level: LogLevel): string {
    const r = this.random
    const p = this.params
    let text = pick(r, TEMPLATES[level])(r)

    if (r() < p.htmlRatio) text += ' ' + pick(r, HTML_SNIPPETS)

    const long = r() < p.longLineRatio
    const target = long ? p.longLineLength : Math.round(p.lineLength * (0.5 + r()))
    if (long) {
      // 超長行帶一個很大的 payload 欄位，像是被整個印出來的 request body。
      const chunk = randomHex(r, 64)
      text += ' payload='
      text += chunk.repeat(Math.ceil((target - text.length) / chunk.length) + 1)
      text = text.slice(0, target)
    } else {
      while (text.length < target) {
        text += ` ${pick(r, PADDING_KEYS)}=${randomHex(r, 8)}`
      }
    }

    if (r() < p.ansiRatio) {
      const space = text.indexOf(' ')
      const end = space === -1 ? text.length : space
      const color = pick(r, ANSI_COLORS)
      text = `\x1b[${color}m${text.slice(0, end)}\x1b[0m${text.slice(end)}`
    }
    return text
  }
}
