<script setup lang="ts">
import { computed } from 'vue'
import { highlightSegments, truncateSegments, type AnsiStyle, type ParsedLine } from '@/core/ansi'
import { formatCount, formatTime } from '@/core/format'
import { LONG_LINE_LIMIT, type LogLine } from '@/core/logLine'

const LINK_TITLE = '複製這一行的連結（Shift 加點擊：選取範圍）'

const props = defineProps<{
  line: LogLine
  /** 這一行解析後的結果，由 LogView 從快取取得。 */
  parsed: ParsedLine
  /** 要高亮的關鍵字；空字串代表不高亮。 */
  query: string
  selected: boolean
  /** 允許展開超長行。只有 render=virtual 且 rows=measure 時才是 true。 */
  expandable: boolean
  expanded: boolean
}>()

const emit = defineEmits<{
  numberClick: [event: MouseEvent]
  toggle: []
}>()

/** 超長行而且允許展開：目前是截斷的或展開的，都要顯示按鈕。 */
const long = computed(() => props.expandable && props.parsed.length > LONG_LINE_LIMIT)

const parts = computed(() =>
  highlightSegments(
    long.value && !props.expanded
      ? truncateSegments(props.parsed.segments, LONG_LINE_LIMIT)
      : props.parsed.segments,
    props.query,
  ),
)

/** 片段的樣式以 class 表示，不產生內嵌樣式。 */
function classesOf(style: AnsiStyle): string[] {
  const classes: string[] = []
  if (style.fg !== null) classes.push(`ansi-${style.fg}`)
  if (style.bg !== null) classes.push(`ansi-bg-${style.bg}`)
  if (style.bold) classes.push('ansi-bold')
  return classes
}
</script>

<template>
  <div class="row" :class="{ error: line.level === 'ERROR', selected, expanded }">
    <button
      type="button"
      class="line-number"
      :title="LINK_TITLE"
      @click="emit('numberClick', $event)"
    >
      {{ formatCount(line.seq + 1) }}
    </button>
    <span class="time">{{ formatTime(line.ts) }}</span>
    <span class="level" :class="line.level.toLowerCase()">{{ line.level }}</span>
    <span class="message"
      ><template v-for="(part, i) in parts" :key="i"
        ><mark v-if="part.match" :class="classesOf(part)">{{ part.text }}</mark
        ><span v-else :class="classesOf(part)">{{ part.text }}</span></template
      ></span
    >
    <button
      v-if="long"
      type="button"
      class="expand"
      data-test="expand-line"
      @click="emit('toggle')"
    >
      {{ expanded ? '收合' : `展開（共 ${formatCount(parsed.length)} 字元）` }}
    </button>
  </div>
</template>

<style scoped>
.row {
  display: grid;
  grid-template-columns: 72px 104px 64px minmax(0, 1fr) auto;
  column-gap: 12px;
  height: var(--row-height);
  padding: 0 16px 0 0;
  border-left: 2px solid transparent;
  font: 400 12.5px/20px var(--font-mono);
  color: var(--text-log);
  white-space: pre;
}

/* 展開的行會換行，列高不再是一行。高度由 virtualizer 量測。 */
.row.expanded {
  height: auto;
  min-height: var(--row-height);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.row.error {
  background: rgba(226, 117, 129, 0.07);
  border-left-color: var(--danger);
}

.row.selected {
  background: rgba(127, 207, 180, 0.12);
  border-left-color: var(--accent);
}

.line-number {
  text-align: right;
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
}

/* 行號可以點：複製連結、選取範圍。 */
button.line-number {
  padding: 0;
  border: 0;
  background: none;
  font: inherit;
  cursor: pointer;
}

button.line-number:hover {
  color: var(--text);
  text-decoration: underline;
}

.time {
  color: var(--text-muted);
}

.message {
  overflow: hidden;
  text-overflow: ellipsis;
}

.expand {
  align-self: start;
  height: var(--row-height);
  padding: 0 4px;
  border: 0;
  background: none;
  color: var(--accent);
  font: 500 11px/20px var(--font-ui);
  white-space: nowrap;
  cursor: pointer;
}

.expand:hover {
  text-decoration: underline;
}

mark {
  border-radius: 2px;
  background: var(--match);
  color: inherit;
}

.level {
  font: 500 11px/20px var(--font-mono);
  color: var(--text-muted);
}

.level.error {
  color: var(--danger);
  font-weight: 700;
}

.level.warn {
  color: var(--warning);
}

.level.debug {
  color: var(--text-subtle);
}

/* ANSI 色碼：前景 30 到 37、90 到 97，背景 40 到 47、100 到 107。 */
.ansi-30 {
  color: var(--ansi-black);
}
.ansi-31 {
  color: var(--ansi-red);
}
.ansi-32 {
  color: var(--ansi-green);
}
.ansi-33 {
  color: var(--ansi-yellow);
}
.ansi-34 {
  color: var(--ansi-blue);
}
.ansi-35 {
  color: var(--ansi-magenta);
}
.ansi-36 {
  color: var(--ansi-cyan);
}
.ansi-37 {
  color: var(--ansi-white);
}
.ansi-90 {
  color: var(--ansi-bright-black);
}
.ansi-91 {
  color: var(--ansi-bright-red);
}
.ansi-92 {
  color: var(--ansi-bright-green);
}
.ansi-93 {
  color: var(--ansi-bright-yellow);
}
.ansi-94 {
  color: var(--ansi-bright-blue);
}
.ansi-95 {
  color: var(--ansi-bright-magenta);
}
.ansi-96 {
  color: var(--ansi-bright-cyan);
}
.ansi-97 {
  color: var(--ansi-bright-white);
}
.ansi-bg-40 {
  background: color-mix(in srgb, var(--ansi-black) 35%, transparent);
}
.ansi-bg-41 {
  background: color-mix(in srgb, var(--ansi-red) 35%, transparent);
}
.ansi-bg-42 {
  background: color-mix(in srgb, var(--ansi-green) 35%, transparent);
}
.ansi-bg-43 {
  background: color-mix(in srgb, var(--ansi-yellow) 35%, transparent);
}
.ansi-bg-44 {
  background: color-mix(in srgb, var(--ansi-blue) 35%, transparent);
}
.ansi-bg-45 {
  background: color-mix(in srgb, var(--ansi-magenta) 35%, transparent);
}
.ansi-bg-46 {
  background: color-mix(in srgb, var(--ansi-cyan) 35%, transparent);
}
.ansi-bg-47 {
  background: color-mix(in srgb, var(--ansi-white) 35%, transparent);
}
.ansi-bg-100 {
  background: color-mix(in srgb, var(--ansi-bright-black) 35%, transparent);
}
.ansi-bg-101 {
  background: color-mix(in srgb, var(--ansi-bright-red) 35%, transparent);
}
.ansi-bg-102 {
  background: color-mix(in srgb, var(--ansi-bright-green) 35%, transparent);
}
.ansi-bg-103 {
  background: color-mix(in srgb, var(--ansi-bright-yellow) 35%, transparent);
}
.ansi-bg-104 {
  background: color-mix(in srgb, var(--ansi-bright-blue) 35%, transparent);
}
.ansi-bg-105 {
  background: color-mix(in srgb, var(--ansi-bright-magenta) 35%, transparent);
}
.ansi-bg-106 {
  background: color-mix(in srgb, var(--ansi-bright-cyan) 35%, transparent);
}
.ansi-bg-107 {
  background: color-mix(in srgb, var(--ansi-bright-white) 35%, transparent);
}
.ansi-bold {
  font-weight: 700;
}
</style>
