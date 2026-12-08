import type { InjectionKey, Ref } from 'vue'
import type { GeneratorSourceFactory } from './sourceFactory'
import { SseSource, type SseStatus } from './sseSource'

/** `npm run server` 預設的網址。 */
export const DEFAULT_SSE_URL = 'http://127.0.0.1:4300/logs'

/** 目前 SSE 連線的狀態，給橫幅用。不是 SSE 來源時沒有提供。 */
export const SSE_CONNECTION: InjectionKey<Ref<SseStatus | null>> = Symbol('sse-connection')

/**
 * 以 SSE 為來源的工廠，接在 `GENERATOR_SOURCE_FACTORY` 上，所以 app 的其他部分不必知道來源換了。
 * 速率由伺服器決定，因此 `configure` 不做事。
 */
export function sseSourceFactory(
  url: string,
  onStatus: (status: SseStatus) => void,
): GeneratorSourceFactory {
  return () => {
    const source = new SseSource(url)
    source.onStatus(onStatus)
    return Object.assign(source, { configure: () => undefined })
  }
}
