import { describe, expect, it } from 'vitest'
import type { FilterCriteria } from '@/core/logFilter'
import { LOG_LEVELS, type LogLine } from '@/core/logLine'
import { FilterCore } from '../filterCore'
import type { FromFilterWorker, ToFilterWorker } from '../filterProtocol'

const everything: FilterCriteria = { levels: LOG_LEVELS, query: '' }

const line = (seq: number, text: string, level: LogLine['level'] = 'INFO'): LogLine => ({
  seq,
  ts: 0,
  level,
  text,
})

function positions(result: FromFilterWorker): number[] {
  return Array.from(result.positions)
}

/** 送出一則訊息，預期只產生一則結果（測試只用一個視圖時）。 */
function send(core: FilterCore, message: ToFilterWorker): FromFilterWorker {
  const replies = core.handle(message)
  expect(replies).toHaveLength(1)
  return replies[0] as FromFilterWorker
}

describe('FilterCore', () => {
  it('沒有條件限制時，每一行都是符合行；增量結果只含新進的位置', () => {
    const core = new FilterCore()
    send(core, { type: 'criteria', view: 0, gen: 1, criteria: everything })
    const first = send(core, {
      type: 'lines',
      dropped: 0,
      lines: [line(0, 'a'), line(1, 'b'), line(2, 'c')],
    })
    expect(first).toMatchObject({ view: 0, gen: 1, reset: false, removed: 0 })
    expect(positions(first)).toEqual([0, 1, 2])

    const second = send(core, { type: 'lines', dropped: 0, lines: [line(3, 'd')] })
    expect(positions(second)).toEqual([3])
  })

  it('比對忽略色碼，和主執行緒的篩選一致', () => {
    const core = new FilterCore()
    send(core, {
      type: 'criteria',
      view: 0,
      gen: 1,
      criteria: { levels: LOG_LEVELS, query: 'err' },
    })
    const result = send(core, {
      type: 'lines',
      dropped: 0,
      lines: [
        line(0, '\u001b[31merr\u001b[0m or'),
        line(1, 'plain'),
        line(2, '\u001b[31m31\u001b[0m'),
      ],
    })
    expect(positions(result)).toEqual([0])
  })

  it('截斷時回報從前面移除的符合行數，並只回傳新增的位置', () => {
    const core = new FilterCore()
    send(core, { type: 'criteria', view: 0, gen: 1, criteria: everything })
    send(core, {
      type: 'lines',
      dropped: 0,
      lines: [line(0, 'a'), line(1, 'b'), line(2, 'c'), line(3, 'd'), line(4, 'e')],
    })
    // 前三行被截斷，新行接在後面。
    const result = send(core, { type: 'lines', dropped: 3, lines: [line(5, 'f')] })
    expect(result.removed).toBe(3)
    expect(positions(result)).toEqual([5])
  })

  it('換條件時整份重掃，結果取代舊的', () => {
    const core = new FilterCore()
    send(core, { type: 'criteria', view: 0, gen: 1, criteria: everything })
    send(core, {
      type: 'lines',
      dropped: 0,
      lines: [line(0, 'timeout'), line(1, 'ok'), line(2, 'timeout again')],
    })
    const result = send(core, {
      type: 'criteria',
      view: 0,
      gen: 2,
      criteria: { levels: LOG_LEVELS, query: 'timeout' },
    })
    expect(result).toMatchObject({ gen: 2, reset: true, removed: 0 })
    expect(positions(result)).toEqual([0, 2])
  })

  it('等級不在條件內的行不會出現在結果裡', () => {
    const core = new FilterCore()
    send(core, {
      type: 'criteria',
      view: 0,
      gen: 1,
      criteria: { levels: ['ERROR'], query: '' },
    })
    const result = send(core, {
      type: 'lines',
      dropped: 0,
      lines: [line(0, 'a', 'INFO'), line(1, 'b', 'ERROR')],
    })
    expect(positions(result)).toEqual([1])
  })

  it('reset 清空副本與索引，重送條件後從空的結果重新開始', () => {
    const core = new FilterCore()
    send(core, { type: 'criteria', view: 0, gen: 1, criteria: everything })
    send(core, { type: 'lines', dropped: 0, lines: [line(0, 'a'), line(1, 'b')] })
    expect(core.handle({ type: 'reset' })).toEqual([])

    const restarted = send(core, { type: 'criteria', view: 0, gen: 2, criteria: everything })
    expect(restarted).toMatchObject({ gen: 2, reset: true })
    expect(positions(restarted)).toEqual([])

    const after = send(core, { type: 'lines', dropped: 0, lines: [line(0, 'c')] })
    expect(positions(after)).toEqual([0])
  })

  it('截斷數超過副本的長度時（中間的行沒有送達）仍然正確', () => {
    const core = new FilterCore()
    send(core, { type: 'criteria', view: 0, gen: 1, criteria: everything })
    send(core, { type: 'lines', dropped: 0, lines: [line(0, 'a'), line(1, 'b')] })
    const result = send(core, { type: 'lines', dropped: 10, lines: [line(10, 'k')] })
    expect(result.removed).toBe(2)
    expect(positions(result)).toEqual([10])
  })

  it('多個視圖共用同一份副本，各自的條件與結果互不影響', () => {
    const core = new FilterCore()
    core.handle({ type: 'criteria', view: 0, gen: 1, criteria: everything })
    core.handle({ type: 'criteria', view: 1, gen: 1, criteria: { levels: ['ERROR'], query: '' } })

    const replies = core.handle({
      type: 'lines',
      dropped: 0,
      lines: [line(0, 'a', 'INFO'), line(1, 'b', 'ERROR')],
    })
    expect(replies.map((reply) => reply.view)).toEqual([0, 1])
    expect(positions(replies[0] as FromFilterWorker)).toEqual([0, 1])
    expect(positions(replies[1] as FromFilterWorker)).toEqual([1])
  })
})
