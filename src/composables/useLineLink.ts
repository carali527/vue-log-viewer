import { onScopeDispose, ref, watch } from 'vue'
import {
  formatLineHash,
  parseLineHash,
  toLineRange,
  toSeqRange,
  type SeqRange,
} from '@/core/lineRange'
import type { LogStore } from './logStore'

/** 連續點選之間不超過這個間隔，視為同一段操作：取代網址紀錄，不新增。 */
export const BURST_MS = 2_000
/** 目標遲遲沒有出現時，等這麼久才提示。 */
export const WAIT_NOTICE_MS = 10_000
/** 「已複製連結」之類的訊息顯示多久。 */
const MESSAGE_MS = 2_000

/** 畫面上方的提示。行號都從 1 開始。 */
export type LineNotice =
  | { readonly kind: 'waiting'; readonly line: number }
  | { readonly kind: 'truncated'; readonly line: number; readonly earliest: number }
  | { readonly kind: 'filtered'; readonly line: number }

export interface UseLineLinkOptions {
  store: LogStore
  /** 捲到這一行並暫停跟隨。這一行在篩選後看不到時回傳 false。 */
  reveal: (seq: number) => boolean
  /** 列表是否已經掛載。串流開始之前還沒有列表。 */
  ready: () => boolean
  /** 瀏覽紀錄前後移動時呼叫，讓網址上的篩選與產生器參數和畫面一致。 */
  syncQuery: () => void
}

/**
 * 行號連結：網址的 hash 表示選取的行。打開帶 hash 的網址時，等那一行出現後捲過去。
 *
 * 寫網址用 `history`。連續點選只取代目前的紀錄；停下來之後的點選才新增一筆，
 * 所以上一頁、下一頁會在選取過的行之間移動，連點時也不會塞滿瀏覽紀錄。
 * 見 docs/adr/0005-line-permalinks.md。
 */
export function useLineLink(options: UseLineLinkOptions) {
  const selection = ref<SeqRange | null>(null)
  /** 要捲過去、但還沒出現或還看不到的目標。 */
  const pending = ref<SeqRange | null>(null)
  const notice = ref<LineNotice | null>(null)
  const message = ref<string | null>(null)

  /** 最近一次選取的起點。Shift 加點擊時從這裡往外選。 */
  let anchor: number | null = null
  let lastWriteAt = Number.NEGATIVE_INFINITY
  let waitTimer: ReturnType<typeof setTimeout> | undefined
  let messageTimer: ReturnType<typeof setTimeout> | undefined

  /** buffer 目前涵蓋的 seq 範圍；沒有任何行時是 null。 */
  function bufferBounds(): { first: number; last: number } | null {
    const { store } = options
    const first = store.lines[0]?.seq
    const last = store.lines[store.length - 1]?.seq
    return first === undefined || last === undefined ? null : { first, last }
  }

  /**
   * 依目前的 buffer 與篩選，決定目標要捲過去、繼續等待，還是提示。
   * buffer 或篩選變動時都會呼叫；沒有目標時什麼也不做。
   */
  function attempt(): void {
    const target = pending.value
    if (target === null) return
    const bounds = bufferBounds()
    if (bounds === null || target.from > bounds.last || !options.ready()) {
      if (notice.value?.kind !== 'waiting') notice.value = null
      startWaitTimer()
      return
    }
    if (target.from < bounds.first) {
      release()
      notice.value = { kind: 'truncated', line: target.from + 1, earliest: bounds.first + 1 }
      return
    }
    if (options.reveal(target.from)) {
      release()
      return
    }
    // 行在 buffer 裡，只是被篩選條件排除了。目標保留，清除篩選後會自己捲過去。
    stopWaitTimer()
    notice.value = { kind: 'filtered', line: target.from + 1 }
  }

  /** 不再等目標：已經捲到、已被截斷，或使用者去做別的事了。 */
  function release(): void {
    pending.value = null
    notice.value = null
    stopWaitTimer()
  }

  function startWaitTimer(): void {
    if (waitTimer !== undefined || notice.value !== null) return
    waitTimer = setTimeout(() => {
      waitTimer = undefined
      const target = pending.value
      if (target !== null) notice.value = { kind: 'waiting', line: target.from + 1 }
    }, WAIT_NOTICE_MS)
  }

  function stopWaitTimer(): void {
    clearTimeout(waitTimer)
    waitTimer = undefined
  }

  /** 寫入網址的 hash。連續點選之間不超過 BURST_MS 時取代目前的紀錄，否則新增一筆。 */
  function writeHash(range: SeqRange | null): void {
    const url = new URL(location.href)
    url.hash = range === null ? '' : formatLineHash(toLineRange(range))
    if (url.href === location.href) return
    const now = performance.now()
    const continuing = now - lastWriteAt <= BURST_MS
    lastWriteAt = now
    if (continuing) history.replaceState(history.state, '', url)
    else history.pushState(history.state, '', url)
  }

  /** 選取一段範圍並更新網址。不捲動：點到的行本來就在畫面上。 */
  function commit(range: SeqRange): void {
    release()
    selection.value = range
    writeHash(range)
  }

  /** 點行號：選取這一行，Shift 加點擊時選到上一次點的行為止；更新網址並複製連結。 */
  function pick(seq: number, extend: boolean): void {
    const start = extend && anchor !== null ? anchor : seq
    if (!extend || anchor === null) anchor = seq
    commit({ from: Math.min(start, seq), to: Math.max(start, seq) })
    void copyLink()
  }

  /** 跳到一行或一段（錯誤、搜尋結果）：選取、更新網址，然後捲過去。 */
  function jumpTo(range: SeqRange): void {
    commit(range)
    anchor = range.from
    pending.value = range
    attempt()
  }

  /** 取消連結：不再等待，移除選取與網址上的 hash。 */
  function cancel(): void {
    release()
    selection.value = null
    anchor = null
    const url = new URL(location.href)
    url.hash = ''
    history.replaceState(history.state, '', url)
  }

  /** 使用者回到最新一行：放棄還沒捲到的目標，但保留選取。 */
  function clearPending(): void {
    release()
  }

  /** 依目前網址的 hash 選取並捲過去。不寫網址。 */
  function openFromHash(): void {
    release()
    const range = parseLineHash(location.hash)
    if (range === null) {
      selection.value = null
      anchor = null
      return
    }
    const target = toSeqRange(range)
    selection.value = target
    anchor = target.from
    pending.value = target
    attempt()
  }

  async function copyLink(): Promise<void> {
    try {
      await navigator.clipboard.writeText(location.href)
      show('已複製連結')
    } catch {
      show('無法複製，網址已更新')
    }
  }

  function show(text: string): void {
    message.value = text
    clearTimeout(messageTimer)
    messageTimer = setTimeout(() => (message.value = null), MESSAGE_MS)
  }

  // 網址的 hash 由瀏覽紀錄或使用者改變時才會進來。pushState 不觸發事件，
  // 所以自己寫的網址不會再讀回來。
  function onLocationChange(): void {
    options.syncQuery()
    openFromHash()
  }

  // 列表掛載也要重新檢查：行若是在列表出現之前寫入，之後可能沒有寫入會再觸發這裡。
  watch(
    () => [options.store.length, options.store.dropped, options.store.version, options.ready()],
    attempt,
    { flush: 'post' },
  )

  window.addEventListener('popstate', onLocationChange)
  window.addEventListener('hashchange', onLocationChange)
  onScopeDispose(() => {
    window.removeEventListener('popstate', onLocationChange)
    window.removeEventListener('hashchange', onLocationChange)
    clearTimeout(waitTimer)
    clearTimeout(messageTimer)
  })

  openFromHash()

  return {
    selection,
    notice,
    message,
    pick,
    jumpTo,
    cancel,
    clearPending,
    /** 篩選條件改變後，重新檢查目標。 */
    resolve: attempt,
    hasPending: () => pending.value !== null,
  }
}
