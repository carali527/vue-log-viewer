<script setup lang="ts">
import { computed } from 'vue'
import type { GeneratorParams } from '@/core/generatorParams'
import { SLIDER_STEPS, rateToSlider, sliderToRate } from '@/core/rateScale'
import type { SourceStatus } from '@/composables/useGeneratorSource'

const params = defineModel<GeneratorParams>('params', { required: true })

const props = withDefaults(defineProps<{ status: SourceStatus; showGenerator?: boolean }>(), {
  showGenerator: true,
})
const emit = defineEmits<{ toggle: []; clear: [] }>()

const toggleLabel = computed(() =>
  props.status === 'running' ? '暫停' : props.status === 'paused' ? '繼續' : '開始',
)

const sliderPosition = computed(() => rateToSlider(params.value.rate))
const rateLabel = computed(() => params.value.rate.toLocaleString('en-US'))

function onRateInput(event: Event): void {
  params.value.rate = sliderToRate(Number((event.target as HTMLInputElement).value))
}

function onSeedChange(event: Event): void {
  const input = event.target as HTMLInputElement
  const seed = Number.parseInt(input.value, 10)
  if (Number.isFinite(seed) && seed >= 0) params.value.seed = seed
  input.value = String(params.value.seed)
}

/** 0 代表不分區段；其他值由 normalizeParams 限制在可用的範圍內。 */
function onSectionLinesChange(event: Event): void {
  const input = event.target as HTMLInputElement
  const lines = Number.parseInt(input.value, 10)
  if (Number.isFinite(lines) && lines >= 0) params.value.sectionLines = lines
  input.value = String(params.value.sectionLines)
}
</script>

<template>
  <div class="controls">
    <button type="button" class="button primary" data-test="toggle" @click="emit('toggle')">
      {{ toggleLabel }}
    </button>
    <button
      type="button"
      class="button secondary"
      data-test="clear"
      :disabled="status === 'idle'"
      @click="emit('clear')"
    >
      清除
    </button>

    <template v-if="showGenerator">
      <label class="field rate">
        <span class="label">速度</span>
        <input
          type="range"
          min="0"
          :max="SLIDER_STEPS"
          :value="sliderPosition"
          :aria-valuetext="`每秒 ${rateLabel} 行`"
          data-test="rate"
          @input="onRateInput"
        />
        <output class="value">{{ rateLabel }}<span class="unit"> 行/秒</span></output>
      </label>

      <label class="field">
        <span class="label">種子</span>
        <input
          class="seed"
          type="number"
          min="0"
          step="1"
          inputmode="numeric"
          :value="params.seed"
          data-test="seed"
          @change="onSeedChange"
        />
      </label>

      <label class="field switch">
        <span class="label">突發</span>
        <input v-model="params.burst" type="checkbox" role="switch" data-test="burst" />
      </label>

      <label class="field">
        <span class="label">區段</span>
        <input
          class="seed"
          type="number"
          min="0"
          step="10"
          inputmode="numeric"
          title="每個區段的行數（0 代表不分區段）"
          :value="params.sectionLines"
          data-test="section-lines"
          @change="onSectionLinesChange"
        />
      </label>
    </template>
    <span v-else class="note" data-test="server-controlled">速率、種子與突發由伺服器決定</span>
  </div>
</template>

<style scoped>
.controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
}

.button {
  height: 28px;
  padding: 0 12px;
  white-space: nowrap;
  border-radius: 6px;
  border: 1px solid var(--border-strong);
  cursor: pointer;
}

.button:disabled {
  cursor: default;
  opacity: 0.5;
}

.primary {
  min-width: 76px;
  background: var(--text);
  border-color: var(--text);
  color: var(--bg);
  font-weight: 600;
}

.secondary {
  background: var(--surface-raised);
}

.secondary:not(:disabled):hover {
  border-color: var(--text-subtle);
}

.field {
  display: flex;
  align-items: center;
  gap: 8px;
}

.label {
  color: var(--text-muted);
  white-space: nowrap;
}

.rate input {
  width: 160px;
  accent-color: var(--text);
}

.value {
  min-width: 112px;
  font: 400 12.5px/20px var(--font-mono);
  font-variant-numeric: tabular-nums;
}

.unit {
  color: var(--text-subtle);
}

.note {
  color: var(--text-subtle);
  font-size: 12px;
}

.seed {
  width: 72px;
  height: 28px;
  padding: 0 8px;
  border-radius: 6px;
  border: 1px solid var(--border-strong);
  background: var(--input);
  font: 400 12.5px/20px var(--font-mono);
}

.switch input {
  appearance: none;
  position: relative;
  width: 28px;
  height: 16px;
  margin: 0;
  border-radius: 8px;
  background: var(--border-strong);
  cursor: pointer;
}

.switch input::after {
  content: '';
  position: absolute;
  top: 2px;
  left: 2px;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: var(--text-muted);
  transition: transform 120ms ease;
}

.switch input:checked {
  background: var(--text-muted);
}

.switch input:checked::after {
  background: var(--bg);
  transform: translateX(12px);
}
</style>
