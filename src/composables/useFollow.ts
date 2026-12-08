import { computed, nextTick, onMounted, onScopeDispose, ref, watch, type Ref } from 'vue'
import { FollowState } from '@/core/followState'

/** 跟隨捲動的頻率上限：高速率時每批都捲會造成閃爍。 */
export const FOLLOW_INTERVAL_MS = 250

const UPWARD_KEYS = new Set(['ArrowUp', 'PageUp', 'Home'])
/** 往下捲的按鍵：不會暫停，但會解除程式暫停的鎖定。 */
const DOWNWARD_KEYS = new Set(['ArrowDown', 'PageDown', 'End', ' '])

export interface UseFollowOptions {
  scroller: Readonly<Ref<HTMLElement | null>>
  /** 顯示中的列數。必須是響應式的，內容改變時也要觸發。 */
  count: () => number
  /** 第 `index` 列的 seq。seq 隨列遞增。 */
  seqAt: (index: number) => number | undefined
  /** 第 `index` 列的頂端位置（捲動內容中的 px）。列高不同時（展開的列）不能用乘法算。 */
  rowTop: (index: number) => number
  /** 內容中 `offset` 這個位置屬於第幾列。 */
  rowAtOffset: (offset: number) => number
  /** 預設列高，用來判斷是否已經在底部附近。 */
  rowHeight: number
}

/**
 * 預設跟著最新一行；只有使用者真的往上捲時才暫停。判斷規則見 FollowState。
 */
export function useFollow(options: UseFollowOptions) {
  const { scroller, rowHeight } = options
  const state = new FollowState()
  const following = ref(true)
  const pausedAtSeq = ref<number | null>(null)

  const lastSeq = () => {
    const count = options.count()
    return count === 0 ? null : (options.seqAt(count - 1) ?? null)
  }

  /** 第一個 seq >= `seq` 的列。 */
  function firstRowAtLeast(seq: number): number {
    let low = 0
    let high = options.count()
    while (low < high) {
      const middle = (low + high) >>> 1
      if ((options.seqAt(middle) ?? Number.POSITIVE_INFINITY) < seq) low = middle + 1
      else high = middle
    }
    return low
  }

  /** 暫停之後新進來、而且有顯示的列數。用 seq 計算，所以不受截斷影響。 */
  const newLines = computed(() => {
    if (following.value || pausedAtSeq.value === null) return 0
    return options.count() - firstRowAtLeast(pausedAtSeq.value + 1)
  })

  // 頻率上限：距離上次跟隨不到 FOLLOW_INTERVAL_MS 就排到時間到再捲。
  let lastFollowAt = Number.NEGATIVE_INFINITY
  let timer: ReturnType<typeof setTimeout> | undefined

  function followNow(): void {
    timer = undefined
    if (!state.following) return
    const element = scroller.value
    if (!element) return
    lastFollowAt = performance.now()
    // 列高固定，最後一行對齊底部就是捲到最底。不用 virtualizer 的
    // scrollToIndex：它會在之後幾幀繼續校正位置，可能和使用者的捲動互相拉扯。
    element.scrollTo({ top: element.scrollHeight - element.clientHeight })
  }

  function scheduleFollow(): void {
    if (!state.following || timer !== undefined) return
    const wait = lastFollowAt + FOLLOW_INTERVAL_MS - performance.now()
    if (wait <= 0) followNow()
    else timer = setTimeout(followNow, wait)
  }

  function syncState(): void {
    if (following.value === state.following) return
    following.value = state.following
    if (state.following) {
      pausedAtSeq.value = null
      scheduleFollow()
    } else {
      pausedAtSeq.value = lastSeq()
    }
  }

  function jumpToLatest(): void {
    state.resume()
    syncState()
    clearTimeout(timer)
    timer = undefined
    lastFollowAt = Number.NEGATIVE_INFINITY
    followNow()
  }

  /**
   * 程式主動暫停（行號連結、跳到錯誤）。要在捲到目標之後呼叫：錨點記在目前的位置，
   * 之後的重新渲染才會留在目標，不會被拉回原來的位置。
   */
  function pause(): void {
    state.pause()
    syncState()
    if (scroller.value) recordAnchor(scroller.value)
  }

  // 一開始就在最新一行。等到下一個 tick：virtualizer 接上捲動容器時會把位置設回 0。
  onMounted(() => nextTick(scheduleFollow))

  // 暫停時記住畫面最上方是哪一行（以 seq 表示）以及往下偏移多少。
  let anchor: { seq: number; offset: number } | null = null

  function recordAnchor(element: HTMLElement): void {
    const row = options.rowAtOffset(element.scrollTop)
    const seq = options.seqAt(row)
    anchor = seq === undefined ? null : { seq, offset: element.scrollTop - options.rowTop(row) }
  }

  // 截斷補償：暫停時，前面的行被移除，正在讀的內容會往上跑。依記住的 seq
  // 找回它現在的位置，把畫面放回去。用 seq 而不是截斷的行數，篩選中也一樣正確。
  // 跟隨時不需要，下一次跟隨會捲到底。
  function restoreAnchor(): void {
    const element = scroller.value
    if (!element || !anchor) return
    const top = options.rowTop(firstRowAtLeast(anchor.seq)) + anchor.offset
    if (top === element.scrollTop) return
    element.scrollTop = top
    state.setScrollTop(element.scrollTop)
  }

  // 內容渲染之後再處理。沒有任何列（清除、或篩選後沒有結果）時回到跟隨。
  watch(
    () => [options.count(), lastSeq(), options.seqAt(0)],
    () => {
      if (options.count() === 0) {
        anchor = null
        jumpToLatest()
      } else if (state.following) {
        scheduleFollow()
      } else {
        restoreAnchor()
      }
    },
    { flush: 'post' },
  )

  // 按住捲軸拖曳可能超過輸入時間窗，所以按住期間的每次捲動都算輸入。
  let scrollbarHeld = false

  function onScroll(): void {
    const element = scroller.value
    if (!element) return
    const now = performance.now()
    if (scrollbarHeld) state.userInput(now)
    const distanceToBottom = element.scrollHeight - element.clientHeight - element.scrollTop
    state.scrolled(now, element.scrollTop, distanceToBottom <= rowHeight)
    syncState()
    recordAnchor(element)
  }

  function onWheel(event: WheelEvent): void {
    state.userInput(performance.now(), event.deltaY < 0)
  }

  function onTouch(): void {
    state.userInput(performance.now())
  }

  function onKeydown(event: KeyboardEvent): void {
    if (UPWARD_KEYS.has(event.key)) state.userInput(performance.now())
    else if (DOWNWARD_KEYS.has(event.key)) state.userInput(performance.now(), false)
  }

  function onPointerdown(event: PointerEvent): void {
    const element = scroller.value
    // 捲軸不屬於內容區：按在捲動容器本身、且在 clientWidth 之外。
    if (!element || event.target !== element || event.offsetX < element.clientWidth) return
    scrollbarHeld = true
    state.userInput(performance.now())
    window.addEventListener('pointerup', releaseScrollbar, { once: true })
  }

  function releaseScrollbar(): void {
    scrollbarHeld = false
  }

  // 全部用 passive，不會延遲瀏覽器的捲動。
  const listeners = {
    scroll: onScroll,
    wheel: onWheel,
    touchstart: onTouch,
    touchmove: onTouch,
    keydown: onKeydown,
    pointerdown: onPointerdown,
  } as Record<string, (event: never) => void>

  watch(
    scroller,
    (element, _, onCleanup) => {
      if (!element) return
      for (const [type, listener] of Object.entries(listeners)) {
        element.addEventListener(type, listener as EventListener, { passive: true })
      }
      onCleanup(() => {
        for (const [type, listener] of Object.entries(listeners)) {
          element.removeEventListener(type, listener as EventListener)
        }
      })
    },
    { immediate: true },
  )

  onScopeDispose(() => {
    clearTimeout(timer)
    window.removeEventListener('pointerup', releaseScrollbar)
  })

  return { following, newLines, jumpToLatest, pause }
}
