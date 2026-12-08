import { computed, effectScope, nextTick, ref } from 'vue'
import { describe, expect, it } from 'vitest'
import { createMatcher, type FilterCriteria } from '@/core/logFilter'
import { LOG_LEVELS, type LogLevel, type LogLine } from '@/core/logLine'
import { useLogBuffer } from '../useLogBuffer'
import { createFilteredView, useVisibleLines, type VisibleLines } from '../useVisibleLines'

/** 固定種子的亂數，每次執行的操作順序相同。 */
function random(seed: number): () => number {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const TEXTS = [
  'timeout connecting to db',
  'ok',
  'Error: disk full',
  '\u001b[31merror\u001b[0m in cache',
  'warn slow query',
  'retry after timeout',
  'done',
]
const QUERIES = ['', 'timeout', 'error', 'slow', 'zzz']

/** 讓 worker 的訊息與回覆都處理完：inline worker 用微任務回覆，watcher 在 pre flush。 */
async function settle(): Promise<void> {
  for (let i = 0; i < 3; i++) {
    await nextTick()
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
  }
}

function expectSameView(view: VisibleLines, reference: VisibleLines): void {
  expect(view.length).toBe(reference.length)
  for (let i = 0; i < reference.length; i++) {
    expect(view.at(i)).toBe(reference.at(i))
  }
}

describe('worker 版的篩選結果與主執行緒的索引一致', () => {
  it.each([1, 2, 3])('隨機的新增、截斷、清空、換條件（種子 %i）', async (seed) => {
    const next = random(seed)
    const store = useLogBuffer({ keep: 40, slack: 0 })
    const criteria = ref<FilterCriteria>({ levels: LOG_LEVELS, query: '' })
    const matcher = computed(() => createMatcher(criteria.value))
    const reference = createFilteredView(store, () => matcher.value)

    const scope = effectScope()
    const view = scope.run(() =>
      useVisibleLines(store, () => matcher.value, 'index', {
        parse: 'worker',
        criteria: () => criteria.value,
      }),
    )
    if (!view) throw new Error('effect scope 沒有建立 view')

    let seq = 0
    const randomLevels = (): LogLevel[] => {
      const levels = LOG_LEVELS.filter(() => next() < 0.6)
      return levels.length > 0 ? levels : [LOG_LEVELS[0] as LogLevel]
    }
    const randomQuery = () => QUERIES[Math.floor(next() * QUERIES.length)] ?? ''

    try {
      for (let step = 0; step < 250; step++) {
        const roll = next()
        if (roll < 0.6) {
          const size = 1 + Math.floor(next() * 12)
          const batch: LogLine[] = Array.from({ length: size }, () => {
            const text = TEXTS[Math.floor(next() * TEXTS.length)] ?? ''
            const level = LOG_LEVELS[Math.floor(next() * LOG_LEVELS.length)] as LogLevel
            return { seq: seq++, ts: 0, level, text }
          })
          store.append(batch)
        } else if (roll < 0.7) {
          store.clear()
        } else if (roll < 0.85) {
          criteria.value = { levels: randomLevels(), query: randomQuery() }
        } else {
          // 連續換兩次條件、中間不等結果：舊條件的結果不能留下來。
          criteria.value = { levels: randomLevels(), query: randomQuery() }
          criteria.value = { levels: randomLevels(), query: randomQuery() }
        }
        await settle()
        expect(view.length).toBe(reference.length)
        for (let i = 0; i < reference.length; i++) expect(view.at(i)).toBe(reference.at(i))
      }
    } finally {
      scope.stop()
    }
  })

  it('清空之後不會留下舊的結果，之後的新行從頭開始篩選', async () => {
    const store = useLogBuffer({ keep: 100, slack: 0 })
    const criteria = ref<FilterCriteria>({ levels: LOG_LEVELS, query: 'timeout' })
    const matcher = computed(() => createMatcher(criteria.value))
    const reference = createFilteredView(store, () => matcher.value)
    const scope = effectScope()
    const view = scope.run(() =>
      useVisibleLines(store, () => matcher.value, 'index', {
        parse: 'worker',
        criteria: () => criteria.value,
      }),
    )
    if (!view) throw new Error('effect scope 沒有建立 view')
    try {
      store.append([
        { seq: 0, ts: 0, level: 'INFO', text: 'timeout a' },
        { seq: 1, ts: 0, level: 'INFO', text: 'ok' },
      ])
      await settle()
      expect(view.length).toBe(1)

      store.clear()
      await settle()
      expect(view.length).toBe(0)

      store.append([{ seq: 2, ts: 0, level: 'INFO', text: 'timeout b' }])
      await settle()
      expectSameView(view, reference)
      expect(view.at(0)?.seq).toBe(2)
    } finally {
      scope.stop()
    }
  })
})
