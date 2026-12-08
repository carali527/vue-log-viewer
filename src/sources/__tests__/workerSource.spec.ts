import { describe, expect, it } from 'vitest'
import { normalizeParams } from '@/core/generatorParams'
import type { LogLine } from '@/core/logLine'
import { WorkerSource, type WorkerLike } from '../workerSource'
import type { FromWorker, ToWorker } from '../workerProtocol'

class FakeWorker implements WorkerLike {
  onmessage: ((event: MessageEvent<FromWorker>) => void) | null = null
  sent: ToWorker[] = []
  terminated = false

  postMessage(message: ToWorker): void {
    this.sent.push(message)
  }

  terminate(): void {
    this.terminated = true
  }

  /** 送出一批，標上 worker 最後收到的 epoch。 */
  emit(lines: LogLine[], epoch = this.currentEpoch()): void {
    this.onmessage?.({ data: { type: 'lines', epoch, lines } } as MessageEvent<FromWorker>)
  }

  private currentEpoch(): number {
    for (let i = this.sent.length - 1; i >= 0; i--) {
      const message = this.sent[i] as ToWorker
      if ('epoch' in message) return message.epoch
    }
    return 0
  }
}

const line = (seq: number): LogLine => ({ seq, ts: 0, level: 'INFO', text: `line ${seq}` })

function setup() {
  const worker = new FakeWorker()
  const source = new WorkerSource(normalizeParams(), () => worker)
  const received: number[] = []
  source.onLines((lines) => received.push(...lines.map((l) => l.seq)))
  return { worker, source, received }
}

describe('WorkerSource', () => {
  it('sends the params before anything else', () => {
    const { worker } = setup()
    expect(worker.sent[0]?.type).toBe('configure')
  })

  it('delivers batches from the worker', () => {
    const { worker, source, received } = setup()
    source.start()
    worker.emit([line(0), line(1)])
    expect(received).toEqual([0, 1])
  })

  it('drops batches that were in flight when the stream was cleared', () => {
    const { worker, source, received } = setup()
    source.start()
    const staleEpoch = worker.sent[worker.sent.length - 1] as { epoch: number }
    source.clear()
    worker.emit([line(500), line(501)], staleEpoch.epoch)
    worker.emit([line(0)])
    expect(received).toEqual([0])
  })

  it('stops delivering after an unsubscribe', () => {
    const { worker, source } = setup()
    const seen: number[] = []
    const off = source.onLines((lines) => seen.push(lines.length))
    source.start()
    worker.emit([line(0)])
    off()
    worker.emit([line(1)])
    expect(seen).toEqual([1])
  })

  it('terminates the worker on dispose', () => {
    const { worker, source, received } = setup()
    source.start()
    source.dispose()
    worker.emit([line(0)])
    expect(worker.terminated).toBe(true)
    expect(received).toEqual([])
  })
})
