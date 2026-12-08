import { stripAnsi } from './ansi'
import { LOG_LEVELS, type LogLevel, type LogLine } from './logLine'
import { parseMarker } from './sections'

export interface FilterCriteria {
  /** 要顯示的等級。 */
  levels: readonly LogLevel[]
  /** 關鍵字，不分大小寫；空字串代表不搜尋。 */
  query: string
}

export const DEFAULT_CRITERIA: Readonly<FilterCriteria> = Object.freeze({
  levels: LOG_LEVELS,
  query: '',
})

export type LineMatcher = (line: LogLine) => boolean

/**
 * 依條件建立判斷函式。關鍵字用 `includes` 比對，不經過正規表示式，
 * 所以 `.*`、`(`、`[` 之類的字元都照字面比對。比對的是去掉色碼之後的文字，
 * 所以搜尋 `31` 不會命中 `\x1b[31m` 這種色碼。
 *
 * 區段標記（`::section`、`::endsection`）不是要顯示的行，任何條件都不會命中。
 */
export function createMatcher(criteria: FilterCriteria): LineMatcher {
  const levels = new Set(criteria.levels)
  const query = criteria.query.toLowerCase()
  const allLevels = levels.size === LOG_LEVELS.length
  if (allLevels && query === '') return (line) => parseMarker(line.text) === null
  if (query === '') return (line) => levels.has(line.level) && parseMarker(line.text) === null
  return (line) =>
    levels.has(line.level) &&
    parseMarker(line.text) === null &&
    stripAnsi(line.text).toLowerCase().includes(query)
}

/** 只留下 ERROR 行，其餘條件照舊。錯誤導覽用它決定哪些行算錯誤。 */
export function errorsOnly(matcher: LineMatcher): LineMatcher {
  return (line) => line.level === 'ERROR' && matcher(line)
}

/**
 * `errorsOnly(createMatcher(c))` 的條件版本，可以送進 worker。
 * 等級只剩 ERROR（條件沒有包含 ERROR 時什麼都不符合），關鍵字不變。
 */
export function errorCriteria(criteria: FilterCriteria): FilterCriteria {
  return {
    levels: criteria.levels.includes('ERROR') ? ['ERROR'] : [],
    query: criteria.query,
  }
}

export interface TextSegment {
  text: string
  match: boolean
}

/** 把文字切成一般片段與符合關鍵字的片段，用來高亮，不需要 v-html。 */
export function splitMatches(text: string, query: string): TextSegment[] {
  if (query === '') return [{ text, match: false }]
  const lower = text.toLowerCase()
  const needle = query.toLowerCase()
  const segments: TextSegment[] = []
  let from = 0
  for (let at = lower.indexOf(needle); at !== -1; at = lower.indexOf(needle, at + needle.length)) {
    if (at > from) segments.push({ text: text.slice(from, at), match: false })
    segments.push({ text: text.slice(at, at + needle.length), match: true })
    from = at + needle.length
  }
  if (from < text.length) segments.push({ text: text.slice(from), match: false })
  return segments
}

// 網址參數：`show` 是要顯示的等級，`q` 是關鍵字。和預設相同就不寫。
const LEVELS_KEY = 'show'
const QUERY_KEY = 'q'

export function readCriteria(search: URLSearchParams): FilterCriteria {
  const shown = search.get(LEVELS_KEY)
  const levels =
    shown === null
      ? LOG_LEVELS
      : LOG_LEVELS.filter((level) => shown.split(',').includes(level.toLowerCase()))
  return { levels, query: search.get(QUERY_KEY) ?? '' }
}

export function writeCriteria(search: URLSearchParams, criteria: FilterCriteria): void {
  if (criteria.levels.length === LOG_LEVELS.length) search.delete(LEVELS_KEY)
  else {
    const shown = LOG_LEVELS.filter((level) => criteria.levels.includes(level))
    search.set(LEVELS_KEY, shown.map((level) => level.toLowerCase()).join(','))
  }
  if (criteria.query === '') search.delete(QUERY_KEY)
  else search.set(QUERY_KEY, criteria.query)
}
