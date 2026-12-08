/**
 * 文件裡由工具產生的表格區塊。規格寫在 begin 的註解裡（一行 JSON），產生的內容放在 begin 與 end 之間：
 *
 *   <!-- bench:begin {"cols":["rate","buffer"],"rows":[{"label":"1,000","match":{"reactivity":"deep"}}]} -->
 *   （由 bench/summary.ts 產生，不要手改）
 *   <!-- bench:end -->
 *
 * 每一列的 match 必須剛好對到 snapshot 裡的一組，所以不同條件的數字不會被放在同一列。
 */
import { renderTable, type TableSpec } from './render.ts'
import type { Snapshot } from './snapshot.ts'

const BEGIN = '<!-- bench:begin '
const END = '<!-- bench:end -->'
const BLOCK = /<!-- bench:begin (\{.*?\}) -->\n[\s\S]*?<!-- bench:end -->/g

export interface SyncResult {
  /** 同步後的文字；和原文相同就表示已經是最新的。 */
  text: string
  /** 文件裡的區塊數量。 */
  blocks: number
  /** 無法產生的區塊與其他錯誤。有錯誤時不應該寫入文件。 */
  problems: string[]
}

function parseSpec(json: string): TableSpec {
  const spec = JSON.parse(json) as Partial<TableSpec>
  if (!Array.isArray(spec.cols) || spec.cols.length === 0) {
    throw new Error('cols 必須是非空的陣列')
  }
  if (!Array.isArray(spec.rows) || spec.rows.length === 0) {
    throw new Error('rows 必須是非空的陣列')
  }
  return spec as TableSpec
}

/**
 * 依 snapshot 重新產生文件裡所有區塊的內容。
 * `snapshot` 是 null（還沒有發佈）時，有區塊的文件會被列為問題。
 */
export function syncBlocks(text: string, snapshot: Snapshot | null, where: string): SyncResult {
  const problems: string[] = []
  const begins = text.split(BEGIN).length - 1
  const ends = text.split(END).length - 1
  if (begins !== ends) {
    problems.push(`${where}：bench:begin 有 ${begins} 個，bench:end 有 ${ends} 個，對不起來`)
  }

  let blocks = 0
  const result = text.replace(BLOCK, (block: string, json: string) => {
    blocks += 1
    const label = `${where} 第 ${blocks} 個區塊`
    if (snapshot === null) {
      problems.push(`${label}：找不到 bench/snapshot.json，先執行 npm run bench:publish`)
      return block
    }
    try {
      const lines = renderTable(parseSpec(json), snapshot)
      return `${BEGIN}${json} -->\n${lines.join('\n')}\n${END}`
    } catch (error) {
      problems.push(`${label}：${error instanceof Error ? error.message : String(error)}`)
      return block
    }
  })

  // 有 begin 卻沒有對上完整區塊（例如規格不是一行），會被略過而不產生任何內容，這裡要擋下來。
  if (begins !== blocks) {
    problems.push(`${where}：有 ${begins} 個 bench:begin，只有 ${blocks} 個是完整的區塊（規格要在同一行，後面接 -->）`)
  }
  return { text: result, blocks, problems }
}
