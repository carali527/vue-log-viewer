// 文件不寫日期或時間戳：檢查 README.md 與 docs/ 底下的 Markdown，找出類似日期的文字。
// 由 `npm run lint:docs` 執行（`npm run lint` 會一起跑）。
import { readdir, readFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))

const PATTERNS = [
  // YYYY-MM-DD、YYYY-MM（含結果檔名的時間戳）
  /\b(?:19|20)\d{2}-\d{1,2}(?:-\d{1,2})?\b/,
  // YYYY/MM/DD
  /\b(?:19|20)\d{2}\/\d{1,2}(?:\/\d{1,2})?\b/,
  // YYYY 年、MM 月 DD 日
  /(?:19|20)\d{2}\s*年/,
  /\d{1,2}\s*月\s*\d{1,2}\s*日/,
]

async function markdownFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true })
  const files = []
  for (const entry of entries) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) files.push(...(await markdownFiles(path)))
    else if (entry.name.endsWith('.md')) files.push(path)
  }
  return files
}

const files = [join(root, 'README.md'), ...(await markdownFiles(join(root, 'docs')))]
const problems = []
for (const file of files) {
  const lines = (await readFile(file, 'utf8')).split('\n')
  lines.forEach((line, index) => {
    for (const pattern of PATTERNS) {
      const match = line.match(pattern)
      if (match) {
        problems.push(`${relative(root, file)}:${index + 1}: ${match[0]}`)
        break
      }
    }
  })
}

if (problems.length > 0) {
  console.error('文件裡有日期或時間戳（文件不寫日期，見 docs/benchmarks.md「數字怎麼寫」）：')
  for (const problem of problems) console.error(`  ${problem}`)
  process.exit(1)
}
console.log(`lint:docs: ${files.length} 個 Markdown 檔沒有日期。`)
