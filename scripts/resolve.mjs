// Node 的 ESM 不會替 import 補副檔名，也不認得 `@/` 別名。src/ 裡的 import 兩種都用，
// 所以 bench 直接載入 src/ 會失敗。這個 hook 把它們解析成對應的 .ts 檔。
// 給 bench 與 server 用（經由 register.mjs 註冊）。Vite、Vitest 與瀏覽器版本不受影響。

import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const SRC = fileURLToPath(new URL('../src/', import.meta.url))

export async function resolve(specifier, context, nextResolve) {
  const candidate = toPath(specifier, context.parentURL)
  if (candidate !== null && path.extname(candidate) === '' && existsSync(`${candidate}.ts`)) {
    return nextResolve(pathToFileURL(`${candidate}.ts`).href, context)
  }
  return nextResolve(specifier, context)
}

/** `@/x` 對應 src/x；相對路徑對應到呼叫端所在的資料夾。其他的回傳 null。 */
function toPath(specifier, parentURL) {
  if (specifier.startsWith('@/')) return path.join(SRC, specifier.slice(2))
  if ((specifier.startsWith('./') || specifier.startsWith('../')) && parentURL) {
    return path.resolve(path.dirname(fileURLToPath(parentURL)), specifier)
  }
  return null
}
