import { LOG_LEVELS, type LogLevel } from './logLine'

export interface GeneratorParams {
  /** 每秒行數。 */
  rate: number
  seed: number
  /** 各等級的相對權重。 */
  levels: Record<LogLevel, number>
  /** 一般行的平均訊息長度（字元數）。 */
  lineLength: number
  /** 含 ANSI 色碼的行所佔比例，0 到 1。 */
  ansiRatio: number
  /** 超長行所佔比例，0 到 1。 */
  longLineRatio: number
  /** 超長行的字元數。 */
  longLineLength: number
  /** 含類似 HTML 文字的行所佔比例，0 到 1。 */
  htmlRatio: number
  /** 在一般速度之外，定期多送出一大批。 */
  burst: boolean
  burstEveryMs: number
  burstLines: number
  /** 每個區段的行數（不含標記）。0 代表不產生區段標記。見 docs/adr/0009-sections-and-the-visible-row-index.md。 */
  sectionLines: number
}

export const RATE_MIN = 100
export const RATE_MAX = 50_000
export const LONG_LINE_MAX = 10_000
export const SECTION_LINES_MAX = 100_000
/** 區段的行數不能太少，否則標題列比內容還多。 */
export const SECTION_LINES_MIN = 10

export const DEFAULT_PARAMS: Readonly<GeneratorParams> = Object.freeze({
  rate: 1_000,
  seed: 42,
  levels: Object.freeze({ ERROR: 1, WARN: 4, INFO: 70, DEBUG: 25 }),
  lineLength: 80,
  ansiRatio: 0.02,
  longLineRatio: 0.001,
  longLineLength: 4_000,
  htmlRatio: 0.002,
  burst: false,
  burstEveryMs: 5_000,
  burstLines: 5_000,
  sectionLines: 0,
})

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function finiteOr(value: number | undefined, fallback: number): number {
  return value !== undefined && Number.isFinite(value) ? value : fallback
}

/** 補上缺少的欄位，並把每個值限制在安全範圍內。 */
export function normalizeParams(input: Partial<GeneratorParams> = {}): GeneratorParams {
  const d = DEFAULT_PARAMS
  const levels = { ...d.levels }
  if (input.levels) {
    for (const level of LOG_LEVELS) {
      levels[level] = Math.max(0, finiteOr(input.levels[level], d.levels[level]))
    }
    if (LOG_LEVELS.every((level) => levels[level] === 0)) Object.assign(levels, d.levels)
  }
  return {
    rate: Math.round(clamp(finiteOr(input.rate, d.rate), RATE_MIN, RATE_MAX)),
    seed: Math.trunc(finiteOr(input.seed, d.seed)) >>> 0,
    levels,
    lineLength: Math.round(clamp(finiteOr(input.lineLength, d.lineLength), 20, 1_000)),
    ansiRatio: clamp(finiteOr(input.ansiRatio, d.ansiRatio), 0, 1),
    longLineRatio: clamp(finiteOr(input.longLineRatio, d.longLineRatio), 0, 1),
    longLineLength: Math.round(
      clamp(finiteOr(input.longLineLength, d.longLineLength), 1_000, LONG_LINE_MAX),
    ),
    htmlRatio: clamp(finiteOr(input.htmlRatio, d.htmlRatio), 0, 1),
    burst: input.burst ?? d.burst,
    burstEveryMs: Math.round(clamp(finiteOr(input.burstEveryMs, d.burstEveryMs), 1_000, 60_000)),
    burstLines: Math.round(clamp(finiteOr(input.burstLines, d.burstLines), 100, 50_000)),
    sectionLines: normalizeSectionLines(finiteOr(input.sectionLines, d.sectionLines)),
  }
}

/** 0 是關閉；其他值限制在 [SECTION_LINES_MIN, SECTION_LINES_MAX]。 */
function normalizeSectionLines(value: number): number {
  const rounded = Math.round(value)
  if (rounded <= 0) return 0
  return clamp(rounded, SECTION_LINES_MIN, SECTION_LINES_MAX)
}

// 網址參數的名稱。只寫入和預設值不同的值，分享的連結才會短。
const NUMBER_KEYS = {
  rate: 'rate',
  seed: 'seed',
  lineLength: 'len',
  ansiRatio: 'ansi',
  longLineRatio: 'long',
  longLineLength: 'longLen',
  htmlRatio: 'html',
  burstEveryMs: 'burstEvery',
  burstLines: 'burstLines',
  sectionLines: 'sections',
} as const satisfies Partial<Record<keyof GeneratorParams, string>>

type NumberField = keyof typeof NUMBER_KEYS

function readNumber(search: URLSearchParams, key: string): number | undefined {
  const raw = search.get(key)
  if (raw === null || raw.trim() === '') return undefined
  const value = Number(raw)
  return Number.isFinite(value) ? value : undefined
}

export function readGeneratorParams(search: URLSearchParams): GeneratorParams {
  const input: Partial<GeneratorParams> = {}
  for (const [field, key] of Object.entries(NUMBER_KEYS) as [NumberField, string][]) {
    const value = readNumber(search, key)
    if (value !== undefined) input[field] = value
  }
  const burst = search.get('burst')
  if (burst !== null) input.burst = burst === '1' || burst === 'true'
  const levels = search.get('levels')
  if (levels !== null) {
    const parts = levels.split(',').map(Number)
    if (parts.length === LOG_LEVELS.length && parts.every(Number.isFinite)) {
      input.levels = Object.fromEntries(LOG_LEVELS.map((level, i) => [level, parts[i]])) as Record<
        LogLevel,
        number
      >
    }
  }
  return normalizeParams(input)
}

/** 把參數直接寫進 `search`，不動其他無關的參數。 */
export function writeGeneratorParams(search: URLSearchParams, params: GeneratorParams): void {
  const d = DEFAULT_PARAMS
  for (const [field, key] of Object.entries(NUMBER_KEYS) as [NumberField, string][]) {
    if (params[field] === d[field]) search.delete(key)
    else search.set(key, String(params[field]))
  }
  if (params.burst === d.burst) search.delete('burst')
  else search.set('burst', params.burst ? '1' : '0')
  const sameLevels = LOG_LEVELS.every((level) => params.levels[level] === d.levels[level])
  if (sameLevels) search.delete('levels')
  else search.set('levels', LOG_LEVELS.map((level) => params.levels[level]).join(','))
}
