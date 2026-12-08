import { describe, expect, it } from 'vitest'
import { FilteredIndex } from '../filteredIndex'
import { createMatcher, type LineMatcher } from '../logFilter'
import { LOG_LEVELS, type LogLine } from '../logLine'

const errors = createMatcher({ levels: ['ERROR'], query: '' })
const everything = createMatcher({ levels: LOG_LEVELS, query: '' })

function makeLine(seq: number): LogLine {
  return { seq, ts: 0, level: LOG_LEVELS[seq % 4]!, text: `line ${seq}` }
}

/** 模擬 buffer：可以在尾端加行、從前面截斷、清空。 */
class FakeBuffer {
  lines: LogLine[] = []
  dropped = 0
  private next = 0

  append(count: number): void {
    for (let i = 0; i < count; i++) this.lines.push(makeLine(this.next++))
  }
  trim(count: number): void {
    this.lines.splice(0, count)
    this.dropped += count
  }
  /** 清空後 seq 繼續往上數，新行的內容才會和舊行不同。 */
  clear(): void {
    this.lines = []
    this.dropped = 0
  }
}

/** 從索引讀出的行。 */
function shown(index: FilteredIndex, buffer: FakeBuffer): number[] {
  return Array.from({ length: index.length }, (_, i) => buffer.lines[index.bufferIndexAt(i)!]!.seq)
}

const expected = (buffer: FakeBuffer, match: LineMatcher) =>
  buffer.lines.filter(match).map((line) => line.seq)

describe('FilteredIndex', () => {
  it('scans only the new lines on each sync', () => {
    const buffer = new FakeBuffer()
    let calls = 0
    const index = new FilteredIndex((line) => {
      calls++
      return errors(line)
    })
    buffer.append(1_000)
    index.sync(buffer.lines, buffer.dropped)
    expect(calls).toBe(1_000)
    buffer.append(10)
    index.sync(buffer.lines, buffer.dropped)
    expect(calls).toBe(1_010)
    expect(shown(index, buffer)).toEqual(expected(buffer, errors))
  })

  it('does nothing when called again without new lines', () => {
    const buffer = new FakeBuffer()
    let calls = 0
    const index = new FilteredIndex(() => (calls++, true))
    buffer.append(5)
    index.sync(buffer.lines, buffer.dropped)
    index.sync(buffer.lines, buffer.dropped)
    expect(calls).toBe(5)
    expect(index.length).toBe(5)
  })

  it('follows the buffer when older lines are trimmed', () => {
    const buffer = new FakeBuffer()
    const index = new FilteredIndex(errors)
    buffer.append(100)
    index.sync(buffer.lines, buffer.dropped)
    buffer.append(20)
    buffer.trim(30)
    const removed = index.sync(buffer.lines, buffer.dropped)
    // 0..29 之間有 8 行 ERROR（seq 0, 4, …, 28）。
    expect(removed).toBe(8)
    expect(shown(index, buffer)).toEqual(expected(buffer, errors))
  })

  it('handles a trim that removes lines it never scanned', () => {
    const buffer = new FakeBuffer()
    const index = new FilteredIndex(everything)
    buffer.append(10)
    index.sync(buffer.lines, buffer.dropped)
    buffer.append(50)
    buffer.trim(40)
    index.sync(buffer.lines, buffer.dropped)
    expect(shown(index, buffer)).toEqual(expected(buffer, everything))
  })

  it('rescans everything when the criteria change', () => {
    const buffer = new FakeBuffer()
    const index = new FilteredIndex(errors)
    buffer.append(200)
    buffer.trim(50)
    index.sync(buffer.lines, buffer.dropped)
    const keyword = createMatcher({ levels: LOG_LEVELS, query: 'line 1' })
    index.setMatcher(keyword)
    index.sync(buffer.lines, buffer.dropped)
    expect(shown(index, buffer)).toEqual(expected(buffer, keyword))
  })

  it('starts over when the buffer is cleared', () => {
    const buffer = new FakeBuffer()
    const index = new FilteredIndex(everything)
    buffer.append(100)
    buffer.trim(10)
    index.sync(buffer.lines, buffer.dropped)
    buffer.clear()
    index.sync(buffer.lines, buffer.dropped)
    expect(index.length).toBe(0)
    buffer.append(3)
    index.sync(buffer.lines, buffer.dropped)
    expect(shown(index, buffer)).toEqual([100, 101, 102])
  })

  it('notices a clear even when new lines arrived before the next sync', () => {
    const buffer = new FakeBuffer()
    const index = new FilteredIndex(errors)
    buffer.append(10)
    index.sync(buffer.lines, buffer.dropped)
    buffer.clear()
    buffer.append(15)
    index.sync(buffer.lines, buffer.dropped)
    expect(shown(index, buffer)).toEqual([12, 16, 20, 24])
  })

  it('stays equal to a full filter through random appends and trims', () => {
    let seed = 7
    const random = () => (seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31) / 2 ** 31
    const buffer = new FakeBuffer()
    const match = createMatcher({ levels: ['ERROR', 'DEBUG'], query: '3' })
    const index = new FilteredIndex(match)
    for (let step = 0; step < 300; step++) {
      buffer.append(Math.floor(random() * 50))
      if (random() < 0.3) buffer.trim(Math.floor(random() * buffer.lines.length))
      if (random() < 0.05) {
        buffer.clear()
        buffer.append(Math.floor(random() * 80))
      }
      index.sync(buffer.lines, buffer.dropped)
      expect(shown(index, buffer)).toEqual(expected(buffer, match))
    }
  })
})
