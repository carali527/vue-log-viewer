/**
 * 把 snapshot 的組轉成文字：文件裡由工具產生的表格，以及 `npm run bench:summary` 的完整彙總。
 * 分組與範圍已經在 snapshot.ts 算好，這裡只做格式化與條件對應。
 */
import { STRATEGY_NAMES, type StrategyName } from '../src/strategies.ts'
import { SLEEP_SLACK_SECONDS, type Group, type Range, type Snapshot } from './snapshot.ts'

/** 符號說明。只有表格用到該符號、而且真的有執行帶著它時，才會輸出。 */
export const FOOTNOTES = {
  notFull:
    '‡ 有執行沒有達到 `--fill`（預熱到上限時 buffer 還沒到目標），量測是在較小的 buffer 上進行的。',
  incomplete: '§ 有執行在量測段結束後沒有收到足夠的推送，幀數可能不完整。',
  heap: '† 有執行的頁面太忙沒有回應，heap 是在沒有強制 GC 的情況下讀到的，含尚未回收的垃圾。',
} as const

const show = (value: number, digits = 0): string =>
  value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })

/** 範圍：最小到最大；兩端格式化後相同就只寫一個值。沒有值時是「–」。 */
export function formatRange(range: Range | null, digits = 0): string {
  if (range === null) return '–'
  const lo = show(range.min, digits)
  const hi = show(range.max, digits)
  return lo === hi ? lo : `${lo}–${hi}`
}

function throttleText(group: Group): string {
  if (group.throttle === '?') return '?'
  return group.throttle === '1' ? '無' : `${group.throttle}×`
}

function protocolText(group: Group): string {
  if (group.fill === null || group.warmupMax === null || group.duration === null) {
    return '舊格式（缺少量測參數）'
  }
  const search = group.searchEvery > 0 ? ` · 量測中每 ${group.searchEvery} 秒換搜尋字` : ''
  return `填到 ${show(group.fill)} 行 · 預熱上限 ${group.warmupMax} 秒 · 量 ${group.duration} 秒${search}`
}

function runsText(group: Group): string {
  return group.excludedSleep > 0
    ? `${group.runs}（另 ${group.excludedSleep} 次疑似睡眠已排除）`
    : String(group.runs)
}

function guardCell(group: Group): string {
  if (group.ranges.guardLimitSeconds === null) return '未到'
  const text = formatRange(group.ranges.guardLimitSeconds, 1)
  return group.guardNotReached > 0 ? `${text}（另 ${group.guardNotReached} 次未到）` : text
}

interface Column {
  head: string
  align: 'left' | 'right'
  cell: (group: Group) => string
}

/** 可以放進表格的所有欄位。文件裡的表格用 `cols` 挑選需要的。 */
export const COLUMNS = {
  rate: { head: '行/秒', align: 'right', cell: (g) => show(g.rate) },
  throttle: { head: 'CPU 降速', align: 'left', cell: throttleText },
  version: { head: '程式版本', align: 'left', cell: (g) => g.version },
  protocol: { head: '量測方式', align: 'left', cell: protocolText },
  measurements: { head: '量測次數', align: 'right', cell: (g) => String(g.measurements) },
  runs: { head: '執行次數', align: 'right', cell: runsText },
  reached: { head: '達到目標', align: 'right', cell: (g) => `${g.reached}/${g.runs}` },
  buffer: {
    head: '量測開始時緩衝',
    align: 'right',
    cell: (g) => formatRange(g.ranges.bufferAtStart) + (g.reached < g.runs ? ' ‡' : ''),
  },
  warmup: { head: '預熱（秒）', align: 'right', cell: (g) => formatRange(g.ranges.warmupSeconds) },
  frames: {
    head: '幀數',
    align: 'right',
    cell: (g) => formatRange(g.ranges.frameCount) + (g.incompleteRuns > 0 ? ' §' : ''),
  },
  p50: { head: '幀 p50（ms）', align: 'right', cell: (g) => formatRange(g.ranges.frameP50, 1) },
  p95: { head: '幀 p95（ms）', align: 'right', cell: (g) => formatRange(g.ranges.frameP95, 1) },
  max: { head: '最長幀（ms）', align: 'right', cell: (g) => formatRange(g.ranges.frameMax) },
  longTasks: {
    head: 'Long task（次數 / ms）',
    align: 'right',
    cell: (g) => `${formatRange(g.ranges.longTasks)} / ${formatRange(g.ranges.longTaskMs)}`,
  },
  write: {
    head: '實際寫入（行/秒）',
    align: 'right',
    cell: (g) => formatRange(g.ranges.writtenPerSecond),
  },
  heap: {
    head: 'JS heap（MB）',
    align: 'right',
    cell: (g) => formatRange(g.ranges.heapMb) + (g.heapNotCollected > 0 ? ' †' : ''),
  },
  dom: { head: 'DOM 節點', align: 'right', cell: (g) => formatRange(g.ranges.domNodes) },
  guard: { head: '到 5 萬行（秒）', align: 'right', cell: guardCell },
} satisfies Record<string, Column>

export type ColumnId = keyof typeof COLUMNS
export const COLUMN_IDS = Object.keys(COLUMNS) as ColumnId[]

/** 比對條件的欄位：組的基本欄位、策略名稱，或 `extras`（其他參數，必須完全相同）。 */
export type MatchValue = string | number
export type Match = Partial<
  Record<
    StrategyName | 'version' | 'fill' | 'warmupMax' | 'duration' | 'searchEvery' | 'throttle' | 'rate',
    MatchValue
  >
> & { extras?: Record<string, string> }

export interface TableRow {
  /** 列的名稱；沒有就用該組的名稱。 */
  label?: string
  /** 條件：必須剛好對到 snapshot 裡的一組。 */
  match: Match
}

export interface TableSpec {
  /** 第一欄的標題。 */
  first?: string
  /** 名稱後面是否附上執行次數，預設是。 */
  count?: boolean
  /** 要顯示的欄位，依序排列。 */
  cols: ColumnId[]
  rows: TableRow[]
}

const MATCH_KEYS: readonly string[] = [
  'version',
  'fill',
  'warmupMax',
  'duration',
  'searchEvery',
  'throttle',
  'rate',
  'extras',
  ...STRATEGY_NAMES,
]

const isStrategyName = (key: string): key is StrategyName =>
  (STRATEGY_NAMES as readonly string[]).includes(key)

function sameRecord(a: Record<string, string>, b: Record<string, string>): boolean {
  const keysA = Object.keys(a).sort()
  const keysB = Object.keys(b).sort()
  return (
    keysA.length === keysB.length &&
    keysA.every((key, index) => key === keysB[index] && a[key] === b[key])
  )
}

function matches(group: Group, match: Match): boolean {
  return Object.entries(match).every(([key, value]) => {
    if (key === 'extras') return sameRecord(group.extras, value as Record<string, string>)
    const actual = isStrategyName(key)
      ? group.strategies[key]
      : (group as unknown as Record<string, unknown>)[key]
    return String(actual) === String(value)
  })
}

function describe(group: Group): string {
  return `${group.label}｜${group.version}｜${protocolText(group)}｜${show(group.rate)} 行/秒`
}

/** 找出條件對到的組。必須剛好一組：0 組或多組都是錯誤，這樣不同條件的數字不會被混在一起。 */
export function findGroup(snapshot: Snapshot, match: Match): Group {
  for (const key of Object.keys(match)) {
    if (!MATCH_KEYS.includes(key)) throw new Error(`條件裡有不認識的欄位「${key}」`)
  }
  const hits = snapshot.groups.filter((group) => matches(group, match))
  const [only] = hits
  if (hits.length === 1 && only !== undefined) return only
  const detail =
    hits.length === 0
      ? '沒有任何一組符合'
      : `符合的有 ${hits.length} 組：${hits.map(describe).join('；')}`
  throw new Error(`條件 ${JSON.stringify(match)} ${detail}，必須剛好對到一組`)
}

interface Entry {
  name: string
  group: Group
}

/** 把一組一列的資料排成 Markdown 表格；需要的符號說明會附在表格後面。 */
function renderEntries(entries: Entry[], cols: ColumnId[], first: string, count: boolean): string[] {
  const columns = cols.map((id) => COLUMNS[id])
  const lines = [
    `| ${[first, ...columns.map((column) => column.head)].join(' | ')} |`,
    `| ${['---', ...columns.map((column) => (column.align === 'right' ? '---:' : '---'))].join(' | ')} |`,
    ...entries.map(({ name, group }) => {
      const label = count
        ? `${name}（${group.runs} 次${group.excludedSleep > 0 ? `，另 ${group.excludedSleep} 次疑似睡眠已排除` : ''}）`
        : name
      return `| ${[label, ...columns.map((column) => column.cell(group))].join(' | ')} |`
    }),
  ]
  const used = new Set<string>(cols)
  const groups = entries.map((entry) => entry.group)
  const notes = [
    used.has('buffer') && groups.some((group) => group.reached < group.runs)
      ? FOOTNOTES.notFull
      : '',
    used.has('frames') && groups.some((group) => group.incompleteRuns > 0)
      ? FOOTNOTES.incomplete
      : '',
    used.has('heap') && groups.some((group) => group.heapNotCollected > 0) ? FOOTNOTES.heap : '',
  ].filter((note) => note !== '')
  return notes.length > 0 ? [...lines, '', ...notes] : lines
}

/** 文件裡的一個表格：每一列都對到 snapshot 裡剛好一組。回傳要放進區塊的行。 */
export function renderTable(spec: TableSpec, snapshot: Snapshot): string[] {
  for (const id of spec.cols) {
    if (!Object.hasOwn(COLUMNS, id)) throw new Error(`沒有這個欄位：${String(id)}`)
  }
  const count = spec.count !== false
  const entries = spec.rows.map((row) => {
    const group = findGroup(snapshot, row.match)
    return { name: row.label ?? group.label, group }
  })
  return renderEntries(entries, spec.cols, spec.first ?? (count ? '設定（次數）' : '設定'), count)
}

/** `npm run bench:summary` 的完整彙總：每一組一列，最後是說明與計數。 */
export function formatInspection(snapshot: Snapshot): string {
  const entries = snapshot.groups.map((group) => ({ name: group.label, group }))
  const table = renderEntries(entries, COLUMN_IDS, '條件', false)
  const runs = snapshot.groups.reduce((sum, group) => sum + group.runs, 0)
  const footer = [
    `共 ${snapshot.resultFiles} 個結果檔、${runs} 筆執行。`,
    snapshot.versions.includes('未記錄') &&
      '有結果檔沒有記錄程式版本（版本欄為「未記錄」），其策略依目前程式的預設值推算。',
    snapshot.excluded.sleep > 0 &&
      `排除 ${snapshot.excluded.sleep} 筆疑似睡眠的執行（預熱超過上限 ${SLEEP_SLACK_SECONDS} 秒以上），整筆不計入。`,
    snapshot.excluded.oldFormat > 0 &&
      `略過 ${snapshot.excluded.oldFormat} 筆舊格式的執行（缺少量測欄位）。`,
  ].filter((line): line is string => typeof line === 'string' && line.length > 0)
  return [...table, '', ...footer].join('\n')
}
