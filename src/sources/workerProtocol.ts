import type { GeneratorParams } from '@/core/generatorParams'
import type { LogLine } from '@/core/logLine'

/**
 * 串流每次重新開始，`epoch` 就加一。當時還在傳送途中的批次帶著舊的 epoch，會被丟掉。
 */
export type ToWorker =
  | { type: 'configure'; params: GeneratorParams }
  | { type: 'start'; epoch: number }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'reset'; epoch: number }

export type FromWorker = { type: 'lines'; epoch: number; lines: LogLine[] }
