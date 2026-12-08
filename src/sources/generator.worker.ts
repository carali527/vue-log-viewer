import { createGeneratorRunner, type GeneratorRunner } from '@/core/generatorRunner'
import type { FromWorker, ToWorker } from './workerProtocol'

// app 的型別檢查用的是 DOM lib，所以這裡只描述用到的 worker scope，
// 不引入整個 WebWorker lib。
interface WorkerScope {
  onmessage: ((event: MessageEvent<ToWorker>) => void) | null
  postMessage(message: FromWorker): void
}

const scope = self as unknown as WorkerScope

let epoch = 0
let runner: GeneratorRunner | undefined

scope.onmessage = (event) => {
  const message = event.data
  switch (message.type) {
    case 'configure':
      if (runner) runner.configure(message.params)
      else
        runner = createGeneratorRunner({
          params: message.params,
          emit: (lines) => scope.postMessage({ type: 'lines', epoch, lines }),
        })
      break
    case 'start':
      epoch = message.epoch
      runner?.start()
      break
    case 'pause':
      runner?.pause()
      break
    case 'resume':
      runner?.resume()
      break
    case 'reset':
      epoch = message.epoch
      runner?.reset()
      break
  }
}
