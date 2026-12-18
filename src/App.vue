<script setup lang="ts">
import { computed, inject, onMounted, ref, useTemplateRef, watch } from 'vue'
import LogToolbar from '@/components/LogToolbar.vue'
import LogView from '@/components/LogView.vue'
import MetricsPanel from '@/components/MetricsPanel.vue'
import ShortcutHelp from '@/components/ShortcutHelp.vue'
import SourceBanner from '@/components/SourceBanner.vue'
import SourceControls from '@/components/SourceControls.vue'
import StrategyBar from '@/components/StrategyBar.vue'
import { useGeneratorSource } from '@/composables/useGeneratorSource'
import { useJumps } from '@/composables/useJumps'
import { useLineLink } from '@/composables/useLineLink'
import { useLogBuffer } from '@/composables/useLogBuffer'
import { useLogLines } from '@/composables/useLogLines'
import { useLogWriter } from '@/composables/useLogWriter'
import { useMetrics } from '@/composables/useMetrics'
import { useSectionRows } from '@/composables/useSectionRows'
import { useShortcuts } from '@/composables/useShortcuts'
import { createFilteredView, createFilterHub, useVisibleLines } from '@/composables/useVisibleLines'
import { formatCount } from '@/core/format'
import { normalizeParams, writeGeneratorParams } from '@/core/generatorParams'
import { errorCriteria, errorsOnly, writeCriteria } from '@/core/logFilter'
import { DEFAULT_CAP } from '@/core/logBuffer'
import { jumpStatus } from '@/core/seqSearch'
import type { ShortcutAction } from '@/core/shortcuts'
import {
  GUARD_LIMIT,
  hasNaiveStrategy,
  readGuardEnabled,
  readStrategies,
  writeStrategies,
  type StrategyName,
  type Strategies,
} from '@/strategies'
import { useFilterStore } from '@/stores/filter'
import { SSE_CONNECTION } from '@/sources/sseFactory'

/** 只有 `?source=sse` 時提供；否則是 null。 */
const sseConnection = inject(SSE_CONNECTION, null)
/** 資料來自伺服器：速率、種子、突發都由伺服器決定，產生器的設定不作用。 */
const fromSse = sseConnection !== null

const AUTOSTART_KEY = 'log-viewer:autostart'

const search = new URLSearchParams(location.search)
const strategies = readStrategies(search)
const guardEnabled = readGuardEnabled(search)
const guardActive = guardEnabled && hasNaiveStrategy(strategies)
/** rows=fixed 用固定列高（不量測、不能展開超長行），用來比較量測列高的成本。 */
const rowMode = search.get('rows') === 'fixed' ? 'fixed' : 'measure'

const cap = strategies.buffer === 'capped' ? DEFAULT_CAP : null
const log = strategies.reactivity === 'deep' ? useLogLines(cap) : useLogBuffer(cap)
const metrics = useMetrics(() => ({ lines: log.length, dropped: log.dropped }))

const writer = useLogWriter({
  store: log,
  write: strategies.write,
  guard: guardActive,
  onWrite: (count) => metrics.recordWrite(count),
  onGuardTrip: () => source.stop(),
})
const guardTripped = writer.guardTripped

const source = useGeneratorSource({
  onLines: writer.receive,
  onReset: () => {
    writer.reset()
    log.clear()
    sections.reset()
    metrics.resetRun()
  },
})
const { params, status, toggle, clear } = source

const filter = useFilterStore()
// 篩選結果與錯誤導覽共用同一個 worker，buffer 副本只存一份。parse 只在 filter=index 時作用。
const hub =
  strategies.parse === 'worker' && strategies.filter === 'index' ? createFilterHub(log) : undefined
const visible = useVisibleLines(log, () => filter.matcher, strategies.filter, {
  parse: strategies.parse,
  criteria: () => filter.criteria,
  hub,
})
// 列表看到的列：篩選結果加上區段的標題列。沒有區段時就是篩選結果本身。
const { rows, controls: sections } = useSectionRows({
  store: log,
  visible,
  filterActive: () => filter.active,
})

// 錯誤導覽一律用增量索引。直覺寫法每一批都要重新掃整個 buffer，而錯誤導覽不是要比較的部分。
// 有 worker 時也放在 worker 裡：換搜尋字不會在主執行緒重掃。
const errorMatcher = computed(() => errorsOnly(filter.matcher))
const errors = hub
  ? hub.open(() => errorCriteria(filter.criteria))
  : createFilteredView(log, () => errorMatcher.value)

const following = ref(true)
const logView = useTemplateRef('logView')
const toolbar = useTemplateRef('toolbar')

/** 瀏覽紀錄前後移動時，把篩選與產生器參數寫回網址，讓網址和畫面一致。hash 保留。 */
function syncQuery(): void {
  const url = new URL(location.href)
  writeCriteria(url.searchParams, filter.criteria)
  writeGeneratorParams(url.searchParams, normalizeParams(params.value))
  history.replaceState(history.state, '', url)
}

const { selection, notice, message, pick, jumpTo, cancel, clearPending, resolve, hasPending } =
  useLineLink({
    store: log,
    reveal: (seq) => logView.value?.revealSeq(seq) ?? false,
    ready: () => logView.value !== null,
    syncQuery,
  })

// 換篩選條件後：還在等的行交給行號連結處理（它可能就在這時捲過去）；
// 否則回到最新一行並恢復跟隨。worker 版本的結果是非同步的，條件改變的當下還是舊結果，
// 所以要等結果到了才做，見下面的 visible.revision。
let jumpWhenResultsArrive = false
watch(
  () => filter.criteria,
  () => {
    if (visible.revision !== undefined) {
      jumpWhenResultsArrive = true
      return
    }
    if (hasPending()) resolve()
    else logView.value?.jumpToLatest()
  },
  { flush: 'post' },
)

// 篩選結果每次改變（worker 回覆）都重新檢查還在等的行，並完成延後的回到最新一行。
// 「還在等」要在 resolve 之前判斷：resolve 找到行、捲過去之後就不再等了，這時不能再回到最新一行。
watch(
  () => visible.revision,
  () => {
    const waiting = hasPending()
    if (waiting) resolve()
    if (jumpWhenResultsArrive) {
      jumpWhenResultsArrive = false
      if (!waiting) logView.value?.jumpToLatest()
    }
  },
  { flush: 'post' },
)

const jumps = useJumps({
  errors,
  results: visible,
  hasQuery: () => filter.query !== '',
  selection: () => selection.value,
  jumpTo,
})
const errorStatus = computed(() => jumpStatus(errors, selection.value))
const resultStatus = computed(() => jumpStatus(visible, selection.value))

/** 目前已產生到第幾行（從 1 開始）；還沒有任何行時是 0。 */
const producedThrough = computed(() => {
  const last = log.length === 0 ? undefined : log.lines[log.length - 1]
  return last === undefined ? 0 : last.seq + 1
})

const helpOpen = ref(false)
useShortcuts(
  {
    focusSearch: () => toolbar.value?.focusSearch(),
    escape: () => toolbar.value?.leaveSearch(),
    nextResult: jumps.nextResult,
    previousResult: jumps.previousResult,
    nextError: jumps.nextError,
    previousError: jumps.previousError,
    latest: () => {
      clearPending()
      logView.value?.jumpToLatest()
    },
    help: () => {
      helpOpen.value = true
    },
  } satisfies Record<ShortcutAction, () => void>,
  () => helpOpen.value,
)

/**
 * 切換策略會重新載入頁面，讓每種策略都從乾淨的 heap 與元件樹開始量，
 * 而不是疊在前一種上面。原本在執行的串流會在重新載入後繼續。
 */
function changeStrategy(name: StrategyName, value: string): void {
  const url = new URL(location.href)
  writeStrategies(url.searchParams, { ...strategies, [name]: value } as Strategies)
  writeGeneratorParams(url.searchParams, normalizeParams(params.value))
  if (status.value === 'running') sessionStorage.setItem(AUTOSTART_KEY, '1')
  location.assign(url)
}

onMounted(() => {
  if (sessionStorage.getItem(AUTOSTART_KEY) !== null) {
    sessionStorage.removeItem(AUTOSTART_KEY)
    source.start()
  }
})
</script>

<template>
  <div class="app">
    <header class="topbar">
      <h1 class="title">vue-log-viewer</h1>
      <SourceControls
        v-model:params="params"
        :status="status"
        :show-generator="!fromSse"
        @toggle="toggle"
        @clear="clear"
      />
    </header>

    <div v-if="!guardEnabled" class="banner warning" data-test="guard-off">
      安全機制已關閉，僅供基準測試使用。
    </div>
    <div v-if="guardTripped" class="banner danger" role="alert" data-test="guard-stopped">
      已在 {{ formatCount(GUARD_LIMIT) }} 行時停止：目前有直覺寫法的策略，繼續執行可能讓分頁卡死。
    </div>
    <SourceBanner v-if="sseConnection" :status="sseConnection" />

    <div v-if="notice" class="notice" role="status" data-test="line-notice">
      <template v-if="notice.kind === 'waiting'">
        第 {{ formatCount(notice.line) }} 行還沒出現，目前已產生到第
        {{ formatCount(producedThrough) }} 行。
        <button type="button" class="link" data-test="line-cancel" @click="cancel">取消</button>
      </template>
      <template v-else-if="notice.kind === 'truncated'">
        第 {{ formatCount(notice.line) }} 行已被截斷，目前最早的是第
        {{ formatCount(notice.earliest) }} 行。
      </template>
      <template v-else>
        第 {{ formatCount(notice.line) }} 行被目前的篩選條件排除。
        <button type="button" class="link" data-test="line-clear-filter" @click="filter.reset">
          清除篩選
        </button>
      </template>
    </div>
    <p v-if="message" class="notice" role="status" data-test="line-message">{{ message }}</p>

    <StrategyBar :strategies="strategies" @change="changeStrategy" />

    <div class="body">
      <main class="content">
        <p v-if="status === 'idle'" class="empty">按「開始」產生 log。</p>
        <template v-else>
          <LogToolbar
            ref="toolbar"
            :shown="visible.length"
            :total="log.length"
            :following="following"
            :errors="errorStatus"
            :results="resultStatus"
            :sections="sections.count"
            @next-error="jumps.nextError"
            @previous-error="jumps.previousError"
            @next-result="jumps.nextResult"
            @previous-result="jumps.previousResult"
            @expand-all="sections.expandAll()"
            @collapse-all="sections.collapseAll()"
            @help="helpOpen = true"
          />
          <p v-if="log.dropped > 0" class="notice" data-test="dropped-notice">
            已截斷較早的 {{ formatCount(log.dropped) }} 行，只保留最近約
            {{ formatCount(cap?.keep ?? 0) }} 行。
          </p>
          <LogView
            ref="logView"
            v-model:following="following"
            :lines="rows"
            :render="strategies.render"
            :rows="rowMode"
            :query="filter.query"
            :selected="selection"
            @line-click="pick"
            @section-toggle="sections.toggle"
          />
        </template>
      </main>
      <MetricsPanel
        v-model:collapsed="metrics.collapsed.value"
        :metrics="metrics.snapshot.value"
        :rate="fromSse ? null : params.rate"
        :cap="cap?.keep ?? null"
      />
    </div>

    <ShortcutHelp v-model:open="helpOpen" />
  </div>
</template>

<style scoped>
.app {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  height: 48px;
  padding: 0 16px;
  background: var(--surface);
  border-bottom: 1px solid var(--border);
}

.title {
  flex-shrink: 0;
  margin: 0;
  white-space: nowrap;
  font-size: 16px;
  line-height: 24px;
  font-weight: 600;
}

.banner {
  padding: 10px 16px;
  border-bottom: 1px solid var(--border);
  border-left: 3px solid;
  background: var(--surface);
}

.banner.warning {
  border-left-color: var(--warning);
}

.banner.danger {
  border-left-color: var(--danger);
}

.body {
  flex: 1;
  display: flex;
  min-height: 0;
}

.content {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.notice {
  margin: 0;
  padding: 6px 16px;
  border-bottom: 1px solid var(--border);
  background: var(--surface);
  color: var(--text-muted);
  font-size: 12px;
  line-height: 16px;
}

.notice .link {
  margin-left: 8px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--accent);
  font: inherit;
  text-decoration: underline;
  cursor: pointer;
}

.empty {
  margin: auto;
  color: var(--text-muted);
}

/* 窄螢幕（手機直向）：頂部列換行，效能面板改到日誌下方，日誌仍保有可見高度。 */
@media (max-width: 719px) {
  .topbar {
    flex-wrap: wrap;
    height: auto;
    gap: 8px;
    padding: 8px 12px;
  }

  .body {
    flex-direction: column;
  }

  .content {
    min-height: 60vh;
  }
}
</style>
