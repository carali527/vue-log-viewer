import { inject, onScopeDispose, ref, watch } from 'vue'
import {
  normalizeParams,
  readGeneratorParams,
  writeGeneratorParams,
  type GeneratorParams,
} from '@/core/generatorParams'
import type { LinesListener } from '@/sources/logSource'
import { GENERATOR_SOURCE_FACTORY, defaultGeneratorSourceFactory } from '@/sources/sourceFactory'

/**
 * `stopped` 代表 app 主動停止了來源（安全機制）。和 `paused` 不同，
 * 它不能繼續，串流必須重新開始。
 */
export type SourceStatus = 'idle' | 'running' | 'paused' | 'stopped'

export interface UseGeneratorSourceOptions {
  onLines: LinesListener
  /** 串流每次從第一行重新開始時呼叫。 */
  onReset: () => void
}

// 瀏覽器會限制 history.replaceState 的呼叫頻率（Safari 約 30 秒 100 次），
// 而拖動速度滑桿每秒會改變參數很多次。
const URL_WRITE_DELAY_MS = 250

export function useGeneratorSource(options: UseGeneratorSourceOptions) {
  const params = ref<GeneratorParams>(readGeneratorParams(new URLSearchParams(location.search)))
  const status = ref<SourceStatus>('idle')

  // Proxy 無法傳給 worker；normalizeParams 會回傳一般物件的副本。
  const createSource = inject(GENERATOR_SOURCE_FACTORY, defaultGeneratorSourceFactory)
  const source = createSource(normalizeParams(params.value))
  source.onLines(options.onLines)

  let urlTimer: ReturnType<typeof setTimeout> | undefined
  function writeUrl(next: GeneratorParams): void {
    clearTimeout(urlTimer)
    urlTimer = setTimeout(() => {
      const url = new URL(location.href)
      writeGeneratorParams(url.searchParams, next)
      history.replaceState(history.state, '', url)
    }, URL_WRITE_DELAY_MS)
  }

  // 手動記錄：deep watcher 拿到的新舊值是同一個物件。
  let appliedSeed = params.value.seed
  watch(
    params,
    (next) => {
      const normalized = normalizeParams(next)
      source.configure(normalized)
      writeUrl(normalized)
      // 不同的 seed 是不同的串流，所以重新開始。
      if (normalized.seed !== appliedSeed) {
        appliedSeed = normalized.seed
        if (status.value !== 'idle') clear()
      }
    },
    { deep: true },
  )

  function start(): void {
    options.onReset()
    source.start()
    status.value = 'running'
  }

  function pause(): void {
    if (status.value !== 'running') return
    source.pause()
    status.value = 'paused'
  }

  function resume(): void {
    if (status.value !== 'paused') return
    source.resume()
    status.value = 'running'
  }

  function stop(): void {
    source.pause()
    status.value = 'stopped'
  }

  function toggle(): void {
    if (status.value === 'running') pause()
    else if (status.value === 'paused') resume()
    else start()
  }

  function clear(): void {
    source.clear()
    options.onReset()
    if (status.value === 'stopped') status.value = 'paused'
  }

  onScopeDispose(() => {
    clearTimeout(urlTimer)
    source.dispose()
  })

  return { params, status, start, pause, resume, stop, toggle, clear }
}
