import type { SeqRange } from '@/core/lineRange'
import { nextIndex, previousIndex } from '@/core/seqSearch'
import type { VisibleLines } from './useVisibleLines'

export interface UseJumpsOptions {
  /** 錯誤：ERROR 且符合篩選條件的行。 */
  errors: VisibleLines
  /** 搜尋結果：篩選後的行。 */
  results: VisibleLines
  /** 沒有關鍵字時，搜尋結果沒有意義，不跳。 */
  hasQuery: () => boolean
  /** 目前選取的範圍。 */
  selection: () => SeqRange | null
  /** 跳到一行：選取、更新網址、捲過去。 */
  jumpTo: (range: SeqRange) => void
}

/**
 * 上一個、下一個。游標是目前選取的範圍：往後從 `to` 之後找，往前從 `from` 之前找。
 * 沒有選取時，往後是第一個、往前是最後一個。到頭了就停，不循環。
 */
export function useJumps(options: UseJumpsOptions) {
  function step(list: VisibleLines, direction: 'next' | 'previous'): void {
    const selection = options.selection()
    const index =
      direction === 'next'
        ? nextIndex(list, selection?.to ?? null)
        : previousIndex(list, selection?.from ?? null)
    const line = index === null ? undefined : list.at(index)
    if (line !== undefined) options.jumpTo({ from: line.seq, to: line.seq })
  }

  return {
    nextError: () => step(options.errors, 'next'),
    previousError: () => step(options.errors, 'previous'),
    nextResult: () => {
      if (options.hasQuery()) step(options.results, 'next')
    },
    previousResult: () => {
      if (options.hasQuery()) step(options.results, 'previous')
    },
  }
}
