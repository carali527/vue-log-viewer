/**
 * 每一項優化都可以從網址切回直覺寫法，在同一個頁面上比較、量測差異。
 *
 * `options` 第一個是直覺寫法，第二個是優化寫法。`IMPLEMENTED` 列出目前已實作的選項；
 * 最後一個已實作的選項就是預設值。
 *
 * `guarded` 的策略設為直覺寫法時會啟動安全機制。
 */
export const STRATEGY_DEFINITIONS = {
  reactivity: { label: '響應式', options: ['deep', 'shallow'], guarded: true },
  write: { label: '寫入', options: ['each', 'batched'], guarded: true },
  buffer: { label: 'Buffer', options: ['unbounded', 'capped'], guarded: true },
  render: { label: '渲染', options: ['all', 'virtual'], guarded: true },
  filter: { label: '篩選', options: ['computed', 'index'], guarded: true },
  parse: { label: '解析', options: ['main', 'worker'], guarded: true },
} as const

export type StrategyName = keyof typeof STRATEGY_DEFINITIONS

export type StrategyValue<K extends StrategyName> =
  (typeof STRATEGY_DEFINITIONS)[K]['options'][number]

export type Strategies = { [K in StrategyName]: StrategyValue<K> }

export const STRATEGY_NAMES = Object.keys(STRATEGY_DEFINITIONS) as StrategyName[]

const IMPLEMENTED: { [K in StrategyName]: readonly StrategyValue<K>[] } = {
  reactivity: ['deep', 'shallow'],
  write: ['each', 'batched'],
  buffer: ['unbounded', 'capped'],
  render: ['all', 'virtual'],
  filter: ['computed', 'index'],
  parse: ['main', 'worker'],
}

export function implementedOptions<K extends StrategyName>(name: K): readonly StrategyValue<K>[] {
  return IMPLEMENTED[name]
}

export function isImplemented<K extends StrategyName>(name: K, value: StrategyValue<K>): boolean {
  return IMPLEMENTED[name].includes(value)
}

export function defaultStrategy<K extends StrategyName>(name: K): StrategyValue<K> {
  const options = IMPLEMENTED[name]
  return options[options.length - 1] as StrategyValue<K>
}

export function isNaive<K extends StrategyName>(name: K, value: StrategyValue<K>): boolean {
  return value === STRATEGY_DEFINITIONS[name].options[0]
}

export function defaultStrategies(): Strategies {
  const result = {} as Record<StrategyName, string>
  for (const name of STRATEGY_NAMES) result[name] = defaultStrategy(name)
  return result as Strategies
}

export function readStrategies(search: URLSearchParams): Strategies {
  const result = defaultStrategies() as Record<StrategyName, string>
  for (const name of STRATEGY_NAMES) {
    const value = search.get(name)
    const options: readonly string[] = IMPLEMENTED[name]
    if (value !== null && options.includes(value)) result[name] = value
  }
  return result as Strategies
}

/** 把策略直接寫進 `search`；預設值不寫。 */
export function writeStrategies(search: URLSearchParams, strategies: Strategies): void {
  for (const name of STRATEGY_NAMES) {
    if (strategies[name] === defaultStrategy(name)) search.delete(name)
    else search.set(name, strategies[name])
  }
}

/** 受安全機制管制、且設為直覺寫法的策略。 */
export function naiveStrategies(strategies: Strategies): StrategyName[] {
  return STRATEGY_NAMES.filter(
    (name) => STRATEGY_DEFINITIONS[name].guarded && isNaive(name, strategies[name]),
  )
}

export function hasNaiveStrategy(strategies: Strategies): boolean {
  return naiveStrategies(strategies).length > 0
}

/**
 * 只要有任一項直覺寫法，來源會在這個行數停止，避免展示時分頁卡死。
 */
export const GUARD_LIMIT = 50_000

/** `guard=off` 讓基準測試可以把直覺寫法跑完全程。 */
export function readGuardEnabled(search: URLSearchParams): boolean {
  return search.get('guard') !== 'off'
}
