<script setup lang="ts">
import { computed } from 'vue'
import {
  STRATEGY_DEFINITIONS,
  STRATEGY_NAMES,
  isImplemented,
  isNaive,
  naiveStrategies,
  type StrategyName,
  type Strategies,
} from '@/strategies'

const props = defineProps<{ strategies: Strategies }>()
const emit = defineEmits<{ change: [name: StrategyName, value: string] }>()

const summary = computed(() => {
  const count = naiveStrategies(props.strategies).length
  return count === 0 ? '全部已優化' : `${count} 項直覺寫法`
})

const groups = computed(() =>
  STRATEGY_NAMES.map((name) => {
    const definition = STRATEGY_DEFINITIONS[name]
    const implemented = definition.options.filter((option) => isImplemented(name, option))
    return {
      name,
      label: definition.label,
      notImplemented: implemented.length < definition.options.length,
      options: definition.options.map((option) => ({
        value: option,
        selected: props.strategies[name] === option,
        naive: isNaive(name, option),
        disabled: !isImplemented(name, option),
      })),
    }
  }),
)
</script>

<template>
  <section class="strategy-bar" aria-labelledby="strategy-heading">
    <h2 id="strategy-heading" class="heading">
      執行策略 <span class="summary" data-test="strategy-summary">{{ summary }}</span>
    </h2>
    <div class="groups">
      <div v-for="group in groups" :key="group.name" class="group">
        <span :id="`strategy-${group.name}`" class="group-label">
          {{ group.label }}
          <span v-if="group.notImplemented" class="note">· 尚未實作</span>
        </span>
        <div class="toggle" role="radiogroup" :aria-labelledby="`strategy-${group.name}`">
          <button
            v-for="option in group.options"
            :key="option.value"
            type="button"
            role="radio"
            class="segment"
            :class="{ selected: option.selected, naive: option.naive }"
            :aria-checked="option.selected"
            :disabled="option.disabled"
            :title="option.disabled ? '尚未實作' : undefined"
            :data-test="`strategy-${group.name}-${option.value}`"
            @click="!option.selected && emit('change', group.name, option.value)"
          >
            {{ option.value }}
          </button>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.strategy-bar {
  padding: 8px 16px 10px;
  background: var(--surface);
  border-bottom: 1px solid var(--border);
}

.heading {
  margin: 0 0 6px;
  font: 600 11px/16px var(--font-ui);
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--text-muted);
}

.summary {
  margin-left: 8px;
  letter-spacing: 0;
  text-transform: none;
  font-weight: 500;
  color: var(--text);
}

.groups {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 12px;
}

.group {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.group-label {
  font-size: 12px;
  line-height: 16px;
  color: var(--text-muted);
}

.note {
  color: var(--text-subtle);
}

.group-label {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.toggle {
  display: grid;
  grid-template-columns: 1fr 1fr;
  padding: 2px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--input);
}

.segment {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  height: 22px;
  border: 1px solid transparent;
  border-radius: 4px;
  background: none;
  color: var(--text-subtle);
  font: 400 12px/20px var(--font-mono);
  cursor: pointer;
}

.segment:not(:disabled, .selected):hover {
  color: var(--text);
}

.segment.selected {
  background: var(--surface-raised);
  border-color: var(--border-strong);
  color: var(--text);
  cursor: default;
}

.segment.selected.naive {
  color: var(--warning);
}

.segment:disabled {
  cursor: not-allowed;
  opacity: 0.45;
}

@media (max-width: 1279px) {
  .groups {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

@media (max-width: 639px) {
  .groups {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
