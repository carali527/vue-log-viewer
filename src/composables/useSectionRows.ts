import { shallowRef } from 'vue'
import { SectionRows, createExpansionState, type VisibleRow } from '@/core/sectionRows'
import type { SectionRecord } from '@/core/sections'
import type { LogStore } from './logStore'
import type { VisibleLines } from './useVisibleLines'

/**
 * 列表看到的列：篩選結果加上區段的標題列。LogView 只需要這個形狀。
 * 沒有區段時就是篩選結果本身，所以沒有 `expandSeq` 的實作也可以（測試用的列表就是這樣）。
 */
export interface VisibleRows {
  readonly length: number
  at(index: number): VisibleRow | undefined
  /** 展開含有這個 seq 的區段（跳轉與永久連結用）。 */
  expandSeq?(seq: number): boolean
}

export interface SectionControls {
  /** 切換一個區段。進行中的區段不能收合，回傳 false。 */
  toggle(seq: number): boolean
  /** 全部展開：沒有個別選擇的區段都展開，個別選擇一併清除。 */
  expandAll(): void
  /** 全部收合：同上，但進行中的區段仍然展開。 */
  collapseAll(): void
  /** 忘掉個別的展開與收合選擇（清除之後呼叫：行號會從 0 重來，舊的選擇不能套到新的區段上）。 */
  reset(): void
  /** buffer 裡還有紀錄的區段數。 */
  readonly count: number
}

export interface UseSectionRowsOptions {
  store: LogStore
  visible: VisibleLines
  /** 有篩選條件（等級或關鍵字）時為 true；影響標題列是否顯示與區段的預設展開。 */
  filterActive: () => boolean
}

/**
 * 把篩選結果和區段合成列表看到的列。
 *
 * 沒有區段時直接委派給篩選結果，成本和以前一樣。有區段時，可見列索引只在輸入改變時重建
 * （篩選結果、區段紀錄、收合狀態、篩選條件），見 docs/adr/0009-sections-and-the-visible-row-index.md。
 */
export function useSectionRows(options: UseSectionRowsOptions): {
  rows: VisibleRows
  controls: SectionControls
} {
  const { store, visible } = options
  const index = new SectionRows()
  const state = createExpansionState()
  /** 收合狀態改變時加一，讓讀取的一方重新渲染。 */
  const layout = shallowRef(0)
  /** 沒有區段：列表直接用篩選結果。 */
  let fast = true
  /** 上次建立列索引時的輸入。 */
  let built: {
    length: number
    revision: number
    sections: number
    layout: number
    filterActive: boolean
    dropped: number
    epoch: number | undefined
    records: number
    lastEnd: string | undefined
  } | null = null

  /**
   * 讀取時才同步（和 createFilteredView 一樣）：讀取 store 與篩選結果的版本會建立響應式依賴。
   */
  function sync(): void {
    void layout.value
    void store.version
    void store.length
    void store.dropped
    const filterActive = options.filterActive()
    // 先讀篩選結果的 length：它會同步 worker 或索引的狀態，之後的 at 與 positionAt 才是最新的。
    const length = visible.length
    const records = store.sections.records
    fast = records.length === 0
    if (fast) {
      built = null
      return
    }
    const revision = visible.revision ?? 0
    const sections = store.sections.version
    const dropped = store.dropped
    const epoch = visible.epoch
    const lastEnd = records[records.length - 1]?.end
    if (
      built !== null &&
      built.length === length &&
      built.revision === revision &&
      built.sections === sections &&
      built.layout === layout.value &&
      built.filterActive === filterActive &&
      built.dropped === dropped
    ) {
      return
    }
    // 只有新行接在最後（其他輸入都沒變）：只更新最後一個 block。每次寫入都整份重建太慢。
    const tailOnly =
      built !== null &&
      epoch !== undefined &&
      built.epoch === epoch &&
      built.dropped === dropped &&
      built.records === records.length &&
      built.lastEnd === lastEnd &&
      built.layout === layout.value &&
      built.filterActive === filterActive &&
      length >= built.length &&
      index.canExtendTail
    if (tailOnly) {
      index.extendTail()
    } else {
      // 整個區段都被截斷的覆寫沒有用了：起始 seq 比最前面的紀錄還小。
      const first = records[0]?.seq ?? Number.POSITIVE_INFINITY
      for (const seq of state.overrides.keys()) {
        if (seq < first) state.overrides.delete(seq)
      }
      index.rebuild(visible, records, state, filterActive)
    }
    built = {
      length,
      revision,
      sections,
      layout: layout.value,
      filterActive,
      dropped,
      epoch,
      records: records.length,
      lastEnd,
    }
  }

  /** 包含這個 seq 的區段（不含起始與結束標記本身）。 */
  function sectionContaining(seq: number): SectionRecord | undefined {
    const records = store.sections.records
    // 找最後一個起始 seq 不大於 seq 的區段。
    let low = 0
    let high = records.length
    while (low < high) {
      const middle = (low + high) >>> 1
      if ((records[middle]?.seq ?? Number.POSITIVE_INFINITY) <= seq) low = middle + 1
      else high = middle
    }
    const section = records[low - 1]
    if (section === undefined || seq <= section.seq) return undefined
    if (section.endSeq !== null && seq >= section.endSeq) return undefined
    return section
  }

  function setOverride(seq: number, expanded: boolean): void {
    state.overrides.set(seq, expanded)
    layout.value += 1
  }

  const rows: VisibleRows = {
    get length() {
      sync()
      return fast ? visible.length : index.length
    },
    at(position) {
      return fast ? visible.at(position) : index.rowAt(position)
    },
    expandSeq(seq) {
      const section = sectionContaining(seq)
      if (section === undefined) return false
      // 進行中的區段本來就展開。
      if (section.end !== 'open') setOverride(section.seq, true)
      return true
    },
  }

  const controls: SectionControls = {
    toggle(seq) {
      sync()
      const current = index.stateOf(seq)
      if (current === undefined || current.open) return false
      setOverride(seq, !current.expanded)
      return true
    },
    expandAll() {
      state.defaultMode = 'expanded'
      state.overrides.clear()
      layout.value += 1
    },
    collapseAll() {
      state.defaultMode = 'collapsed'
      state.overrides.clear()
      layout.value += 1
    },
    reset() {
      state.overrides.clear()
      layout.value += 1
    },
    get count() {
      void store.version
      return store.sections.records.length
    },
  }

  return { rows, controls }
}
