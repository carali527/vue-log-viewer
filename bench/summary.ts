/**
 * 基準測試的彙總，以及文件裡由工具產生的表格（見 docs/benchmarks.md 的「數字怎麼寫」）。
 *
 *   node bench/summary.ts               列出 bench/results/ 的完整彙總（看數字用，不進文件）
 *   node bench/summary.ts --rate 10000  只列某個行/秒
 *   node bench/summary.ts --publish     從乾淨 commit 的結果產生 bench/snapshot.json（文件數字的唯一來源）
 *   node bench/summary.ts --write       依 snapshot 更新文件裡由工具產生的表格
 *   node bench/summary.ts --check       同上，但只檢查，不一致就失敗（npm run lint 會跑這個）
 */
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { syncBlocks } from './docs.ts'
import { formatInspection } from './render.ts'
import { buildSnapshot, readResultFiles, readSnapshot } from './snapshot.ts'

const RESULTS = new URL('./results/', import.meta.url)
const SNAPSHOT = new URL('./snapshot.json', import.meta.url)
const ROOT = new URL('../', import.meta.url)

const { values } = parseArgs({
  options: {
    rate: { type: 'string' },
    publish: { type: 'boolean', default: false },
    write: { type: 'boolean', default: false },
    check: { type: 'boolean', default: false },
  },
})

interface DocFile {
  name: string
  url: URL
}

/** 要檢查或更新的文件：README.md 與 docs/ 底下的 Markdown（和 lint:docs 檢查的範圍相同）。 */
async function markdownFiles(): Promise<DocFile[]> {
  const files: DocFile[] = [{ name: 'README.md', url: new URL('README.md', ROOT) }]
  const walk = async (dir: URL, prefix: string): Promise<void> => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        await walk(new URL(`${entry.name}/`, dir), `${prefix}${entry.name}/`)
      } else if (entry.name.endsWith('.md')) {
        files.push({ name: `${prefix}${entry.name}`, url: new URL(entry.name, dir) })
      }
    }
  }
  await walk(new URL('docs/', ROOT), 'docs/')
  return files
}

function fail(lines: string[]): void {
  for (const line of lines) console.error(line)
  process.exitCode = 1
}

async function publish(): Promise<void> {
  const { snapshot, problems } = buildSnapshot(await readResultFiles(RESULTS), { strict: true })
  if (problems.length > 0) {
    fail([
      '不能發佈：下列結果檔不是乾淨 commit 的結果。把它們移出 bench/results/，或重跑後再發佈：',
      ...problems.map((problem) => `  ${problem}`),
    ])
    return
  }
  if (snapshot.groups.length === 0) {
    fail(['不能發佈：bench/results/ 裡沒有可用的執行。'])
    return
  }
  await writeFile(SNAPSHOT, `${JSON.stringify(snapshot, null, 2)}\n`)
  const runs = snapshot.groups.reduce((sum, group) => sum + group.runs, 0)
  console.log(
    `已寫入 bench/snapshot.json：${snapshot.groups.length} 組、${runs} 筆執行，版本 ${snapshot.versions.join('、')}。`,
  )
  if (snapshot.excluded.sleep > 0) {
    console.log(`排除了 ${snapshot.excluded.sleep} 筆疑似睡眠的執行。`)
  }
}

/** --write 與 --check：依 snapshot 重新產生文件裡的表格。有問題時不寫入任何檔案。 */
async function syncDocs(write: boolean): Promise<void> {
  const snapshot = await readSnapshot(SNAPSHOT)
  const problems: string[] = []
  const changed: { name: string; url: URL; text: string }[] = []
  let blocks = 0
  for (const file of await markdownFiles()) {
    const original = await readFile(file.url, 'utf8')
    const result = syncBlocks(original, snapshot, file.name)
    blocks += result.blocks
    problems.push(...result.problems)
    if (result.text !== original) changed.push({ ...file, text: result.text })
  }
  if (blocks === 0) {
    console.log('文件裡沒有由工具產生的表格（bench:begin 區塊），略過。')
    return
  }
  if (problems.length > 0) {
    fail(['無法產生文件的表格：', ...problems.map((problem) => `  ${problem}`)])
    return
  }
  const names = changed.map((file) => file.name).join('、')
  if (!write) {
    if (changed.length > 0) {
      fail([`文件的產生表格與 bench/snapshot.json 不一致：${names}。執行 npm run bench:write 更新。`])
      return
    }
    console.log(`文件的產生表格與 bench/snapshot.json 一致（${blocks} 個區塊）。`)
    return
  }
  for (const file of changed) await writeFile(file.url, file.text)
  console.log(changed.length > 0 ? `已更新：${names}。` : '文件已經是最新的。')
}

if (values.publish) {
  await publish()
} else if (values.write || values.check) {
  await syncDocs(values.write)
} else {
  const rate = values.rate === undefined ? undefined : Number(values.rate)
  const { snapshot } = buildSnapshot(await readResultFiles(RESULTS), { rate })
  console.log(formatInspection(snapshot))
}
