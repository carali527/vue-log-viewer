/**
 * 錄 README 最上面的示範影片：開始串流、搜尋、跳到錯誤、往上捲動暫停、回到最新。
 *
 *   node scripts/record-demo.mjs [網址] [輸出資料夾]
 *
 * 預設錄線上版，輸出 demo-video/demo.webm。docs/demo.gif 是用 ffmpeg 這樣轉的
 * （寬 880、每秒 8 幀、32 色，約 6.4 MB；log 每幀都在捲動，GIF 很難壓，所以色數壓低）：
 *
 *   F="fps=8,scale=880:-1:flags=lanczos"
 *   ffmpeg -i demo-video/demo.webm -vf "${F},palettegen=max_colors=32:stats_mode=diff" palette.png
 *   ffmpeg -i demo-video/demo.webm -i palette.png \
 *     -lavfi "${F}[x];[x][1:v]paletteuse=dither=none:diff_mode=rectangle" docs/demo.gif
 */
import { mkdir, rename, readdir } from 'node:fs/promises'
import { chromium } from '@playwright/test'

const url = process.argv[2] ?? 'https://vue-log-viewer-cl3urfjnqq-de.a.run.app'
const outDir = process.argv[3] ?? 'demo-video'
const size = { width: 1280, height: 720 }

await mkdir(outDir, { recursive: true })
const browser = await chromium.launch()
const context = await browser.newContext({
  viewport: size,
  recordVideo: { dir: outDir, size },
  colorScheme: 'dark',
})
const page = await context.newPage()
const wait = (ms) => page.waitForTimeout(ms)

await page.goto(`${url}/?rate=10000&seed=42`)
await wait(1_000)

// 開始串流，讓 buffer 長一陣子。
await page.locator('[data-test=toggle]').click()
await wait(4_000)

// 搜尋，符合的文字會標出來。
await page.locator('[data-test=search]').click()
await page.keyboard.type('timeout', { delay: 120 })
await wait(2_500)

// 跳到下一個錯誤兩次。
await page.locator('[data-test=next-error]').click()
await wait(1_500)
await page.locator('[data-test=next-error]').click()
await wait(1_500)

// 清掉搜尋，往上捲動：自動捲動暫停，新進的行數在按鈕上累加。
await page.locator('[data-test=search]').fill('')
await wait(1_000)
await page.locator('[data-test=log-scroller]').hover()
await page.mouse.wheel(0, -3_000)
await wait(3_000)

// 回到最新，恢復跟隨。
await page.locator('[data-test=jump-to-latest]').click()
await wait(2_500)

const video = page.video()
await context.close()
await browser.close()

const path = await video.path()
const target = `${outDir}/demo.webm`
await rename(path, target)
console.log(`已輸出 ${target}`)
for (const name of await readdir(outDir)) if (name !== 'demo.webm') console.log(`（另有 ${name}）`)
