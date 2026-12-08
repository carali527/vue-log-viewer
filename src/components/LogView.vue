<script setup lang="ts">
import {
  computed,
  nextTick,
  reactive,
  useTemplateRef,
  watch,
  type ComponentPublicInstance,
} from 'vue'
import { useVirtualizer } from '@tanstack/vue-virtual'
import LogRow from '@/components/LogRow.vue'
import SectionRow from '@/components/SectionRow.vue'
import { useFollow } from '@/composables/useFollow'
import type { VisibleRows } from '@/composables/useSectionRows'
import type { ParsedLine } from '@/core/ansi'
import { formatCount } from '@/core/format'
import type { LogLine } from '@/core/logLine'
import { indexOfSeq } from '@/core/seqSearch'
import type { SeqRange } from '@/core/lineRange'
import { ParsedLineCache } from '@/core/parseCache'
import { isSectionHeader, type SectionHeader, type VisibleRow } from '@/core/sectionRows'
import type { Strategies } from '@/strategies'

/** 和 main.css 的 --row-height 一致。列的預設高度。 */
const ROW_HEIGHT = 20

/** 解析結果的快取上限。畫面上只有幾十列，這個數字讓剛捲過的列大多還在。 */
const PARSE_CACHE_SIZE = 2000

const props = withDefaults(
  defineProps<{
    /** 要顯示的列：篩選後的行，加上區段的標題列。讀取 `length` 會建立響應式依賴。 */
    lines: VisibleRows
    render: Strategies['render']
    /**
     * fixed：列高固定，不量測，超長行只靠省略號。
     * measure：每一列都量高度，超長行可以展開。只在 render=virtual 時有效。
     */
    rows?: 'fixed' | 'measure'
    /** 要高亮的關鍵字；空字串代表不高亮。 */
    query: string
    /** 選取的行（seq，含頭尾）。null 代表沒有選取。 */
    selected?: SeqRange | null
  }>(),
  { rows: 'measure', selected: null },
)

const emit = defineEmits<{
  /** 點了行號。`extend` 為 true 代表按著 Shift。 */
  lineClick: [seq: number, extend: boolean]
  /** 點了區段的標題列：展開或收合它。 */
  sectionToggle: [seq: number]
}>()

/** 是否正在跟隨最新一行。只由這個元件寫入，給外層顯示狀態用。 */
const following = defineModel<boolean>('following', { default: true })

const scroller = useTemplateRef<HTMLElement>('scroller')

/** 只有 virtual 且 measure 時才量列高、才能展開。 */
const expandable = computed(() => props.render === 'virtual' && props.rows === 'measure')

// 只定義一次。如果在選項的 computed 裡建立，每次重算都是新的函式，
// virtualizer 會當成設定改變了。
const getScrollElement = () => scroller.value
const estimateSize = () => ROW_HEIGHT
const getItemKey = (index: number) => {
  const row = rowAt(index)
  return row === undefined ? index : keyOf(row)
}

/**
 * 量一列的高度。ResizeObserver 有給尺寸時用它，否則讀 offsetHeight（和 virtualizer 的預設一樣）。
 * 量不到（例如測試環境沒有版面，高度是 0）時用預設高度，
 * 否則 virtualizer 會以為所有列都是 0 高，把整份列表都算進可見範圍。
 */
function measureElement(element: Element, entry: ResizeObserverEntry | undefined): number {
  const box = entry?.borderBoxSize?.[0]
  const height = box !== undefined ? box.blockSize : (element as HTMLElement).offsetHeight
  return height > 0 ? Math.round(height) : ROW_HEIGHT
}

// 行數變動時 virtualizer 會對每一列呼叫 getItemKey，30 萬行就是 30 萬次。
// 那個迴圈裡不能讀響應式的值（連 props.lines 也是，每次讀取都要追蹤依賴），
// 所以讀 length 時把目前的 lines 記在一般變數裡，之後的 at() 都從這裡讀。
let current = props.lines
const count = computed(() => {
  current = props.lines
  return current.length
})
const rowAt = (index: number): VisibleRow | undefined => current.at(index)

/** 列的鍵：一般行用 seq；標題列用 -1 - seq（seq 不會是負數，兩者不會重複）。 */
function keyOf(row: VisibleRow): number {
  return isSectionHeader(row) ? -1 - row.seq : row.seq
}

const virtualizer = useVirtualizer(
  computed(() => ({
    enabled: props.render === 'virtual',
    count: count.value,
    getScrollElement,
    estimateSize,
    getItemKey,
    measureElement,
    overscan: 20,
  })),
)

/** 虛擬列表裡的一列，帶著它的位置。標題列與一般行分開，模板才能判斷型別。 */
type ListItem =
  | {
      readonly kind: 'section'
      readonly key: number
      readonly index: number
      readonly start: number
      readonly header: SectionHeader
    }
  | {
      readonly kind: 'line'
      readonly key: number
      readonly index: number
      readonly start: number
      readonly line: LogLine
    }

/** 只有看得到的列，加上 overscan。 */
const virtualRows = computed(() => {
  void count.value
  const items: ListItem[] = []
  for (const item of virtualizer.value.getVirtualItems()) {
    const row = rowAt(item.index)
    if (row === undefined) continue
    const key = item.key as number
    if (isSectionHeader(row)) {
      items.push({ kind: 'section', key, index: item.index, start: item.start, header: row })
    } else {
      items.push({ kind: 'line', key, index: item.index, start: item.start, line: row })
    }
  }
  return items
})

const totalHeight = computed(() => virtualizer.value.getTotalSize())

/** render=all 用：每一列都要渲染，所以整份列出。只在這個模式下計算。 */
const allRows = computed(() => {
  if (props.render !== 'all') return []
  const rows: VisibleRow[] = []
  for (let i = 0; i < count.value; i++) rows.push(rowAt(i) as VisibleRow)
  return rows
})

// 解析只在列被渲染時做，結果以 seq 快取。
const parsedCache = new ParsedLineCache(PARSE_CACHE_SIZE)
function parsedOf(line: LogLine): ParsedLine {
  return parsedCache.get(line.seq, line.text)
}

/** 展開中的超長行（以 seq 記）。畫面清空時一起清空。 */
const expanded = reactive(new Set<number>())
watch(count, (value) => {
  if (value === 0) expanded.clear()
})

/** 列掛載或換新時量一次；之後的高度變化由 ResizeObserver 通知。 */
function measureRow(instance: Element | ComponentPublicInstance | null): void {
  if (!expandable.value || instance === null) return
  const element = instance instanceof Element ? instance : instance.$el
  if (element instanceof Element) virtualizer.value.measureElement(element)
}

function toggleExpand(seq: number, index: number): void {
  if (expanded.has(seq)) expanded.delete(seq)
  else expanded.add(seq)
  // 列高會變。ResizeObserver 會通知，這裡在畫面更新後主動量一次，不必等它。
  void nextTick(() => {
    const element = scroller.value?.querySelector(`[data-index="${index}"]`)
    if (element) virtualizer.value.measureElement(element)
  })
}

const follow = useFollow({
  scroller,
  count: () => count.value,
  seqAt: (index) => {
    // 捲動事件可能發生在寫入之後、重新渲染之前：先讓行數跟上。
    void count.value
    return rowAt(index)?.seq
  },
  // 列高不一定相同（展開的列比較高），位置要問 virtualizer。
  rowTop: (index) =>
    props.render === 'virtual'
      ? (virtualizer.value.getOffsetForIndex(index, 'start')?.[0] ?? index * ROW_HEIGHT)
      : index * ROW_HEIGHT,
  rowAtOffset: (offset) =>
    props.render === 'virtual'
      ? (virtualizer.value.getVirtualItemForOffset(offset)?.index ??
        Math.floor(offset / ROW_HEIGHT))
      : Math.floor(offset / ROW_HEIGHT),
  rowHeight: ROW_HEIGHT,
})

watch(follow.following, (value) => (following.value = value), { immediate: true })

function isSelected(seq: number): boolean {
  const range = props.selected
  return range !== null && seq >= range.from && seq <= range.to
}

function onLineNumber(event: MouseEvent, seq: number): void {
  emit('lineClick', seq, event.shiftKey)
}

/** 捲到第 `index` 列，並放在畫面中央。 */
function scrollToIndex(index: number): void {
  if (props.render === 'virtual') {
    virtualizer.value.scrollToIndex(index, { align: 'center' })
    return
  }
  const element = scroller.value
  if (element) {
    element.scrollTop = Math.max(0, index * ROW_HEIGHT - (element.clientHeight - ROW_HEIGHT) / 2)
  }
}

/**
 * 捲到 seq 那一行並放在中央，同時暫停自動捲動。這一行在篩選後看不到時回傳 false。
 * 暫停要放在捲動之後：錨點記在目標上，之後的重新渲染才不會把位置拉回原處。
 */
function revealSeq(seq: number): boolean {
  // 目標在收合的區段裡：先展開它，才有列可以捲過去。
  props.lines.expandSeq?.(seq)
  const index = indexOfSeq(props.lines, seq)
  if (index === null) return false
  if (props.render === 'virtual') {
    // 展開後列數變了，virtualizer 要先知道，捲動才會算對位置（選項在下一次渲染才套用）。
    virtualizer.value.setOptions({ ...virtualizer.value.options, count: count.value })
  }
  scrollToIndex(index)
  follow.pause()
  return true
}

defineExpose({ jumpToLatest: follow.jumpToLatest, revealSeq })
</script>

<template>
  <div class="log-view">
    <div class="header" aria-hidden="true">
      <span class="line-number">行號</span>
      <span class="time">時間</span>
      <span class="level">等級</span>
      <span class="message">訊息</span>
    </div>
    <div
      ref="scroller"
      class="scroller"
      role="log"
      aria-label="log 內容"
      tabindex="0"
      data-test="log-scroller"
    >
      <!-- render=virtual：只有看得到的列存在；每列用 inline transform 定位，
           不會為每個位置產生 CSS class。 -->
      <div v-if="render === 'virtual'" class="spacer" :style="{ height: `${totalHeight}px` }">
        <template v-for="item in virtualRows" :key="item.key">
          <SectionRow
            v-if="item.kind === 'section'"
            :ref="measureRow"
            class="positioned"
            :data-index="item.index"
            :header="item.header"
            :style="{ transform: `translateY(${item.start}px)` }"
            @toggle="emit('sectionToggle', item.header.seq)"
          />
          <LogRow
            v-else
            :ref="measureRow"
            class="positioned"
            :data-index="item.index"
            :line="item.line"
            :parsed="parsedOf(item.line)"
            :query="query"
            :selected="isSelected(item.line.seq)"
            :expandable="expandable"
            :expanded="expanded.has(item.line.seq)"
            :style="{ transform: `translateY(${item.start}px)` }"
            data-test="log-row"
            @number-click="onLineNumber($event, item.line.seq)"
            @toggle="toggleExpand(item.line.seq, item.index)"
          />
        </template>
      </div>
      <!-- render=all：每一列都是一個 DOM 列。 -->
      <template v-else>
        <template v-for="row in allRows" :key="keyOf(row)">
          <SectionRow
            v-if="isSectionHeader(row)"
            :header="row"
            @toggle="emit('sectionToggle', row.seq)"
          />
          <LogRow
            v-else
            :line="row"
            :parsed="parsedOf(row)"
            :query="query"
            :selected="isSelected(row.seq)"
            :expandable="false"
            :expanded="false"
            data-test="log-row"
            @number-click="onLineNumber($event, row.seq)"
          />
        </template>
      </template>
    </div>
    <button
      v-if="!follow.following.value"
      type="button"
      class="jump"
      data-test="jump-to-latest"
      @click="follow.jumpToLatest"
    >
      回到最新<span class="count"> · {{ formatCount(follow.newLines.value) }} 行新內容</span>
    </button>
  </div>
</template>

<style scoped>
.log-view {
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--bg);
}

.header {
  display: grid;
  grid-template-columns: 72px 104px 64px minmax(0, 1fr) auto;
  column-gap: 12px;
  height: 24px;
  align-items: center;
  padding: 0 16px 0 0;
  border-bottom: 1px solid var(--border);
  color: var(--text-subtle);
  font: 600 11px/16px var(--font-ui);
  letter-spacing: 0.08em;
}

.header .line-number {
  text-align: right;
}

.scroller {
  flex: 1;
  min-height: 0;
  overflow: auto;
  /* 截斷時由程式補償捲動位置，不讓瀏覽器的捲動錨定再調一次。 */
  overflow-anchor: none;
}

.jump {
  position: absolute;
  right: 16px;
  bottom: 16px;
  display: flex;
  align-items: center;
  height: 32px;
  padding: 0 14px;
  border: 1px solid var(--border-strong);
  border-radius: 16px;
  background: var(--surface-raised);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4);
  color: var(--text);
  font: 600 12px/16px var(--font-ui);
  cursor: pointer;
}

.jump .count {
  color: var(--text-muted);
  font: 500 12.5px/16px var(--font-mono);
}

.spacer {
  position: relative;
  width: 100%;
}

/* 列的樣式在 LogRow 與 SectionRow。這裡只負責定位：列是絕對定位，位置由 inline transform 決定。 */
.positioned {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
}
</style>
