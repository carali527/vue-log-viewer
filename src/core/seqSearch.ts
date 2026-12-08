import type { SeqRange } from './lineRange'

/**
 * 依 seq 遞增排列的一串行。VisibleLines 與錯誤索引都符合這個形狀。
 * VisibleLines 的 `at` 讀的是最近一次讀 `length` 的結果，所以這裡每次都先讀 `length`。
 */
export interface SeqList {
  readonly length: number
  at(index: number): { readonly seq: number } | undefined
}

/** 第一個 seq 不小於 `seq` 的索引；全部都比它小時是 `length`。 */
export function lowerBound(list: SeqList, seq: number): number {
  let low = 0
  let high = list.length
  while (low < high) {
    const middle = (low + high) >>> 1
    if ((list.at(middle)?.seq ?? Number.POSITIVE_INFINITY) < seq) low = middle + 1
    else high = middle
  }
  return low
}

/** seq 正好是 `seq` 的索引；沒有這一行時是 null。 */
export function indexOfSeq(list: SeqList, seq: number): number | null {
  const index = lowerBound(list, seq)
  return list.at(index)?.seq === seq ? index : null
}

/** 游標之後的第一行。游標是 null 時是第一行。沒有時回傳 null。 */
export function nextIndex(list: SeqList, cursor: number | null): number | null {
  const index = cursor === null ? 0 : lowerBound(list, cursor + 1)
  return index < list.length ? index : null
}

/** 游標之前的最後一行。游標是 null 時是最後一行。沒有時回傳 null。 */
export function previousIndex(list: SeqList, cursor: number | null): number | null {
  const index = cursor === null ? list.length - 1 : lowerBound(list, cursor) - 1
  return index >= 0 ? index : null
}

/** 游標（含）之前有幾行。游標是 null 時是 0。 */
function countThrough(list: SeqList, cursor: number | null): number {
  return cursor === null ? 0 : lowerBound(list, cursor + 1)
}

/** 導覽按鈕與計數需要的狀態。 */
export interface JumpStatus {
  /** 符合條件的行數。 */
  readonly count: number
  /** 選取的位置是第幾個符合的行，從 1 開始；沒有選取、或在第一個之前時是 0。 */
  readonly position: number
  readonly canPrevious: boolean
  readonly canNext: boolean
}

/**
 * 導覽的狀態。往後的游標是選取範圍的 `to`，往前的游標是 `from`：
 * 選了一段時，往前是範圍之前的最後一個，往後是範圍之後的第一個。
 */
export function jumpStatus(list: SeqList, selection: SeqRange | null): JumpStatus {
  const count = list.length
  return {
    count,
    position: countThrough(list, selection?.to ?? null),
    canPrevious: previousIndex(list, selection?.from ?? null) !== null,
    canNext: nextIndex(list, selection?.to ?? null) !== null,
  }
}
