/**
 * 把 bench/results/ 的原始結果彙總成 snapshot（bench/snapshot.json）。
 *
 * 這一層只做數字的判斷：依條件分組、排除疑似睡眠的執行、算出每一欄的範圍。
 * 格式化與寫進文件在 render.ts 與 docs.ts。
 */
import { readdir, readFile } from 'node:fs/promises'
import {
  STRATEGY_NAMES,
  naiveStrategies,
  readStrategies,
  type Strategies,
  type StrategyName,
} from '../src/strategies.ts'

/** 預熱用牆鐘時間計算。超過上限這麼多秒，表示量測前電腦睡眠過（睡眠時間被算進預熱）。 */
export const SLEEP_SLACK_SECONDS = 5

/** 只有乾淨的 git commit 才能發佈；未記錄版本、有未提交的改動，都不行。 */
const CLEAN_VERSION = /^[0-9a-f]{7,40}$/

/** 每次執行的量測結果（欄位對應 run.ts 的 RunResult；舊結果檔可能缺少部分欄位）。 */
export interface RawRun {
  bufferAtStart: number
  reachedFill: boolean
  warmupSeconds: number
  complete?: boolean
  frameCount: number
  frameP50: number | null
  frameP95: number | null
  frameMax: number | null
  longTasks: number
  longTaskMs: number
  writtenPerSecond: number | null
  heapMb: number | null
  heapAfterGc?: boolean
  domNodes: number
  guardLimitSeconds?: number | null
}

export interface RawEntry {
  rate: number
  results: Partial<RawRun>[]
  config: { query?: Record<string, string> }
  /** 執行當時實際生效的策略（新的結果檔才有）。 */
  strategies?: Strategies
}

export interface ResultFile {
  /** 執行當時的程式版本（新的結果檔才有）。 */
  version?: string
  args: {
    fill?: string
    'warmup-max'?: string
    duration?: string
    'cpu-throttle'?: string
    'search-every'?: string
    params?: string
  }
  raw: RawEntry[]
}

/** 每一組都要算範圍的數值欄位。 */
export const METRICS = [
  'bufferAtStart',
  'warmupSeconds',
  'frameCount',
  'frameP50',
  'frameP95',
  'frameMax',
  'longTasks',
  'longTaskMs',
  'writtenPerSecond',
  'heapMb',
  'domNodes',
  'guardLimitSeconds',
] as const satisfies readonly (keyof RawRun)[]

export type Metric = (typeof METRICS)[number]

export interface Range {
  min: number
  max: number
}

/** 同一組條件的所有執行。條件是：程式版本、量測方式、CPU 降速、行/秒、實際生效的策略、其他參數。 */
export interface Group {
  /** 程式版本（git commit 短雜湊）；舊結果檔是「未記錄」。 */
  version: string
  /** 量測方式：填到幾行、預熱上限（秒）、量測秒數、每幾秒換搜尋字（0 表示不換）。舊結果缺少時是 null。 */
  fill: number | null
  warmupMax: number | null
  duration: number | null
  searchEvery: number
  /** CPU 降速，字串："1"、"4"；舊結果沒有記錄時是 "?"。 */
  throttle: string
  rate: number
  /** 實際生效的策略。 */
  strategies: Strategies
  /** 其他參數：`--params` 與設定本身合併後，不屬於策略的部分。 */
  extras: Record<string, string>
  /** 顯示用的名稱。 */
  label: string
  /** 量測次數：一次 `npm run bench` 對同一個條件是一次量測。 */
  measurements: number
  /** 執行次數，不含因為疑似睡眠而排除的執行。 */
  runs: number
  /** 因為疑似睡眠整筆排除的執行次數。 */
  excludedSleep: number
  /** 量到 `--fill` 的執行次數。 */
  reached: number
  /** 量測段結束後沒有收到足夠推送的執行次數。 */
  incompleteRuns: number
  /** 頁面太忙、沒有做強制 GC 的執行次數。 */
  heapNotCollected: number
  /** 沒有到達 5 萬行的執行次數。 */
  guardNotReached: number
  ranges: Record<Metric, Range | null>
}

export interface Snapshot {
  format: 1
  sleepSlackSeconds: number
  /** 讀進來的結果檔數量（不論行/秒過濾）。 */
  resultFiles: number
  versions: string[]
  excluded: { sleep: number; oldFormat: number }
  groups: Group[]
}

export interface NamedResult {
  name: string
  file: ResultFile
}

export interface BuildOptions {
  /** 只保留這個行/秒的執行。 */
  rate?: number
  /** 發佈用：版本不是乾淨的 commit 就列為問題。 */
  strict?: boolean
}

export interface BuildResult {
  snapshot: Snapshot
  /** 只有 strict 時才會有：不能發佈的結果檔與原因。 */
  problems: string[]
}

/** 分組時的暫存資料。 */
interface Accumulator {
  version: string
  fill: number | null
  warmupMax: number | null
  duration: number | null
  searchEvery: number
  throttle: string
  rate: number
  strategies: Strategies
  extras: Record<string, string>
  label: string
  measurements: number
  excludedSleep: number
  runs: RawRun[]
}

const optionalNumber = (text: string | undefined): number | null =>
  text === undefined ? null : Number(text)

const isStrategyKey = (key: string): key is StrategyName =>
  (STRATEGY_NAMES as readonly string[]).includes(key)

export function buildSnapshot(results: NamedResult[], options: BuildOptions = {}): BuildResult {
  const problems: string[] = []
  const excluded = { sleep: 0, oldFormat: 0 }
  const groups = new Map<string, Accumulator>()

  for (const { name, file } of results) {
    const version = file.version ?? '未記錄'
    if (options.strict && !CLEAN_VERSION.test(version)) {
      problems.push(
        `${name}：版本「${version}」不是乾淨的 commit（沒有記錄版本、有未提交的改動，或不在 git 倉庫內）`,
      )
    }
    const fill = optionalNumber(file.args.fill)
    const warmupMax = optionalNumber(file.args['warmup-max'])
    const duration = optionalNumber(file.args.duration)
    const searchEvery = Number(file.args['search-every'] ?? '0')
    const throttle = file.args['cpu-throttle'] ?? '?'
    const params = file.args.params ?? ''

    for (const entry of file.raw) {
      if (options.rate !== undefined && entry.rate !== options.rate) continue
      // 與 run.ts 的 paramsOf 相同：--params 先套用，設定本身的值覆蓋它。
      const merged: Record<string, string> = {
        ...Object.fromEntries(new URLSearchParams(params)),
        ...entry.config.query,
      }
      // 新的結果檔記錄了執行當時的策略；舊的只能依目前程式的預設值推算。
      const strategies = entry.strategies ?? readStrategies(new URLSearchParams(merged))
      const extras = Object.fromEntries(
        Object.entries(merged)
          .filter(([key]) => !isStrategyKey(key))
          .sort(([a], [b]) => a.localeCompare(b)),
      )
      const extraText = Object.entries(extras)
        .map(([key, value]) => `${key}=${value}`)
        .join('&')
      const naive = naiveStrategies(strategies)
      const base = naive.length === 0 ? '全部優化' : `直覺寫法：${naive.join(', ')}`
      const effective = STRATEGY_NAMES.map((name) => `${name}=${strategies[name]}`).join('&')
      const key = [
        version,
        fill,
        warmupMax,
        duration,
        searchEvery,
        throttle,
        entry.rate,
        effective,
        extraText,
      ].join('|')
      const group: Accumulator = groups.get(key) ?? {
        version,
        fill,
        warmupMax,
        duration,
        searchEvery,
        throttle,
        rate: entry.rate,
        strategies,
        extras,
        label: extraText ? `${base}＋${extraText}` : base,
        measurements: 0,
        excludedSleep: 0,
        runs: [],
      }
      groups.set(key, group)

      const kept: RawRun[] = []
      for (const run of entry.results ?? []) {
        // 舊格式的執行缺少量測欄位，無法使用。
        if (run.frameCount === undefined) {
          excluded.oldFormat += 1
          continue
        }
        // 預熱超過上限很多，是量測前電腦睡眠造成的：預熱提早結束，buffer 與 ‡ 都不可靠，整筆排除。
        if (warmupMax !== null && (run.warmupSeconds ?? 0) > warmupMax + SLEEP_SLACK_SECONDS) {
          excluded.sleep += 1
          group.excludedSleep += 1
          continue
        }
        kept.push(run as RawRun)
      }
      if (kept.length > 0) {
        group.measurements += 1
        group.runs.push(...kept)
      }
    }
  }

  const built = [...groups.values()]
    .filter((group) => group.runs.length > 0)
    .map(finish)
    .sort(compareGroups)
  return {
    snapshot: {
      format: 1,
      sleepSlackSeconds: SLEEP_SLACK_SECONDS,
      resultFiles: results.length,
      versions: [...new Set(built.map((group) => group.version))].sort(),
      excluded,
      groups: built,
    },
    problems,
  }
}

function finish(group: Accumulator): Group {
  const runs = group.runs
  const ranges = Object.fromEntries(
    METRICS.map((metric) => [metric, rangeOf(runs.map((run) => run[metric]))]),
  ) as Record<Metric, Range | null>
  return {
    version: group.version,
    fill: group.fill,
    warmupMax: group.warmupMax,
    duration: group.duration,
    searchEvery: group.searchEvery,
    throttle: group.throttle,
    rate: group.rate,
    strategies: group.strategies,
    extras: group.extras,
    label: group.label,
    measurements: group.measurements,
    runs: runs.length,
    excludedSleep: group.excludedSleep,
    reached: runs.filter((run) => run.reachedFill).length,
    incompleteRuns: runs.filter((run) => run.complete === false).length,
    heapNotCollected: runs.filter((run) => run.heapAfterGc === false).length,
    guardNotReached: runs.filter((run) => typeof run.guardLimitSeconds !== 'number').length,
    ranges,
  }
}

/**
 * 最小值到最大值；沒有任何數字時是 null。不在這裡四捨五入：顯示時才決定位數，
 * 先取整再取位會在 .x5 附近多進位一次（例如 72.8496 顯示成 72.9）。
 */
function rangeOf(values: unknown[]): Range | null {
  const numbers = values.filter(
    (value): value is number => typeof value === 'number' && Number.isFinite(value),
  )
  if (numbers.length === 0) return null
  return { min: Math.min(...numbers), max: Math.max(...numbers) }
}

const compareNullable = (a: number | null, b: number | null): number => (a ?? -1) - (b ?? -1)

function compareGroups(a: Group, b: Group): number {
  return (
    compareNullable(a.fill, b.fill) ||
    compareNullable(a.warmupMax, b.warmupMax) ||
    compareNullable(a.duration, b.duration) ||
    a.searchEvery - b.searchEvery ||
    a.throttle.localeCompare(b.throttle) ||
    a.rate - b.rate ||
    a.label.localeCompare(b.label) ||
    a.version.localeCompare(b.version)
  )
}

/** 讀取 bench/results/ 底下所有 .json 結果檔。 */
export async function readResultFiles(dir: URL): Promise<NamedResult[]> {
  const names = (await readdir(dir)).filter((name) => name.endsWith('.json')).sort()
  return Promise.all(
    names.map(async (name) => ({
      name,
      file: JSON.parse(await readFile(new URL(name, dir), 'utf8')) as ResultFile,
    })),
  )
}

/** 讀取 snapshot；檔案不存在時回傳 null。 */
export async function readSnapshot(file: URL): Promise<Snapshot | null> {
  let text: string
  try {
    text = await readFile(file, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
  const snapshot = JSON.parse(text) as Snapshot
  if (snapshot.format !== 1) throw new Error(`snapshot 的格式不認識：${String(snapshot.format)}`)
  return snapshot
}
