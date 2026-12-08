import { FilterCore } from './filterCore'
import type { FromFilterWorker, ToFilterWorker } from './filterProtocol'

// app 的型別檢查用的是 DOM lib，所以這裡只描述用到的 worker scope，
// 不引入整個 WebWorker lib（和 generator.worker.ts 相同的做法）。
interface WorkerScope {
  onmessage: ((event: MessageEvent<ToFilterWorker>) => void) | null
  postMessage(message: FromFilterWorker): void
}

const scope = self as unknown as WorkerScope
const core = new FilterCore()

// 訊息依序處理，結果也依序送回；世代由主執行緒判斷新舊。
scope.onmessage = (event) => {
  for (const reply of core.handle(event.data)) scope.postMessage(reply)
}
