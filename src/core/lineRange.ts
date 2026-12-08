/**
 * 網址 hash 的行號寫法：`#L1234` 是單行，`#L1234-L1250` 是範圍。
 * 行號從 1 開始，和畫面上顯示的一樣（也就是 seq + 1）。
 */

/** 行號範圍（從 1 開始、含頭尾），`first <= last`。網址用這個。 */
export interface LineRange {
  readonly first: number
  readonly last: number
}

/** seq 範圍（從 0 開始、含頭尾）。畫面與游標用這個。 */
export interface SeqRange {
  readonly from: number
  readonly to: number
}

const HASH = /^#L([1-9]\d*)(?:-L([1-9]\d*))?$/

/**
 * 解析網址的 hash。不合法時回傳 null：缺少 `L`、從 0 開始、有前導零，
 * 或數字超過 `Number.MAX_SAFE_INTEGER`。反向的範圍（`#L20-L10`）交換成 10 到 20。
 */
export function parseLineHash(hash: string): LineRange | null {
  const match = HASH.exec(hash)
  if (match === null) return null
  const [, startText = '', endText] = match
  const start = Number(startText)
  const end = endText === undefined ? start : Number(endText)
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) return null
  return start <= end ? { first: start, last: end } : { first: end, last: start }
}

/** 寫回網址的 hash。單行只寫一個行號。 */
export function formatLineHash(range: LineRange): string {
  return range.first === range.last ? `#L${range.first}` : `#L${range.first}-L${range.last}`
}

export function toSeqRange(range: LineRange): SeqRange {
  return { from: range.first - 1, to: range.last - 1 }
}

export function toLineRange(range: SeqRange): LineRange {
  return { first: range.from + 1, last: range.to + 1 }
}
