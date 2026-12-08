const pad2 = (n: number) => (n < 10 ? '0' : '') + n
const pad3 = (n: number) => (n < 10 ? '00' : n < 100 ? '0' : '') + n

/** 當地時間，格式為 `14:32:08.401`。 */
export function formatTime(ts: number): string {
  const d = new Date(ts)
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}.${pad3(d.getMilliseconds())}`
}

/** 耗時：`850 ms`、`12.3 秒`、`3 分 05 秒`、`1 小時 02 分`。 */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms))
  if (total < 1_000) return `${total} ms`
  if (total < 60_000) return `${(total / 1_000).toFixed(1)} 秒`
  const seconds = Math.floor(total / 1_000)
  if (seconds < 3_600) return `${Math.floor(seconds / 60)} 分 ${pad2(seconds % 60)} 秒`
  return `${Math.floor(seconds / 3_600)} 小時 ${pad2(Math.floor((seconds % 3_600) / 60))} 分`
}

/** `298386` 變成 `298,386`。每一列都會呼叫，比 toLocaleString 快。 */
export function formatCount(n: number): string {
  const s = String(Math.trunc(n))
  const negative = s.startsWith('-')
  const digits = negative ? s.slice(1) : s
  let out = ''
  for (let i = digits.length; i > 0; i -= 3) {
    out = digits.slice(Math.max(0, i - 3), i) + (out ? ',' + out : '')
  }
  return (negative ? '-' : '') + out
}
