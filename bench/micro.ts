/**
 * Node 微量測：只量 JavaScript 本身的成本，不含繪製與瀏覽器。
 *
 *   npm run bench:micro
 *   npm run bench:micro -- --only filter,errors
 *
 *   buffer       每批 500 行寫入上限 LogBuffer 的耗時。截掉行的那幾批另外列。
 *                寫到 600 萬行，每 60 萬行量一次 GC 後的 heap（需要 --expose-gc，npm script 已加上）。
 *   virtualizer  行數改變後取得可視列的耗時。選項與 LogView 相同。
 *   filter       30 萬行時：整份過濾（computed）、新進 500 行並截掉 500 行的增量同步、換條件後的重掃。
 *   errors       30 萬行時新進 500 行的錯誤導覽同步成本；整份過濾錯誤當作對照。
 *   ansi         解析與去除色碼的耗時、列快取的命中與未命中，以及快取的 heap（需要 --expose-gc）。
 *   sections     區段追蹤每批 500 行的耗時、可見列索引的重建（不篩選與篩選）、讀取一列的耗時。
 *
 * buffer 與 virtualizer 的設計見 docs/adr/0001、0002，filter 見 docs/adr/0003，列高與列快取見 docs/adr/0006，
 * 區段與可見列索引見 docs/adr/0009。
 *
 * 資料由 LogGenerator 以 DEFAULT_PARAMS 的 seed 產生，每次執行的內容相同。耗時會隨機器與負載變動，
 * 所以數字取中位數，最大值是最慢的一次。輸出是 Markdown 表格。
 */
import { cpus, platform } from 'node:os'
import { parseArgs } from 'node:util'
import { Virtualizer } from '@tanstack/vue-virtual'
import type { LogStore } from '../src/composables/logStore.ts'
import { useLogBuffer } from '../src/composables/useLogBuffer.ts'
import { createFilteredView, type VisibleLines } from '../src/composables/useVisibleLines.ts'
import { parseLine, stripAnsi } from '../src/core/ansi.ts'
import { DEFAULT_PARAMS } from '../src/core/generatorParams.ts'
import { DEFAULT_CAP, LogBuffer } from '../src/core/logBuffer.ts'
import { LogGenerator } from '../src/core/logGenerator.ts'
import {
  DEFAULT_CRITERIA,
  createMatcher,
  errorsOnly,
  type FilterCriteria,
  type LineMatcher,
} from '../src/core/logFilter.ts'
import { LOG_LEVELS, type LogLine } from '../src/core/logLine.ts'
import { ParsedLineCache } from '../src/core/parseCache.ts'
import { createExpansionState, SectionRows } from '../src/core/sectionRows.ts'
import { SectionTracker } from '../src/core/sections.ts'

const BATCH = 500
/** 增量量測的批數。每批都新進 500 行。 */
const BATCHES = 40
/** 整份掃描與重掃的次數。 */
const FULL_RUNS = 15
const VIRTUAL_RUNS = 40
const ROW_HEIGHT = 20
/** filter 與 errors 的緩衝：正好 30 萬行，之後每批新進 500 行就截掉 500 行。 */
const STEADY_CAP = { keep: 300_000, slack: 0 }
const STEADY_LINES = 300_000
const BUFFER_TOTAL = 6_000_000
const HEAP_EVERY = 600_000

interface Source {
  next(): LogLine[]
}

/** 固定 seed 的產生器，時間戳每批往後推一秒。 */
function createSource(): Source {
  const generator = new LogGenerator({ ...DEFAULT_PARAMS })
  let clock = 1_700_000_000_000
  return {
    next() {
      const lines = generator.next(BATCH, clock, clock + 1_000)
      clock += 1_000
      return lines
    },
  }
}

function fill(store: LogStore, source: Source, target: number): void {
  while (store.length < target) store.append(source.next())
}

function timed(run: () => unknown): number {
  const start = performance.now()
  run()
  return performance.now() - start
}

function repeat(times: number, run: () => number): number[] {
  return Array.from({ length: times }, () => run())
}

interface Summary {
  median: number
  max: number
}

function summarize(samples: readonly number[]): Summary {
  const sorted = [...samples].sort((a, b) => a - b)
  const at = (index: number) => sorted[index] ?? 0
  const middle = Math.floor(sorted.length / 2)
  const median = sorted.length % 2 === 1 ? at(middle) : (at(middle - 1) + at(middle)) / 2
  return { median, max: at(sorted.length - 1) }
}

function ms(value: number): string {
  return `${value.toFixed(value < 1 ? 3 : 2)} ms`
}

function grouped(value: number): string {
  return value.toLocaleString('en-US')
}

function megabytes(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(0)} MB`
}

function row(cells: readonly string[]): string {
  return `| ${cells.join(' | ')} |`
}

/** 需要 `node --expose-gc`。沒有的話回傳 false，heap 就不量。 */
function forceGc(): boolean {
  const gc = (globalThis as { gc?: () => void }).gc
  if (gc === undefined) return false
  gc()
  return true
}

/** 索引的結果必須和整份過濾相同；不同代表量到的是錯的東西，直接中止。 */
function expectSame(actual: number, expected: number, label: string): void {
  if (actual !== expected) {
    throw new Error(`${label}：索引得到 ${actual} 行，整份過濾得到 ${expected} 行`)
  }
}

function benchBuffer(): string {
  const source = createSource()
  const buffer = new LogBuffer(DEFAULT_CAP)
  const plain: number[] = []
  const trimming: number[] = []
  const drops = new Set<number>()
  const heap: string[] = []
  let written = 0
  while (written < BUFFER_TOTAL) {
    const batch = source.next()
    const before = buffer.dropped
    const elapsed = timed(() => buffer.append(batch))
    written += BATCH
    const trimmed = buffer.dropped - before
    if (trimmed > 0) {
      trimming.push(elapsed)
      drops.add(trimmed)
    } else {
      plain.push(elapsed)
    }
    if (written % HEAP_EVERY === 0 && forceGc()) {
      heap.push(
        row([grouped(written), grouped(buffer.length), megabytes(process.memoryUsage().heapUsed)]),
      )
    }
  }

  const dropText = [...drops]
    .sort((a, b) => a - b)
    .map(grouped)
    .join('、')
  const plainSummary = summarize(plain)
  const trimSummary = summarize(trimming)
  const table = [
    row(['批次', '次數', '中位數', '最大']),
    row(['---', '---:', '---:', '---:']),
    row(['沒有截斷', grouped(plain.length), ms(plainSummary.median), ms(plainSummary.max)]),
    row([
      `截斷，每次丟掉 ${dropText} 行`,
      grouped(trimming.length),
      ms(trimSummary.median),
      ms(trimSummary.max),
    ]),
  ]
  if (heap.length > 0) {
    table.push(
      '',
      row(['已寫入（行）', 'buffer 長度', 'heap（GC 後）']),
      row(['---:', '---:', '---:']),
      ...heap,
    )
  } else {
    table.push('', '沒有 heap 數字：執行時要加 --expose-gc。')
  }
  return table.join('\n')
}

/**
 * Node 裡沒有 DOM。`getScrollElement` 回傳 null 時，視窗大小改由 `initialRect` 提供，
 * 所以 Virtualizer 不需要任何元素就能算出可視列。
 */
interface VirtualizerLike {
  setOptions(options: object): void
  getVirtualItems(): unknown[]
}
const HeadlessVirtualizer = Virtualizer as unknown as new (options: object) => VirtualizerLike

function benchVirtualizer(): string {
  const source = createSource()
  // 同一個 store 只往後加行，三個尺寸共用，不必每次重新產生。
  const store = useLogBuffer(null)
  const lines = store.lines
  const table = [row(['行數', '中位數', '最大']), row(['---:', '---:', '---:'])]
  for (const total of [10_000, 100_000, 300_000]) {
    fill(store, source, total)
    // 和 LogView 相同：列高固定、overscan 20，getItemKey 讀出該行的 seq。
    const options = {
      getScrollElement: () => null,
      estimateSize: () => ROW_HEIGHT,
      getItemKey: (index: number) => lines.at(index)?.seq ?? index,
      overscan: 20,
      initialRect: { width: 800, height: 600 },
    }
    const virtualizer = new HeadlessVirtualizer({ ...options, count: total })
    virtualizer.getVirtualItems()

    // 行數在 total 與 total + 1 之間交替，每次都要重算各列的位置。
    let count = total
    const samples = repeat(VIRTUAL_RUNS, () => {
      count = count === total ? total + 1 : total
      return timed(() => {
        virtualizer.setOptions({ ...options, count })
        virtualizer.getVirtualItems()
      })
    })
    const summary = summarize(samples)
    table.push(row([grouped(total), ms(summary.median), ms(summary.max)]))
  }
  return table.join('\n')
}

interface Condition {
  label: string
  criteria: FilterCriteria
}

const CONDITIONS: readonly Condition[] = [
  { label: '無篩選', criteria: DEFAULT_CRITERIA },
  { label: '只顯示 ERROR、WARN', criteria: { levels: ['ERROR', 'WARN'], query: '' } },
  { label: '關鍵字 `timeout`', criteria: { levels: LOG_LEVELS, query: 'timeout' } },
]

function benchFilter(): string {
  const source = createSource()
  const store = useLogBuffer(STEADY_CAP)
  fill(store, source, STEADY_LINES)

  const table = [
    row(['條件', '整份過濾（computed）', '新進 500 行的索引同步', '換條件後的重掃（索引）']),
    row(['---', '---:', '---:', '---:']),
  ]
  for (const { label, criteria } of CONDITIONS) {
    const matcher = createMatcher(criteria)
    const full = summarize(repeat(FULL_RUNS, () => timed(() => store.lines.filter(matcher))))

    // 每次讀取 `length` 都會呼叫 `current` 並比對，換成新的 matcher 物件就會整份重掃。
    let current: LineMatcher = matcher
    const view: VisibleLines = createFilteredView(store, () => current)
    timed(() => view.length) // 第一次讀取會建立索引，這次的耗時不記錄。
    const incremental = repeat(BATCHES, () => {
      store.append(source.next())
      return timed(() => view.length)
    })
    expectSame(view.length, store.lines.filter(matcher).length, `${label}（增量）`)

    const rescan = summarize(
      repeat(FULL_RUNS, () => {
        current = createMatcher(criteria)
        return timed(() => view.length)
      }),
    )
    expectSame(view.length, store.lines.filter(current).length, `${label}（重掃）`)
    table.push(row([label, ms(full.median), ms(summarize(incremental).median), ms(rescan.median)]))
  }
  return table.join('\n')
}

function benchErrors(): string {
  const source = createSource()
  const store = useLogBuffer(STEADY_CAP)
  fill(store, source, STEADY_LINES)
  const matcher = errorsOnly(createMatcher(DEFAULT_CRITERIA))
  const errors = createFilteredView(store, () => matcher)
  timed(() => errors.length) // 第一次讀取會建立索引，這次的耗時不記錄。

  let errorLines = 0
  const incremental = repeat(BATCHES, () => {
    const batch = source.next()
    errorLines += batch.filter((line) => line.level === 'ERROR').length
    store.append(batch)
    return timed(() => errors.length)
  })
  expectSame(errors.length, store.lines.filter(matcher).length, '錯誤導覽')

  const sync = summarize(incremental)
  const full = summarize(repeat(FULL_RUNS, () => timed(() => store.lines.filter(matcher))))
  return [
    row(['做法', '中位數', '最大']),
    row(['---', '---:', '---:']),
    row(['錯誤索引：新進 500 行後同步', ms(sync.median), ms(sync.max)]),
    row(['對照：整份過濾錯誤', ms(full.median), ms(full.max)]),
    '',
    `每批 500 行平均有 ${(errorLines / BATCHES).toFixed(1)} 行 ERROR。`,
  ].join('\n')
}

const ANSI_LINES = 20_000
const PARSE_CACHE_SIZE = 2_000

/** 同一批行的兩個版本：原文，以及每行兩組色碼（和有顏色的 log 一樣，每行都要解析）。 */
function ansiLines(): { plain: LogLine[]; coloured: LogLine[] } {
  const generator = new LogGenerator({ ...DEFAULT_PARAMS })
  const plain = generator.next(ANSI_LINES, 1_700_000_000_000, 1_700_000_020_000)
  const coloured = plain.map((line) => ({
    ...line,
    text: `\u001b[1;33m${line.text.slice(0, 24)}\u001b[0m${line.text.slice(24)}\u001b[31m!\u001b[0m`,
  }))
  return { plain, coloured }
}

/** 每行的耗時（微秒）：整批跑 FULL_RUNS 次，每次平均到每一行，再取中位數與最大。 */
function perLine(lines: readonly LogLine[], work: (line: LogLine) => unknown): Summary {
  return summarize(
    repeat(FULL_RUNS, () => {
      const elapsed = timed(() => {
        for (const line of lines) work(line)
      })
      return (elapsed * 1_000) / lines.length
    }),
  )
}

function us(value: number): string {
  return `${value.toFixed(2)} µs`
}

/** 快取 2,000 行的 heap 增加量。要在建立其他快取之前量，基準線才乾淨。 */
function cacheHeap(lines: readonly LogLine[]): string {
  if (!forceGc()) return '沒有 heap 數字：執行時要加 --expose-gc。'
  const before = process.memoryUsage().heapUsed
  const cache = new ParsedLineCache(PARSE_CACHE_SIZE)
  for (const line of lines.slice(0, PARSE_CACHE_SIZE)) cache.get(line.seq, line.text)
  forceGc()
  const bytes = process.memoryUsage().heapUsed - before
  const perLineKb = bytes / cache.size / 1024
  return `快取 ${grouped(cache.size)} 行的 heap 增加量（GC 後）：${(bytes / 1024).toFixed(0)} KB，約 ${perLineKb.toFixed(1)} KB／行。`
}

function benchAnsi(): string {
  const { plain, coloured } = ansiLines()
  const heap = cacheHeap(coloured)

  const hot = coloured.slice(0, PARSE_CACHE_SIZE)
  const cache = new ParsedLineCache(PARSE_CACHE_SIZE)
  for (const line of hot) cache.get(line.seq, line.text) // 先放進快取，之後量的是命中。

  const table = [row(['項目', '中位數', '最大']), row(['---', '---:', '---:'])]
  const add = (label: string, summary: Summary) =>
    table.push(row([label, us(summary.median), us(summary.max)]))
  add(
    '解析：純文字（沒有色碼，只產生一個片段）',
    perLine(plain, (line) => parseLine(line.text)),
  )
  add(
    '解析：每行兩組色碼',
    perLine(coloured, (line) => parseLine(line.text)),
  )
  add(
    '去除色碼（篩選比對用）',
    perLine(coloured, (line) => stripAnsi(line.text)),
  )
  add(
    '快取命中（2,000 行都在快取內）',
    perLine(hot, (line) => cache.get(line.seq, line.text)),
  )
  add(
    '快取未命中（循序捲過 2 萬行，幾乎全部未命中）',
    perLine(coloured, (line) => cache.get(line.seq, line.text)),
  )
  return [...table, '', heap].join('\n')
}

const ROW_READS = 10_000

interface SectionConfig {
  label: string
  sectionLines: number
}

/** 0 是沒有區段標記的對照。300 個區段對應 ticket 14 的「數百個區段」，5,800 個是更密的情境。 */
const SECTION_CONFIGS: readonly SectionConfig[] = [
  { label: '沒有區段標記（對照）', sectionLines: 0 },
  { label: '每區段 1,000 行（約 300 個區段）', sectionLines: 1_000 },
  { label: '每區段 50 行（約 5,800 個區段）', sectionLines: 50 },
]

/** 和 `createSource` 相同，只是每區段 `sectionLines` 行會有起始與結束標記。 */
function sectionSource(sectionLines: number): Source {
  const generator = new LogGenerator({ ...DEFAULT_PARAMS, sectionLines })
  let clock = 1_700_000_000_000
  return {
    next() {
      const lines = generator.next(BATCH, clock, clock + 1_000)
      clock += 1_000
      return lines
    },
  }
}

/** 區段追蹤每批 500 行的耗時（push 加上截斷），buffer 維持在 30 萬行。 */
function trackingCost(source: Source): Summary {
  const tracker = new SectionTracker()
  let appended = 0
  let dropped = 0
  const step = (batch: LogLine[]) => {
    tracker.push(batch)
    appended += batch.length
    if (appended - dropped > STEADY_CAP.keep) {
      dropped = appended - STEADY_CAP.keep
      tracker.prune(dropped)
    }
  }
  while (appended < STEADY_LINES) step(source.next())
  return summarize(
    repeat(BATCHES, () => {
      const batch = source.next()
      return timed(() => step(batch))
    }),
  )
}

/** 重建可見列索引的耗時，以及重建後的索引（給讀取量測用）。`filtered` 為 true 時只留 ERROR、WARN。 */
function rebuilt(store: LogStore, filtered: boolean): { time: Summary; rows: SectionRows } {
  const criteria: FilterCriteria = filtered
    ? { levels: ['ERROR', 'WARN'], query: '' }
    : DEFAULT_CRITERIA
  const matcher = createMatcher(criteria)
  const visible = createFilteredView(store, () => matcher)
  timed(() => visible.length) // 第一次讀取會建立索引，這次的耗時不記錄。
  const rows = new SectionRows()
  const state = createExpansionState()
  const time = summarize(
    repeat(FULL_RUNS, () =>
      timed(() => rows.rebuild(visible, store.sections.records, state, filtered)),
    ),
  )
  return { time, rows }
}

function benchSections(): string {
  const table = [row(['項目', '設定', '中位數', '最大']), row(['---', '---', '---:', '---:'])]
  const add = (item: string, label: string, summary: Summary, unit: (value: number) => string) =>
    table.push(row([item, label, unit(summary.median), unit(summary.max)]))

  for (const { label, sectionLines } of SECTION_CONFIGS) {
    add(
      '區段追蹤：每批 500 行（push 加截斷）',
      label,
      trackingCost(sectionSource(sectionLines)),
      ms,
    )
  }
  for (const { label, sectionLines } of SECTION_CONFIGS) {
    if (sectionLines === 0) continue
    const store = useLogBuffer(STEADY_CAP)
    fill(store, sectionSource(sectionLines), STEADY_LINES)
    const plain = rebuilt(store, false)
    add('重建可見列索引（不篩選）', label, plain.time, ms)
    add('重建可見列索引（篩選 ERROR、WARN）', label, rebuilt(store, true).time, ms)
    const count = plain.rows.length
    const reads = summarize(
      repeat(FULL_RUNS, () => {
        const elapsed = timed(() => {
          for (let k = 0; k < ROW_READS; k++) plain.rows.rowAt((k * 2_654_435_761) % count)
        })
        return (elapsed * 1_000) / ROW_READS
      }),
    )
    add('讀取一列（二分搜尋 block，不篩選）', label, reads, us)
  }
  return table.join('\n')
}

const SECTIONS = [
  { name: 'buffer', title: 'buffer（ADR 0001）', run: benchBuffer },
  { name: 'virtualizer', title: 'virtualizer（ADR 0002）', run: benchVirtualizer },
  { name: 'filter', title: 'filter（ADR 0003）', run: benchFilter },
  { name: 'errors', title: 'errors（錯誤導覽）', run: benchErrors },
  { name: 'ansi', title: 'ANSI 與列快取（ADR 0006）', run: benchAnsi },
  { name: 'sections', title: '區段與可見列索引（ADR 0009）', run: benchSections },
]

const { values } = parseArgs({ options: { only: { type: 'string' } } })
const wanted = values.only?.split(',') ?? SECTIONS.map((section) => section.name)
for (const name of wanted) {
  if (!SECTIONS.some((section) => section.name === name)) throw new Error(`未知的區段：${name}`)
}

console.log(`環境：Node ${process.version}，${platform()}，${cpus()[0]?.model ?? '未知的 CPU'}`)
for (const section of SECTIONS) {
  if (!wanted.includes(section.name)) continue
  console.log(`\n## ${section.title}\n`)
  console.log(section.run())
}
