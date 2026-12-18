import { computed, getCurrentScope, onScopeDispose, shallowRef, watch } from 'vue'
import { WorkerFilter, type FilterChannel } from '@/filter/workerFilter'
import { FilteredIndex } from '@/core/filteredIndex'
import type { FilterCriteria, LineMatcher } from '@/core/logFilter'
import type { LogLine } from '@/core/logLine'
import type { Strategies } from '@/strategies'
import type { LogStore } from './logStore'

/**
 * 篩選後要顯示的行。
 *
 * 讀取 `length` 會讓結果跟上 store，並建立響應式依賴。`at` 不做這些事，
 * 讀的是最近一次讀 `length` 時的結果：virtualizer 會在一個迴圈裡呼叫它幾十萬次，
 * 每次都檢查或追蹤依賴的話，30 萬行要多花十幾 ms。所以要先讀 `length`。
 */
export interface VisibleLines {
  readonly length: number
  at(index: number): LogLine | undefined
  /**
   * 第 `index` 行的絕對位置（從清空後的第一行算起），依遞增排列。
   * 區段的可見列索引用它做二分搜尋。讀取規則和 `at` 相同。
   */
  positionAt(index: number): number | undefined
  /**
   * 只有非同步的結果（worker）才有：每次結果改變時加一。
   * 主執行緒的結果在寫入或改條件的當下就是最新的，不需要通知。
   */
  readonly revision?: number
  /**
   * 只有 worker 的結果才有：每次已有的位置被改寫（重新篩選、清空）時加一。
   * 新行接在後面不會改變它。區段的可見列索引用它判斷能不能只更新最後一段。
   */
  readonly epoch?: number
}

/**
 * 依篩選條件決定要顯示哪些行。
 *
 * - `filter=computed`（直覺寫法）：`computed` 在每次寫入或條件改變時，把整個 buffer
 *   重新過濾一次。30 萬行時，每一批新行都要付 30 萬行的成本。
 * - `filter=index`：FilteredIndex 只掃描新進的行，截斷時只丟掉前面一段，
 *   條件改變時才整份重掃。
 */
export interface VisibleLinesOptions {
  /**
   * `worker`：`filter=index` 時，符合行的索引放在 Web Worker 裡（見 createWorkerFilteredView）。
   * 需要同時提供 `criteria`；沒有時退回主執行緒。
   */
  parse?: Strategies['parse']
  criteria?: () => FilterCriteria
  /**
   * 共用的 worker 篩選。同一份 store 的多個視圖（篩選結果、錯誤導覽）應該共用同一個，
   * 讓 buffer 副本只存一份。沒有時自動建立一個，只給這個視圖用。
   */
  hub?: FilterHub
}

export function useVisibleLines(
  store: LogStore,
  matcher: () => LineMatcher,
  mode: Strategies['filter'],
  options: VisibleLinesOptions = {},
): VisibleLines {
  if (mode === 'computed') {
    // 整份重新過濾，連同每一行的絕對位置一起算（區段的可見列需要位置）。
    const filtered = computed(() => {
      // 讀 length：一般陣列原地修改時，由它帶出版本號的依賴。
      void store.length
      const match = matcher()
      const base = store.dropped
      const lines: LogLine[] = []
      const positions: number[] = []
      store.lines.forEach((line, i) => {
        if (!match(line)) return
        lines.push(line)
        positions.push(base + i)
      })
      return { lines, positions }
    })
    let snapshot: { readonly lines: readonly LogLine[]; readonly positions: readonly number[] } = {
      lines: [],
      positions: [],
    }
    return {
      get length() {
        snapshot = filtered.value
        return snapshot.lines.length
      },
      at: (index) => snapshot.lines[index],
      positionAt: (index) => snapshot.positions[index],
    }
  }

  if (options.parse === 'worker' && options.criteria) {
    const hub = options.hub ?? createFilterHub(store)
    return hub.open(options.criteria)
  }
  return createFilteredView(store, matcher)
}

/**
 * 篩選用的 worker：一個 worker、一份 buffer 副本，可以開啟多個視圖。
 *
 * 篩選結果與錯誤導覽各開一個視圖，互不影響條件，但共用同一份副本，不會各存一份文字。
 * buffer 仍然在主執行緒，渲染用的行從 buffer 取。新進的行與截斷數送給 worker，
 * worker 維護每個視圖的符合行位置後回傳；主執行緒只保存位置，用來取行。
 * 條件改變時整份重掃，這段時間畫面保留舊的結果（見 WorkerFilter）。
 */
export interface FilterHub {
  /** 開啟一個視圖。條件改變時，worker 會重新篩選。 */
  open(criteria: () => FilterCriteria): VisibleLines
}

export function createFilterHub(store: LogStore): FilterHub {
  const client = new WorkerFilter()

  // 已送給 worker 的範圍：絕對位置 [0, sentEnd)，以及最後送出的那一行（用來發現清空後又寫入）。
  let sentEnd = 0
  let sentDropped = 0
  let lastSent: LogLine | undefined

  function syncBuffer(): void {
    const lines = store.lines
    const dropped = store.dropped
    const end = dropped + store.length
    const last = sentEnd - 1 - dropped
    // 清空之後的行數可能已經超過送出的範圍，所以另外比對最後一行的身分。
    const cleared =
      dropped < sentDropped || end < sentEnd || (last >= 0 && lines[last] !== lastSent)
    if (cleared) {
      client.reset()
      sentEnd = 0
      sentDropped = 0
      lastSent = undefined
    }
    const from = Math.max(sentEnd, dropped)
    if (end === from && dropped === sentDropped) return
    const incoming = end > from ? lines.slice(from - dropped) : []
    client.append(dropped, incoming)
    if (incoming.length > 0) lastSent = incoming[incoming.length - 1]
    sentEnd = Math.max(sentEnd, end)
    sentDropped = dropped
  }

  // 用 pre flush：同一個 tick 內的多次寫入只送一次，而且 buffer 已經是一致的狀態。
  // 讀取 version、length、dropped 讓深層響應式（reactivity=deep）的 store 也會觸發。
  watch(() => [store.version, store.length, store.dropped], syncBuffer, {
    flush: 'pre',
    immediate: true,
  })
  if (getCurrentScope()) onScopeDispose(() => client.dispose())

  return {
    open(criteria) {
      const channel = client.open()
      watch(criteria, (value) => channel.setCriteria(value), { flush: 'pre', immediate: true })
      return workerView(store, channel)
    },
  }
}

/** 把一個 worker 視圖包成 VisibleLines：行從主執行緒的 buffer 取。 */
function workerView(store: LogStore, channel: FilterChannel): VisibleLines {
  const changed = shallowRef(0)
  channel.onChange(() => {
    changed.value += 1
  })

  return {
    get length() {
      void changed.value
      return channel.count - channel.visibleStart(store.dropped)
    },
    get revision() {
      return changed.value
    },
    get epoch() {
      return channel.epoch
    },
    at(index) {
      const position = channel.positionAt(channel.visibleStart(store.dropped) + index)
      return position === undefined ? undefined : store.lines[position - store.dropped]
    },
    positionAt(index) {
      return channel.positionAt(channel.visibleStart(store.dropped) + index)
    },
  }
}

/**
 * 用 FilteredIndex 維護的符合行。篩選結果與錯誤導覽都用它。
 * 條件（matcher）的識別碼改變時才整份重掃，其餘時候只掃描新進的行。
 */
export function createFilteredView(store: LogStore, matcher: () => LineMatcher): VisibleLines {
  const index = new FilteredIndex(matcher())
  let syncedMatcher = index.matcher
  let syncedLines: readonly LogLine[] = []
  let syncedVersion = -1
  let syncedLength = -1
  let syncedDropped = -1

  // 讀取時才同步，不用 watch：store 寫入的過程中（例如先 splice 再更新截斷數）
  // 狀態會短暫不一致，flush: 'sync' 的 watch 會在那個時候觸發。讀取時寫入已經結束。
  // 讀取 store 的這些值同時建立響應式依賴。
  function synced(): FilteredIndex {
    const current = matcher()
    const lines = store.lines
    const version = store.version
    const length = store.length
    const dropped = store.dropped
    if (current !== syncedMatcher) {
      index.setMatcher(current)
      syncedMatcher = current
    } else if (version === syncedVersion && length === syncedLength && dropped === syncedDropped) {
      return index
    }
    index.sync(lines, dropped)
    syncedLines = lines
    syncedVersion = version
    syncedLength = length
    syncedDropped = dropped
    return index
  }

  return {
    get length() {
      return synced().length
    },
    at(i) {
      const bufferIndex = index.bufferIndexAt(i)
      return bufferIndex === undefined ? undefined : syncedLines[bufferIndex]
    },
    positionAt(i) {
      return index.positionAt(i)
    },
    // 讀取前先同步，這樣 epoch 反映的是目前的狀態。
    get epoch() {
      synced()
      return index.epoch
    },
  }
}
