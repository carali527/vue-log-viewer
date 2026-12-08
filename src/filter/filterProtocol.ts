import type { FilterCriteria } from '@/core/logFilter'
import type { LogLine } from '@/core/logLine'

/**
 * 主執行緒送給篩選 worker 的訊息。
 *
 * buffer 留在主執行緒，worker 只存一份副本（`lines`）。同一份副本可以同時服務多個「視圖」
 * （view）：篩選結果與錯誤導覽各用一個視圖，各自有自己的條件與符合行的位置，
 * 但不會各存一份文字。
 *
 * `criteria` 會開始該視圖的新世代（gen）。worker 回傳的每則結果都帶著視圖與世代，
 * 主執行緒只接受目前世代的結果：換條件或清空之前算出的結果會被丟掉。
 */
export type ToFilterWorker =
  | { type: 'criteria'; view: number; gen: number; criteria: FilterCriteria }
  /** 清空副本。之後主執行緒會對每個視圖重送 `criteria`（新的世代），worker 因此不需要回覆。 */
  | { type: 'reset' }
  /**
   * buffer 有變動。`dropped` 是 buffer 至今從前面截斷的總行數，`lines` 接在副本的後面。
   * `lines` 的第一行位置是「上次送出的結尾」與 `dropped` 之中較大的那個。
   */
  | { type: 'lines'; dropped: number; lines: LogLine[] }

export interface FromFilterWorker {
  type: 'matches'
  /** 結果屬於哪個視圖。 */
  view: number
  /** 算出這個結果時，該視圖的世代。 */
  gen: number
  /** true：`positions` 是整份結果，取代舊的結果；false：增量，`positions` 接在後面。 */
  reset: boolean
  /** 增量時，從前面移除的符合行數（被截斷的部分）。`reset` 為 true 時是 0。 */
  removed: number
  /** 符合行的絕對位置，遞增。 */
  positions: Float64Array
}
