/**
 * 基準測試程式。
 *
 *   npm run bench
 *   npm run bench -- --rates 10000 --fill 300000 --duration 30 --runs 3 --cpu-throttle 4
 *   npm run bench -- --only filter --params 'show=error,warn&q=timeout'
 *   npm run bench -- --only 全部優化 --rates 1000 --search-every 5   （量測段內每 5 秒改一次搜尋字）
 *
 * 以 bench 模式 build app、啟動伺服器，用固定 seed 在 Chromium 裡跑每一種設定。
 * 每種設定只把一項策略切回直覺寫法，其他維持預設，所以每項優化的效果是分開量的。
 *
 * 量測分兩段：先等 buffer 填到 `--fill` 行（最多等 `--warmup-max` 秒），再量 `--duration` 秒。
 * 只有後面這一段計入幀時間、long task 與寫入速率，所以 buffer 還是空的時候的便宜幀不會被平均進去。
 * 頁面每秒用 requestAnimationFrame 推送一次取樣，所以頁面忙到不回應 page.evaluate 時，量測仍然完整。
 *
 * `--params` 會加到每種設定的網址上，例如在篩選開著的情況下量測。
 * 結果檔的表格（.md）是這一次量測的中位數；每一次執行的原始數字寫進 .json。原始輸出寫到 bench/results/（不進版控）。
 * 文件裡的數字不從這裡抄：`npm run bench:publish` 把乾淨 commit 的結果彙總成 bench/snapshot.json，
 * `npm run bench:write` 再更新文件裡的表格（見 docs/benchmarks.md 的「數字怎麼寫」）。
 */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { cpus, platform, release } from 'node:os'
import { parseArgs } from 'node:util'
import { chromium, type Browser, type Page } from '@playwright/test'
import { percentile } from '../src/metrics/frameSampler.ts'
import {
  STRATEGY_DEFINITIONS,
  STRATEGY_NAMES,
  defaultStrategies,
  implementedOptions,
  naiveStrategies,
  readStrategies,
} from '../src/strategies.ts'

const PORT = 4180
const SEED = 42
const VIEWPORT = { width: 1440, height: 900 }
/** 頁面推送取樣的間隔。 */
const PUSH_INTERVAL_MS = 1_000

const { values: args } = parseArgs({
  options: {
    rates: { type: 'string', default: '1000,10000' },
    fill: { type: 'string', default: '300000' },
    'warmup-max': { type: 'string', default: '90' },
    duration: { type: 'string', default: '30' },
    'search-every': { type: 'string', default: '0' },
    runs: { type: 'string', default: '3' },
    'cpu-throttle': { type: 'string', default: '1' },
    only: { type: 'string' },
    params: { type: 'string', default: '' },
    headed: { type: 'boolean', default: false },
    'skip-build': { type: 'boolean', default: false },
  },
})

const rates = args.rates.split(',').map(Number)
const fillLines = Number(args.fill)
const warmupMaxMs = Number(args['warmup-max']) * 1_000
const durationMs = Number(args.duration) * 1_000
/** 量測段內每隔幾秒改一次搜尋字；0 表示不改。 */
const searchEveryMs = Number(args['search-every']) * 1_000
const runs = Number(args.runs)
const cpuThrottle = Number(args['cpu-throttle'])

interface Config {
  name: string
  query: Record<string, string>
}

function buildMatrix(): Config[] {
  const defaults = defaultStrategies()
  const naive = naiveStrategies(defaults)
  const configs: Config[] = [
    {
      name: naive.length === 0 ? '全部優化' : `預設（直覺寫法：${naive.join(', ')}）`,
      query: {},
    },
  ]
  for (const name of STRATEGY_NAMES) {
    const options = implementedOptions(name)
    const straightforward = STRATEGY_DEFINITIONS[name].options[0]
    if (options.length > 1 && defaults[name] !== straightforward) {
      configs.push({ name: `${name}=${straightforward}`, query: { [name]: straightforward } })
    }
  }
  return args.only ? configs.filter((config) => config.name.includes(args.only!)) : configs
}

/** 頁面每秒推送一次的取樣。時間都是頁面的 performance.now()。 */
interface Sample {
  now: number
  /** 上次推送之後的幀時間（requestAnimationFrame 的時間戳）。 */
  frames: number[]
  /** 上次推送之後完成的 long task。 */
  longTasks: { start: number; duration: number }[]
  bufferLines: number
  /** 從串流開始起的累計寫入行數。 */
  linesWritten: number
  /** buffer 第一次達到 5 萬行的時間，從串流開始起算（毫秒）。 */
  guardLimitReachedMs: number | null
  domNodes: number
  heapBytes: number | null
}

/** 每個文件載入時在頁面裡執行：用 rAF 收集幀時間，並每秒推送一次取樣。 */
const PUSHER = `
(() => {
  const frames = [];
  const longTasks = [];
  let lastPush = -Infinity;
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        longTasks.push({ start: entry.startTime, duration: entry.duration });
      }
    }).observe({ type: 'longtask', buffered: false });
  } catch {
    // 不支援 long task（非 Chromium）。
  }
  const onFrame = (timestamp) => {
    frames.push(timestamp);
    if (timestamp - lastPush >= 1000 && window.__benchPush) {
      lastPush = timestamp;
      const metrics = window.__metrics ? window.__metrics() : null;
      window.__benchPush({
        now: performance.now(),
        frames: frames.splice(0),
        longTasks: longTasks.splice(0),
        bufferLines: metrics ? metrics.bufferLines : 0,
        linesWritten: metrics ? metrics.run.linesWritten : 0,
        guardLimitReachedMs: metrics ? metrics.run.guardLimitReachedMs : null,
        domNodes: document.getElementsByTagName('*').length,
        heapBytes: performance.memory ? performance.memory.usedJSHeapSize : null,
      });
    }
    requestAnimationFrame(onFrame);
  };
  requestAnimationFrame(onFrame);
})();
`

interface RunResult {
  /** 開始量測時 buffer 的行數。 */
  bufferAtStart: number
  /** 開始量測時是否已達 `--fill`。 */
  reachedFill: boolean
  /** 按下開始到開始量測的實際時間（秒）。 */
  warmupSeconds: number
  /** 量測段結束後是否收到足夠的推送。 */
  complete: boolean
  frameCount: number
  frameP50: number | null
  frameP95: number | null
  frameMax: number | null
  longTasks: number
  longTaskMs: number
  /** 量測段的實際寫入速率（行/秒）。 */
  writtenPerSecond: number | null
  heapMb: number | null
  /** 頁面還回應時做過強制 GC，heap 是留住的記憶體。 */
  heapAfterGc: boolean
  domNodes: number
  guardLimitSeconds: number | null
}

function run(command: string, commandArgs: string[]): ChildProcess {
  return spawn(command, commandArgs, { stdio: ['ignore', 'pipe', 'inherit'] })
}

/**
 * macOS 上量測時防止電腦睡眠。睡眠時間會被算進預熱的牆鐘時間，還會讓預熱提早結束，
 * 所以整段量測（含 build）都不能睡。沒有 caffeinate 的系統照常量測，只是沒有這層防護。
 */
function keepAwake(): ChildProcess | undefined {
  if (platform() !== 'darwin') return undefined
  const child = spawn('caffeinate', ['-dimsu', '-w', String(process.pid)], { stdio: 'ignore' })
  // 找不到 caffeinate 時 spawn 會發出 error 事件；沒接住的話程序會直接結束。
  child.on('error', () => {
    // 沒有防護，量測照常進行。
  })
  return child
}

async function exec(command: string, commandArgs: string[]): Promise<void> {
  const child = run(command, commandArgs)
  child.stdout?.resume()
  const code = await new Promise<number | null>((resolve) => child.on('exit', resolve))
  if (code !== 0) throw new Error(`${command} ${commandArgs.join(' ')} exited with ${code}`)
}

async function startServer(): Promise<ChildProcess> {
  // 直接執行 vite，不經過 npx：kill() 才會關到伺服器本身，下一次啟動不會撞到 Vite 的 preview 鎖。
  const server = run('node_modules/.bin/vite', [
    'preview',
    '--outDir',
    'bench/dist',
    '--port',
    String(PORT),
    '--strictPort',
  ])
  server.stdout?.resume()
  for (let i = 0; i < 50; i++) {
    try {
      const response = await fetch(`http://localhost:${PORT}/`)
      if (response.ok) return server
    } catch {
      // 還沒啟動。
    }
    await sleep(200)
  }
  server.kill()
  throw new Error('Preview server did not start')
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** 量測段內依序使用的搜尋字。空字串是清除搜尋。 */
const SEARCH_WORDS = ['timeout', 'error', 'warn', '']

/**
 * 每隔 `everyMs` 換一次搜尋字。只在 `totalMs` 之內換，結尾那一刻不換，
 * 所以每一次換字都落在量測段裡（頁面取樣與 Node 計時有最多 1 秒的誤差）。
 */
async function typeQueries(page: Page, everyMs: number, totalMs: number): Promise<void> {
  const changes = Math.ceil(totalMs / everyMs) - 1
  for (let step = 0; step < changes; step++) {
    await sleep(everyMs)
    await page.locator('[data-test=search]').fill(SEARCH_WORDS[step % SEARCH_WORDS.length] ?? '')
  }
}

const withTimeout = <T>(promise: Promise<T>, ms: number): Promise<T | undefined> =>
  Promise.race([promise, new Promise<undefined>((resolve) => setTimeout(resolve, ms))])

const lastSample = (samples: Sample[]): Sample | undefined => samples[samples.length - 1]

/** 這組設定送給頁面的參數：`--params` 先套用，設定本身的值覆蓋它。 */
function paramsOf(config: Config): Record<string, string> {
  return { ...Object.fromEntries(new URLSearchParams(args.params)), ...config.query }
}

/** 顯示用的名稱，依實際生效的策略命名（`--only` 仍用設定名稱篩選）。 */
function labelOf(config: Config): string {
  const naive = naiveStrategies(readStrategies(new URLSearchParams(paramsOf(config))))
  return naive.length === 0 ? '全部優化' : `預設（直覺寫法：${naive.join(', ')}）`
}

async function measure(browser: Browser, config: Config, rate: number): Promise<RunResult> {
  const context = await browser.newContext({ viewport: VIEWPORT })
  const page = await context.newPage()
  if (cpuThrottle > 1) {
    const cdp = await context.newCDPSession(page)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpuThrottle })
  }

  const samples: Sample[] = []
  await page.exposeFunction('__benchPush', (sample: Sample) => {
    samples.push(sample)
  })
  await page.addInitScript({ content: PUSHER })

  const query = new URLSearchParams({
    ...paramsOf(config),
    rate: String(rate),
    seed: String(SEED),
    guard: 'off',
  })
  await page.goto(`http://localhost:${PORT}/?${query}`)
  const clickedAt = Date.now()
  await page.locator('[data-test=toggle]').click()

  // 預熱：等 buffer 填到目標行數，或等到上限為止（有些設定永遠填不滿，例如直覺寫法的渲染太慢）。
  const reached = () => (lastSample(samples)?.bufferLines ?? 0) >= fillLines
  while (!reached() && Date.now() - clickedAt < warmupMaxMs) await sleep(250)

  const start = lastSample(samples)
  if (!start) {
    await withTimeout(context.close(), 10_000)
    throw new Error(`No samples from ${config.name} at ${rate} lines/s`)
  }
  const warmupSeconds = (Date.now() - clickedAt) / 1_000
  const t0 = start.now
  const t1 = t0 + durationMs
  // 搜尋字的變動與量測同時進行。錯誤留到下面 await 時才丟出，
  // 不會在等待途中變成沒有人接的 rejection（那會直接結束程序，預覽伺服器也不會被關掉）。
  const typing: Promise<unknown> =
    searchEveryMs > 0
      ? typeQueries(page, searchEveryMs, durationMs).then(
          () => undefined,
          (error: unknown) => error,
        )
      : Promise.resolve(undefined)

  // 等到量測段之後至少再收到一次推送，確保這段的幀與 long task 都已經送到。
  const deadline = Date.now() + durationMs + 30_000
  while ((lastSample(samples)?.now ?? 0) < t1 + PUSH_INTERVAL_MS && Date.now() < deadline) {
    await sleep(250)
  }
  const complete = (lastSample(samples)?.now ?? 0) >= t1 + PUSH_INTERVAL_MS

  const typingError = await typing
  if (typingError !== undefined) throw typingError

  // 頁面還回應時做一次 GC，讓 heap 數字是真正留住的記憶體，而不是還沒回收的部分。
  const gcHeap = await withTimeout(
    page.evaluate(() => {
      const scope = globalThis as { gc?: () => void }
      scope.gc?.()
      return (performance as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? null
    }),
    5_000,
  )
  await withTimeout(context.close(), 10_000)

  // 只取量測段（t0 到 t1）的資料。
  const frameTimes = samples
    .flatMap((sample) => sample.frames)
    .filter((time) => time >= t0 && time <= t1)
  const gaps: number[] = []
  for (let i = 1; i < frameTimes.length; i++) {
    gaps.push((frameTimes[i] as number) - (frameTimes[i - 1] as number))
  }
  gaps.sort((a, b) => a - b)

  const tasks = samples
    .flatMap((sample) => sample.longTasks)
    .filter((task) => task.start >= t0 && task.start <= t1)

  const end = [...samples].reverse().find((sample) => sample.now <= t1) ?? start
  const elapsedSeconds = (end.now - start.now) / 1_000
  const heapBytes = gcHeap !== undefined ? gcHeap : end.heapBytes

  return {
    bufferAtStart: start.bufferLines,
    reachedFill: start.bufferLines >= fillLines,
    warmupSeconds,
    complete,
    frameCount: frameTimes.length,
    frameP50: gaps.length ? percentile(gaps, 0.5) : null,
    frameP95: gaps.length ? percentile(gaps, 0.95) : null,
    frameMax: gaps.length ? (gaps[gaps.length - 1] as number) : null,
    longTasks: tasks.length,
    longTaskMs: tasks.reduce((sum, task) => sum + task.duration, 0),
    writtenPerSecond:
      elapsedSeconds > 0 ? (end.linesWritten - start.linesWritten) / elapsedSeconds : null,
    heapMb: heapBytes === null || heapBytes === undefined ? null : heapBytes / 1_048_576,
    heapAfterGc: gcHeap !== undefined,
    domNodes: end.domNodes,
    guardLimitSeconds: end.guardLimitReachedMs === null ? null : end.guardLimitReachedMs / 1_000,
  }
}

function median(values: (number | null)[]): number | null {
  const present = values.filter((value): value is number => value !== null).sort((a, b) => a - b)
  if (present.length === 0) return null
  const mid = Math.floor(present.length / 2)
  return present.length % 2 ? present[mid]! : (present[mid - 1]! + present[mid]!) / 2
}

function fmt(value: number | null, digits = 0, suffix = ''): string {
  if (value === null) return 'n/a'
  return value.toLocaleString('en-US', { maximumFractionDigits: digits }) + suffix
}

/** 結果檔要能追溯到程式版本；工作區有未提交的改動時標出來。 */
function codeVersion(): string {
  try {
    const head = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim()
    const dirty = execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim() !== ''
    return dirty ? `${head}（工作區有未提交的改動）` : head
  } catch {
    return '未知（不在 git 倉庫內）'
  }
}

async function main(): Promise<void> {
  // 開始量測前記下程式版本，量測途中工作區的改動不會改變這個結果檔的版本。
  const version = codeVersion()
  if (version.includes('工作區有未提交的改動')) {
    console.log('注意：工作區有未提交的改動。結果會標上這個版本，但 bench:publish 不會收進文件。')
  }
  const awake = keepAwake()
  if (!args['skip-build']) {
    console.log('以 bench 模式 build app…')
    await exec('npx', [
      'vite',
      'build',
      '--mode',
      'bench',
      '--outDir',
      'bench/dist',
      '--emptyOutDir',
    ])
  }
  const server = await startServer()
  const browser = await chromium.launch({
    headless: !args.headed,
    args: ['--enable-precise-memory-info', '--js-flags=--expose-gc'],
  })

  const browserVersion = browser.version()
  const configs = buildMatrix()
  const rows: string[] = []
  const raw: unknown[] = []
  const used = { notFull: false, incomplete: false, heapNotCollected: false }
  try {
    for (const config of configs) {
      for (const rate of rates) {
        const results: RunResult[] = []
        for (let i = 0; i < runs; i++) {
          process.stdout.write(`${labelOf(config)} @ ${rate} 行/秒，第 ${i + 1}/${runs} 次… `)
          const result = await measure(browser, config, rate)
          results.push(result)
          console.log(
            `量測開始時緩衝 ${fmt(result.bufferAtStart)} 行（預熱 ${fmt(result.warmupSeconds, 0)} 秒），` +
              `幀 p95 ${fmt(result.frameP95, 1)} ms，寫入 ${fmt(result.writtenPerSecond, 0)} 行/秒`,
          )
        }
        raw.push({
          label: labelOf(config),
          strategies: readStrategies(new URLSearchParams(paramsOf(config))),
          config,
          rate,
          results,
        })

        const column = (pick: (result: RunResult) => number | null) => median(results.map(pick))
        const buffer = column((result) => result.bufferAtStart)
        const notFull = results.some((result) => !result.reachedFill) ? ' ‡' : ''
        const incomplete = results.some((result) => !result.complete) ? ' §' : ''
        const heapNotCollected = results.some((result) => !result.heapAfterGc) ? ' †' : ''
        used.notFull ||= notFull !== ''
        used.incomplete ||= incomplete !== ''
        used.heapNotCollected ||= heapNotCollected !== ''
        rows.push(
          `| ${labelOf(config)} | ${fmt(rate)} | ${fmt(buffer)}${notFull} | ${fmt(
            column((result) => result.warmupSeconds),
            0,
            ' 秒',
          )} | ${fmt(column((result) => result.frameCount))} | ${fmt(
            column((result) => result.frameP50),
            1,
            ' ms',
          )} | ${fmt(
            column((result) => result.frameP95),
            1,
            ' ms',
          )}${incomplete} | ${fmt(
            column((result) => result.frameMax),
            0,
            ' ms',
          )} | ${fmt(column((result) => result.longTasks))} / ${fmt(
            column((result) => result.longTaskMs),
            0,
            ' ms',
          )} | ${fmt(
            column((result) => result.heapMb),
            0,
            ' MB',
          )}${heapNotCollected} | ${fmt(column((result) => result.domNodes))} | ${fmt(column((result) => result.writtenPerSecond))} | ${fmt(
            column((result) => result.guardLimitSeconds),
            1,
            ' s',
          )} |`,
        )
      }
    }
  } finally {
    await browser.close()
    server.kill()
    awake?.kill()
  }

  const conditions = [
    `- 日期：${new Date().toISOString().slice(0, 10)}`,
    `- 機器：${cpus()[0]?.model ?? '未知'} × ${cpus().length}，${platform()} ${release()}`,
    `- 程式版本：${version}`,
    `- 瀏覽器：Chromium ${browserVersion}${args.headed ? '' : '（headless）'}`,
    `- CPU 降速：${cpuThrottle > 1 ? `${cpuThrottle}×` : '無'}`,
    ...(args.params ? [`- 額外參數：\`${args.params}\``] : []),
    ...(searchEveryMs > 0
      ? [
          `- 量測段內每 ${args['search-every']} 秒換一次搜尋字（${SEARCH_WORDS.map((word) => word || '清除').join(' → ')}，依序循環）`,
        ]
      : []),
    `- 量測方式：先等 buffer 達到 ${fmt(fillLines)} 行（最多等 ${args['warmup-max']} 秒），再量 ${args.duration} 秒。只計入量測段的幀時間、long task 與寫入速率`,
    `- 每個數字是 ${runs} 次執行的中位數，seed ${SEED}，guard=off，視窗 ${VIEWPORT.width}×${VIEWPORT.height}，效能面板開啟`,
    '- 這個表是單次量測的中位數。文件裡的數字請用 `npm run bench:publish` 與 `npm run bench:write` 產生，不要從這個表抄。',
  ]
  const table = [
    '| 設定 | 行/秒 | 量測開始時緩衝 | 預熱 | 幀數 | 幀 p50 | 幀 p95 | 最長幀 | Long task | JS heap | DOM 節點 | 實際寫入（行/秒） | 到 5 萬行 |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
    ...rows,
  ]
  const footnotes = [
    used.notFull && '‡ 預熱到上限時 buffer 還沒到 `--fill` 行，量測是在較小的 buffer 上進行的。',
    used.incomplete && '§ 量測段結束後頁面沒有送出足夠的取樣，幀數可能不完整。',
    used.heapNotCollected &&
      '† 頁面太忙沒有回應，heap 是在沒有強制 GC 的情況下讀到的，含尚未回收的垃圾。',
  ].filter((note): note is string => typeof note === 'string')
  const markdown = [...conditions, '', ...table, '', ...footnotes, ''].join('\n')
  console.log(`\n${markdown}`)

  await mkdir('bench/results', { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  await writeFile(`bench/results/${stamp}.md`, markdown)
  await writeFile(
    `bench/results/${stamp}.json`,
    JSON.stringify({ version, args, conditions, raw }, null, 2),
  )
  console.log(`已儲存 bench/results/${stamp}.md`)
}

await main()
