import type { LogLine } from '@/core/logLine'

export type LinesListener = (lines: readonly LogLine[]) => void

/** 任何以批次送出 log 行的來源。 */
export interface LogSource {
  /** 從第一行開始。 */
  start(): void
  pause(): void
  resume(): void
  /** 從第一行重新開始。呼叫之前產生的批次，呼叫之後都不會再送達。 */
  clear(): void
  dispose(): void
  /** 回傳移除這個 listener 的函式。 */
  onLines(listener: LinesListener): () => void
}
