import { describe, expect, it } from 'vitest'
import { FOOTNOTES, findGroup, formatInspection, formatRange, renderTable } from './render.ts'
import { syncBlocks } from './docs.ts'
import {
  SLEEP_SLACK_SECONDS,
  buildSnapshot,
  type NamedResult,
  type RawRun,
  type ResultFile,
  type Snapshot,
} from './snapshot.ts'

const CLEAN = 'abc1234'

function run(overrides: Partial<RawRun> = {}): RawRun {
  return {
    bufferAtStart: 300_000,
    reachedFill: true,
    warmupSeconds: 30,
    complete: true,
    frameCount: 1_800,
    frameP50: 16.7,
    frameP95: 16.8,
    frameMax: 33,
    longTasks: 0,
    longTaskMs: 0,
    writtenPerSecond: 10_000,
    heapMb: 60,
    heapAfterGc: true,
    domNodes: 500,
    guardLimitSeconds: null,
    ...overrides,
  }
}

function result(
  version: string | undefined,
  runs: Partial<RawRun>[],
  query: Record<string, string> = {},
): ResultFile {
  return {
    version,
    args: {
      fill: '300000',
      'warmup-max': '90',
      duration: '30',
      'cpu-throttle': '1',
      'search-every': '0',
      params: '',
    },
    raw: [{ rate: 10_000, results: runs, config: { query } }],
  }
}

const named = (name: string, file: ResultFile): NamedResult => ({ name, file })

/** 測試用的 snapshot：一個乾淨版本的預設組、一個其他版本、一個 render=all、一個帶額外參數的組。 */
function fixtureSnapshot(): Snapshot {
  return buildSnapshot([
    named('a.json', result(CLEAN, [run({ frameCount: 1_700 }), run({ frameCount: 1_800 })])),
    named('b.json', result('def5678', [run()])),
    named('c.json', result(CLEAN, [run()], { render: 'all' })),
    named('d.json', result(CLEAN, [run()], { q: 'timeout' })),
  ]).snapshot
}

describe('buildSnapshot', () => {
  it('同一條件的執行合成一組，範圍是最小到最大', () => {
    const { snapshot } = buildSnapshot([
      named('a.json', result(CLEAN, [run({ frameCount: 1_700 }), run({ frameCount: 1_800 })])),
    ])
    expect(snapshot.groups).toHaveLength(1)
    const [group] = snapshot.groups
    expect(group?.runs).toBe(2)
    expect(group?.measurements).toBe(1)
    expect(group?.ranges.frameCount).toEqual({ min: 1_700, max: 1_800 })
  })

  it('預熱超過上限加寬限的執行整筆排除，並計入排除次數', () => {
    const { snapshot } = buildSnapshot([
      named(
        'a.json',
        result(CLEAN, [
          run({ warmupSeconds: 90 + SLEEP_SLACK_SECONDS + 1, bufferAtStart: 5_000 }),
          run({ frameCount: 1_790 }),
        ]),
      ),
    ])
    const [group] = snapshot.groups
    expect(group?.runs).toBe(1)
    expect(group?.excludedSleep).toBe(1)
    expect(group?.ranges.bufferAtStart).toEqual({ min: 300_000, max: 300_000 })
    expect(snapshot.excluded.sleep).toBe(1)
  })

  it('預熱正好在寬限以內的執行保留', () => {
    const { snapshot } = buildSnapshot([
      named('a.json', result(CLEAN, [run({ warmupSeconds: 90 + SLEEP_SLACK_SECONDS })])),
    ])
    expect(snapshot.groups[0]?.runs).toBe(1)
    expect(snapshot.excluded.sleep).toBe(0)
  })

  it('舊格式的執行（缺少幀數）不進組，計入 oldFormat', () => {
    const { snapshot } = buildSnapshot([named('a.json', result(CLEAN, [{ warmupSeconds: 30 }]))])
    expect(snapshot.groups).toHaveLength(0)
    expect(snapshot.excluded.oldFormat).toBe(1)
  })

  it('發佈時拒絕未記錄、有未提交改動、不是 commit 的版本', () => {
    const { problems } = buildSnapshot(
      [
        named('old.json', result(undefined, [run()])),
        named('dirty.json', result(`${CLEAN}（工作區有未提交的改動）`, [run()])),
        named('unknown.json', result('未知（不在 git 倉庫內）', [run()])),
        named('clean.json', result(CLEAN, [run()])),
      ],
      { strict: true },
    )
    expect(problems).toHaveLength(3)
    expect(problems.some((problem) => problem.startsWith('clean.json'))).toBe(false)
  })

  it('非發佈模式保留所有版本，並分開成組', () => {
    const { snapshot, problems } = buildSnapshot([
      named('old.json', result(undefined, [run()])),
      named('clean.json', result(CLEAN, [run()])),
    ])
    expect(problems).toEqual([])
    expect(snapshot.versions).toEqual([CLEAN, '未記錄'].sort())
    expect(snapshot.groups).toHaveLength(2)
  })

  it('行/秒過濾只保留指定的速率', () => {
    const file: ResultFile = {
      ...result(CLEAN, []),
      raw: [
        { rate: 1_000, results: [run()], config: { query: {} } },
        { rate: 10_000, results: [run()], config: { query: {} } },
      ],
    }
    const { snapshot } = buildSnapshot([named('a.json', file)], { rate: 10_000 })
    expect(snapshot.groups.map((group) => group.rate)).toEqual([10_000])
  })

  it('額外參數進入 extras，策略依查詢字串推算', () => {
    const { snapshot } = buildSnapshot([
      named('a.json', result(CLEAN, [run()], { write: 'each', show: 'error,warn', q: 'timeout' })),
    ])
    const [group] = snapshot.groups
    expect(group?.strategies.write).toBe('each')
    expect(group?.extras).toEqual({ q: 'timeout', show: 'error,warn' })
    expect(group?.label).toBe('直覺寫法：write＋q=timeout&show=error,warn')
  })
})

describe('formatRange', () => {
  it('兩端相同只寫一個值，不同寫成範圍，沒有值寫破折號', () => {
    expect(formatRange({ min: 1_800, max: 1_800 })).toBe('1,800')
    expect(formatRange({ min: 1_796, max: 1_800 })).toBe('1,796–1,800')
    expect(formatRange({ min: 16.66, max: 16.8 }, 1)).toBe('16.7–16.8')
    expect(formatRange(null)).toBe('–')
  })

  it('顯示時才取位，不會因為先取整而多進位', () => {
    expect(formatRange({ min: 72.8496, max: 72.8496 }, 1)).toBe('72.8')
  })
})

describe('findGroup', () => {
  const snapshot = fixtureSnapshot()

  it('條件剛好對到一組時回傳該組', () => {
    expect(findGroup(snapshot, { version: 'def5678' }).version).toBe('def5678')
  })

  it('對到多組時拋錯，不挑一個', () => {
    expect(() => findGroup(snapshot, { rate: 10_000 })).toThrow('必須剛好對到一組')
  })

  it('對不到時拋錯', () => {
    expect(() => findGroup(snapshot, { rate: 1_000 })).toThrow('沒有任何一組符合')
  })

  it('extras 必須完全相同：空的 extras 不會對到帶額外參數的組', () => {
    const group = findGroup(snapshot, { version: CLEAN, render: 'virtual', extras: {} })
    expect(group.extras).toEqual({})
    expect(() => findGroup(snapshot, { version: CLEAN, render: 'virtual' })).toThrow(
      '必須剛好對到一組',
    )
  })

  it('不認識的欄位拋錯，避免拼錯的條件被忽略', () => {
    expect(() => findGroup(snapshot, { rat: 10_000 } as never)).toThrow('不認識的欄位')
  })
})

describe('renderTable', () => {
  it('每一列對到一組，名稱後附上次數，欄位依 cols 排列', () => {
    const lines = renderTable(
      {
        first: '設定',
        cols: ['rate', 'frames'],
        rows: [{ label: 'deep', match: { version: CLEAN, render: 'virtual', extras: {} } }],
      },
      fixtureSnapshot(),
    )
    expect(lines).toEqual(['| 設定 | 行/秒 | 幀數 |', '| --- | ---: | ---: |', '| deep（2 次） | 10,000 | 1,700–1,800 |'])
  })

  it('被排除的疑似睡眠執行會寫在名稱後面', () => {
    const snapshot = buildSnapshot([
      named(
        'a.json',
        result(CLEAN, [run({ warmupSeconds: 999 }), run()]),
      ),
    ]).snapshot
    const [line] = renderTable(
      { cols: ['rate'], rows: [{ match: { version: CLEAN } }] },
      snapshot,
    ).slice(2)
    expect(line).toBe('| 全部優化（1 次，另 1 次疑似睡眠已排除） | 10,000 |')
  })

  it('符號說明只在表格用到該符號、而且真的有執行帶著它時才輸出', () => {
    const partial = buildSnapshot([
      named('e.json', result('feedfac', [run({ reachedFill: false, bufferAtStart: 100_000 })])),
    ]).snapshot
    expect(
      renderTable({ cols: ['buffer'], rows: [{ match: { version: 'feedfac' } }] }, partial),
    ).toEqual([
      '| 設定（次數） | 量測開始時緩衝 |',
      '| --- | ---: |',
      '| 全部優化（1 次） | 100,000 ‡ |',
      '',
      FOOTNOTES.notFull,
    ])
    expect(renderTable({ cols: ['rate'], rows: [{ match: { version: 'feedfac' } }] }, partial)).toHaveLength(3)
  })

  it('找不到的條件會讓整個表格失敗', () => {
    expect(() =>
      renderTable({ cols: ['rate'], rows: [{ match: { version: 'nope' } }] }, fixtureSnapshot()),
    ).toThrow('沒有任何一組符合')
  })

  it('不認識的欄位拋錯', () => {
    expect(() =>
      renderTable({ cols: ['nope' as never], rows: [{ match: { version: 'def5678' } }] }, fixtureSnapshot()),
    ).toThrow('沒有這個欄位')
  })
})

describe('formatInspection', () => {
  it('列出所有組，並附上結果檔與排除的統計', () => {
    const snapshot = buildSnapshot([
      named('a.json', result(CLEAN, [run({ warmupSeconds: 999 }), run()])),
    ]).snapshot
    const text = formatInspection(snapshot)
    expect(text).toContain('| 條件 | 行/秒 |')
    expect(text).toContain('共 1 個結果檔、1 筆執行。')
    expect(text).toContain(`排除 1 筆疑似睡眠的執行`)
  })
})

describe('syncBlocks', () => {
  const snapshot = fixtureSnapshot()
  const spec = '{"cols":["rate"],"rows":[{"label":"deep","match":{"version":"abc1234","render":"virtual","extras":{}}}]}'
  const doc = `前文\n<!-- bench:begin ${spec} -->\n舊內容\n<!-- bench:end -->\n後文\n`

  it('沒有區塊的文件原樣保留', () => {
    expect(syncBlocks('沒有表格\n', snapshot, 'x.md')).toEqual({
      text: '沒有表格\n',
      blocks: 0,
      problems: [],
    })
  })

  it('依 snapshot 產生區塊內容，而且再同步一次結果不變', () => {
    const once = syncBlocks(doc, snapshot, 'x.md')
    expect(once.problems).toEqual([])
    expect(once.blocks).toBe(1)
    expect(once.text).toContain('| deep（2 次） | 10,000 |')
    expect(once.text).not.toContain('舊內容')
    expect(once.text.startsWith('前文\n')).toBe(true)
    expect(once.text.endsWith('後文\n')).toBe(true)
    expect(syncBlocks(once.text, snapshot, 'x.md').text).toBe(once.text)
  })

  it('內容與 snapshot 不一致時會改變文字（--check 據此失敗）', () => {
    expect(syncBlocks(doc, snapshot, 'x.md').text).not.toBe(doc)
  })

  it('還沒有 snapshot 時，有區塊就是問題', () => {
    const { problems } = syncBlocks(doc, null, 'x.md')
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain('bench:publish')
  })

  it('規格錯誤會回報，而且原文不被改寫', () => {
    const text = '<!-- bench:begin {"cols":[],"rows":[]} -->\n舊\n<!-- bench:end -->\n'
    const result = syncBlocks(text, snapshot, 'x.md')
    expect(result.problems).toHaveLength(1)
    expect(result.text).toBe(text)
  })

  it('條件對不到一組時回報問題，原文不被改寫', () => {
    const text = '<!-- bench:begin {"cols":["rate"],"rows":[{"match":{"version":"nope"}}]} -->\n<!-- bench:end -->\n'
    const result = syncBlocks(text, snapshot, 'x.md')
    expect(result.problems[0]).toContain('沒有任何一組符合')
    expect(result.text).toBe(text)
  })

  it('begin 與 end 數量不對會回報', () => {
    const result = syncBlocks('<!-- bench:begin {"cols":["rate"],"rows":[]} -->\n', snapshot, 'x.md')
    expect(result.problems.some((problem) => problem.includes('對不起來'))).toBe(true)
  })

  it('規格不在同一行、沒有對上完整區塊時回報，不會靜默略過', () => {
    const text = '<!-- bench:begin {"cols":["rate"],\n"rows":[]} -->\n<!-- bench:end -->\n'
    const result = syncBlocks(text, snapshot, 'x.md')
    expect(result.problems.some((problem) => problem.includes('只有 0 個是完整的區塊'))).toBe(true)
  })
})
