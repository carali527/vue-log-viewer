<script setup lang="ts">
import { computed } from 'vue'
import { formatCount } from '@/core/format'
import type { MetricsSnapshot } from '@/metrics/collector'

const props = defineProps<{
  metrics: MetricsSnapshot | null
  /** null 時表示速率由伺服器決定，不顯示設定值。 */
  rate: number | null
  cap: number | null
}>()

const collapsed = defineModel<boolean>('collapsed', { default: false })

const FRAME_BUDGET_MS = 1000 / 60
// 60 Hz 螢幕上 rAF 的間隔會在 16.7 ms 附近抖動（17.5 ms 很常見）。
// 超過 20 ms 才算超出預算：比 16.7 ms 寬，吸收 rAF 的正常抖動；但還不到錯過一次 vsync（約 33 ms）。
const OVER_BUDGET_MS = 20
const SPARK_WIDTH = 248
const SPARK_HEIGHT = 32
// 超過這個值的幀時間畫在最上緣。
const SPARK_MAX_MS = 50

const ms = (value: number) => (value >= 100 ? value.toFixed(0) : value.toFixed(1))

const sparkline = computed(() => {
  const frames = props.metrics?.recentFrames ?? []
  if (frames.length < 2) return ''
  const step = SPARK_WIDTH / (frames.length - 1)
  return frames
    .map((value, i) => {
      const y = SPARK_HEIGHT - (Math.min(value, SPARK_MAX_MS) / SPARK_MAX_MS) * SPARK_HEIGHT
      return `${(i * step).toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')
})

const budgetY = SPARK_HEIGHT - (FRAME_BUDGET_MS / SPARK_MAX_MS) * SPARK_HEIGHT

const health = computed(() => {
  const p95 = props.metrics?.frameP95Last10s
  if (p95 === null || p95 === undefined) return null
  return p95 <= OVER_BUDGET_MS
    ? { ok: true, text: '在每幀預算內' }
    : { ok: false, text: '超出每幀預算' }
})
</script>

<template>
  <aside class="panel" :class="{ collapsed }" aria-labelledby="metrics-heading">
    <header class="panel-header">
      <h2 id="metrics-heading" class="title">效能指標</h2>
      <button
        type="button"
        class="collapse"
        :aria-expanded="!collapsed"
        aria-controls="metrics-body"
        data-test="metrics-toggle"
        @click="collapsed = !collapsed"
      >
        {{ collapsed ? '顯示' : '隱藏' }}
      </button>
    </header>

    <div v-if="!collapsed && metrics" id="metrics-body" class="body" data-test="metrics">
      <div class="metric wide">
        <div class="label">每秒寫入行數</div>
        <div class="value large">{{ formatCount(Math.round(metrics.linesPerSecond)) }}</div>
        <div class="note">
          {{ rate === null ? '速率由伺服器決定' : `設定 ${formatCount(rate)} 行/秒` }}
        </div>
      </div>

      <div class="metric">
        <div class="label">buffer 行數</div>
        <div class="value">{{ formatCount(metrics.bufferLines) }}</div>
        <div class="note">{{ cap === null ? '不設上限' : `上限約 ${formatCount(cap)}` }}</div>
      </div>
      <div class="metric">
        <div class="label">已截斷行數</div>
        <div class="value">{{ formatCount(metrics.droppedLines) }}</div>
        <div class="note">最舊保留第 {{ formatCount(metrics.droppedLines + 1) }} 行</div>
      </div>

      <div class="metric wide">
        <div class="label">每幀耗時</div>
        <div v-if="metrics.frame" class="frame-values">
          <span>
            <span class="key">p50</span>
            <span class="value" :class="{ warning: metrics.frame.p50 > OVER_BUDGET_MS }"
              >{{ ms(metrics.frame.p50) }}<span class="unit"> ms</span></span
            >
          </span>
          <span>
            <span class="key">p95</span>
            <span class="value" :class="{ warning: metrics.frame.p95 > OVER_BUDGET_MS }"
              >{{ ms(metrics.frame.p95) }}<span class="unit"> ms</span></span
            >
          </span>
        </div>
        <div v-else class="value muted">尚無資料</div>
        <svg
          class="sparkline"
          :viewBox="`0 0 ${SPARK_WIDTH} ${SPARK_HEIGHT}`"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <line class="budget" x1="0" :x2="SPARK_WIDTH" :y1="budgetY" :y2="budgetY" />
          <polyline class="line" :points="sparkline" />
        </svg>
        <div class="note">預算 16.7 ms · 超過 20 ms 視為超出預算 · 最近 5 秒</div>
      </div>

      <div class="metric">
        <div class="label">Long task</div>
        <template v-if="metrics.longTasks">
          <div class="value">{{ formatCount(metrics.longTasks.count) }}</div>
          <div class="note">{{ formatCount(Math.round(metrics.longTasks.totalMs)) }} ms 合計</div>
        </template>
        <template v-else>
          <div class="value muted">不支援</div>
          <div class="note">僅 Chromium</div>
        </template>
      </div>
      <div class="metric">
        <div class="label">JS heap</div>
        <template v-if="metrics.heapBytes !== null">
          <div class="value">
            {{ (metrics.heapBytes / 1_048_576).toFixed(1) }}<span class="unit"> MB</span>
          </div>
          <div class="note">使用中</div>
        </template>
        <template v-else>
          <div class="value muted">不支援</div>
          <div class="note">僅 Chromium</div>
        </template>
      </div>

      <div class="metric wide">
        <div class="label">DOM 節點數</div>
        <div class="value">{{ formatCount(metrics.domNodes) }}</div>
      </div>

      <div v-if="health" class="health wide" data-test="health">
        <span class="dot" :class="{ ok: health.ok }" aria-hidden="true"></span>
        {{ health.text }}
        <div class="note">依最近 10 秒的 p95</div>
      </div>
    </div>
  </aside>
</template>

<style scoped>
.panel {
  width: 280px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  background: var(--surface);
  border-left: 1px solid var(--border);
  overflow: auto;
}

/* 收合時要容得下「效能指標」標題（4 個字）與「顯示」按鈕，否則標題與按鈕會換行。 */
.panel.collapsed {
  width: 136px;
}

.panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  height: 40px;
  padding: 0 12px 0 16px;
  border-bottom: 1px solid var(--border);
}

.title {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
}

.collapse {
  flex-shrink: 0;
  white-space: nowrap;
  height: 24px;
  padding: 0 8px;
  border: 1px solid var(--border-strong);
  border-radius: 6px;
  background: var(--surface-raised);
  font-size: 12px;
  cursor: pointer;
}

.body {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  padding: 12px;
}

.metric,
.health {
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--bg);
  min-width: 0;
}

.wide {
  grid-column: 1 / -1;
}

.label {
  font-size: 12px;
  line-height: 16px;
  color: var(--text-muted);
}

.value {
  font: 500 16px/22px var(--font-mono);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.value.large {
  font-size: 24px;
  line-height: 28px;
}

.value.muted {
  font: 500 13px/22px var(--font-ui);
  color: var(--text-subtle);
}

.value.warning {
  color: var(--warning);
}

.unit,
.key {
  color: var(--text-subtle);
  font-size: 12px;
}

.key {
  margin-right: 6px;
  font-family: var(--font-mono);
}

.frame-values {
  display: flex;
  gap: 16px;
}

.note {
  font-size: 12px;
  line-height: 16px;
  font-weight: 400;
  color: var(--text-subtle);
}

.sparkline {
  display: block;
  width: 100%;
  height: 32px;
  margin: 6px 0 4px;
}

.sparkline .line {
  fill: none;
  stroke: var(--text-muted);
  stroke-width: 1;
  vector-effect: non-scaling-stroke;
}

.sparkline .budget {
  stroke: var(--border-strong);
  stroke-dasharray: 3 3;
  vector-effect: non-scaling-stroke;
}

.health {
  font-weight: 500;
}

/* 窄螢幕時面板改為全寬，接在日誌下方，不再佔掉橫向空間。 */
@media (max-width: 719px) {
  .panel,
  .panel.collapsed {
    width: 100%;
    border-left: none;
    border-top: 1px solid var(--border);
    max-height: 40vh;
  }
}

.dot {
  display: inline-block;
  width: 7px;
  height: 7px;
  margin-right: 6px;
  border-radius: 50%;
  background: var(--warning);
  vertical-align: 1px;
}

.dot.ok {
  background: var(--accent);
}
</style>
