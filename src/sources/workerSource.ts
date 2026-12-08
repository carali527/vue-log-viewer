import type { GeneratorParams } from '@/core/generatorParams'
import type { LinesListener, LogSource } from './logSource'
import type { FromWorker, ToWorker } from './workerProtocol'

/** 這個 class 用到的 `Worker` 介面，測試可以傳入假的。 */
export interface WorkerLike {
  onmessage: ((event: MessageEvent<FromWorker>) => void) | null
  postMessage(message: ToWorker): void
  terminate(): void
}

const createGeneratorWorker = (): WorkerLike =>
  new Worker(new URL('./generator.worker.ts', import.meta.url), {
    type: 'module',
    name: 'log-generator',
  })

/**
 * 在 Web Worker 裡執行 log 產生器，產生行的工作不會和主執行緒的渲染搶時間。
 * worker 每次觸發送出一批。
 */
export class WorkerSource implements LogSource {
  private readonly worker: WorkerLike
  private readonly listeners = new Set<LinesListener>()
  private epoch = 0

  constructor(params: GeneratorParams, createWorker: () => WorkerLike = createGeneratorWorker) {
    this.worker = createWorker()
    this.worker.onmessage = (event) => {
      const message = event.data
      if (message.type !== 'lines' || message.epoch !== this.epoch) return
      for (const listener of this.listeners) listener(message.lines)
    }
    this.post({ type: 'configure', params })
  }

  configure(params: GeneratorParams): void {
    this.post({ type: 'configure', params })
  }

  start(): void {
    this.post({ type: 'start', epoch: ++this.epoch })
  }

  pause(): void {
    this.post({ type: 'pause' })
  }

  resume(): void {
    this.post({ type: 'resume' })
  }

  clear(): void {
    this.post({ type: 'reset', epoch: ++this.epoch })
  }

  dispose(): void {
    this.listeners.clear()
    this.worker.onmessage = null
    this.worker.terminate()
  }

  onLines(listener: LinesListener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private post(message: ToWorker): void {
    this.worker.postMessage(message)
  }
}
