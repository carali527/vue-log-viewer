import { FilteredIndex } from '@/core/filteredIndex'
import { createMatcher, type FilterCriteria } from '@/core/logFilter'
import type { LogLine } from '@/core/logLine'
import type { FromFilterWorker, ToFilterWorker } from './filterProtocol'

/**
 * 篩選的核心邏輯，不碰 Worker 的 API。worker 入口與測試都只是把訊息轉進來、把結果轉出去。
 *
 * 內部只存 buffer 的副本（`lines`，第一行的絕對位置是 `dropped`），所有視圖共用。
 * 每個視圖各有一個 FilteredIndex，符合行的位置交給它；截斷與增量掃描的行為因此和
 * 主執行緒的索引完全相同。
 */
export class FilterCore {
  private lines: LogLine[] = []
  private dropped = 0
  private readonly views = new Map<number, { gen: number; index: FilteredIndex }>()

  /** 處理一則訊息，回傳需要送回主執行緒的結果（每個受影響的視圖一則）。 */
  handle(message: ToFilterWorker): FromFilterWorker[] {
    switch (message.type) {
      case 'criteria':
        return [this.setCriteria(message.view, message.gen, message.criteria)]
      case 'reset':
        this.lines = []
        this.dropped = 0
        // 索引的位置都已經無效；主執行緒會重送條件，讓每個視圖從空的結果重新開始。
        for (const view of this.views.values()) view.index.setMatcher(view.index.matcher)
        return []
      case 'lines':
        return this.append(message.dropped, message.lines)
    }
  }

  private setCriteria(view: number, gen: number, criteria: FilterCriteria): FromFilterWorker {
    let entry = this.views.get(view)
    if (entry === undefined) {
      entry = { gen, index: new FilteredIndex(createMatcher(criteria)) }
      this.views.set(view, entry)
    } else {
      entry.gen = gen
      entry.index.setMatcher(createMatcher(criteria))
    }
    entry.index.sync(this.lines, this.dropped)
    return this.result(view, entry, true, 0, 0)
  }

  private append(dropped: number, incoming: readonly LogLine[]): FromFilterWorker[] {
    const cut = Math.min(dropped - this.dropped, this.lines.length)
    if (cut > 0) this.lines.splice(0, cut)
    this.dropped = dropped
    for (const line of incoming) this.lines.push(line)

    const replies: FromFilterWorker[] = []
    for (const [view, entry] of this.views) {
      const before = entry.index.length
      const removed = entry.index.sync(this.lines, dropped)
      // 截斷從前面移除，所以新增的位置從「原來的長度減掉移除數」開始。
      replies.push(this.result(view, entry, false, removed, before - removed))
    }
    return replies
  }

  private result(
    view: number,
    entry: { gen: number; index: FilteredIndex },
    reset: boolean,
    removed: number,
    from: number,
  ): FromFilterWorker {
    return {
      type: 'matches',
      view,
      gen: entry.gen,
      reset,
      removed,
      positions: Float64Array.from(entry.index.positionsFrom(from)),
    }
  }
}
