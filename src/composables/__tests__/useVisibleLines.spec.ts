import { describe, expect, it } from 'vitest'
import { computed, effectScope, shallowRef } from 'vue'
import { createMatcher, DEFAULT_CRITERIA, type LineMatcher } from '@/core/logFilter'
import { LOG_LEVELS, type LogLine } from '@/core/logLine'
import { useLogBuffer } from '../useLogBuffer'
import { useLogLines } from '../useLogLines'
import { useVisibleLines } from '../useVisibleLines'

const lines = (from: number, count: number): LogLine[] =>
  Array.from({ length: count }, (_, i) => ({
    seq: from + i,
    ts: 0,
    level: LOG_LEVELS[(from + i) % 4]!,
    text: `line ${from + i}`,
  }))

const errors = createMatcher({ levels: ['ERROR'], query: '' })

describe.each([
  ['deep', useLogLines],
  ['shallow', useLogBuffer],
])('visible lines over the %s store', (_, createStore) => {
  describe.each(['computed', 'index'] as const)('filter=%s', (mode) => {
    function setup() {
      const scope = effectScope()
      const matcher = shallowRef<LineMatcher>(createMatcher(DEFAULT_CRITERIA))
      const result = scope.run(() => {
        const store = createStore({ keep: 20, slack: 10 })
        const visible = useVisibleLines(store, () => matcher.value, mode)
        // 和元件一樣，透過 length 建立依賴。
        const length = computed(() => visible.length)
        return { store, visible, length }
      })!
      const seqs = () =>
        Array.from({ length: result.visible.length }, (_, i) => result.visible.at(i)!.seq)
      return { ...result, matcher, seqs, stop: () => scope.stop() }
    }

    it('shows new lines as they are appended', () => {
      const { store, length, seqs, stop } = setup()
      store.append(lines(0, 3))
      expect(length.value).toBe(3)
      store.append(lines(3, 2))
      expect(length.value).toBe(5)
      expect(seqs()).toEqual([0, 1, 2, 3, 4])
      stop()
    })

    it('applies a new matcher to the lines already there', () => {
      const { store, matcher, length, seqs, stop } = setup()
      store.append(lines(0, 10))
      matcher.value = errors
      expect(length.value).toBe(3)
      expect(seqs()).toEqual([0, 4, 8])
      stop()
    })

    it('stays in step with the buffer cap', () => {
      const { store, matcher, seqs, stop } = setup()
      matcher.value = errors
      for (let from = 0; from < 100; from += 7) store.append(lines(from, 7))
      expect(seqs()).toEqual(store.lines.filter(errors).map((line) => line.seq))
      expect(seqs()[0]).toBeGreaterThan(0)
      stop()
    })

    it('empties on clear', () => {
      const { store, length, stop } = setup()
      store.append(lines(0, 5))
      store.clear()
      expect(length.value).toBe(0)
      store.append(lines(0, 2))
      expect(length.value).toBe(2)
      stop()
    })
  })
})
