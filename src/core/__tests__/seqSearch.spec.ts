import { describe, expect, it } from 'vitest'
import {
  indexOfSeq,
  jumpStatus,
  lowerBound,
  nextIndex,
  previousIndex,
  type SeqList,
} from '@/core/seqSearch'

/** 測試用：seq 可以不連續，和篩選後的結果一樣。 */
function list(seqs: number[]): SeqList {
  return {
    get length() {
      return seqs.length
    },
    at(index) {
      const seq = seqs[index]
      return seq === undefined ? undefined : { seq }
    },
  }
}

describe('lowerBound and indexOfSeq', () => {
  const seqs = list([2, 4, 6, 8])

  it('finds the first entry that is not smaller than the target', () => {
    expect(lowerBound(seqs, 1)).toBe(0)
    expect(lowerBound(seqs, 4)).toBe(1)
    expect(lowerBound(seqs, 5)).toBe(2)
    expect(lowerBound(seqs, 9)).toBe(4)
  })

  it('finds exact matches only', () => {
    expect(indexOfSeq(seqs, 6)).toBe(2)
    expect(indexOfSeq(seqs, 5)).toBeNull()
    expect(indexOfSeq(list([]), 0)).toBeNull()
  })
})

describe('next and previous', () => {
  const seqs = list([10, 20, 30])

  it('starts from the first and the last entry without a cursor', () => {
    expect(nextIndex(seqs, null)).toBe(0)
    expect(previousIndex(seqs, null)).toBe(2)
  })

  it('moves strictly past the cursor', () => {
    expect(nextIndex(seqs, 10)).toBe(1)
    expect(nextIndex(seqs, 15)).toBe(1)
    expect(previousIndex(seqs, 20)).toBe(0)
    expect(previousIndex(seqs, 25)).toBe(1)
  })

  it('stops at both ends instead of wrapping', () => {
    expect(nextIndex(seqs, 30)).toBeNull()
    expect(previousIndex(seqs, 10)).toBeNull()
    expect(nextIndex(list([]), null)).toBeNull()
    expect(previousIndex(list([]), null)).toBeNull()
  })

  it('handles a cursor before the first entry, as after truncation', () => {
    expect(nextIndex(seqs, 3)).toBe(0)
    expect(previousIndex(seqs, 3)).toBeNull()
  })
})

describe('jumpStatus', () => {
  const seqs = list([10, 20, 30])

  it('has no position before anything is selected', () => {
    expect(jumpStatus(seqs, null)).toEqual({
      count: 3,
      position: 0,
      canPrevious: true,
      canNext: true,
    })
  })

  it('counts the entries up to the selection', () => {
    expect(jumpStatus(seqs, { from: 20, to: 20 })).toEqual({
      count: 3,
      position: 2,
      canPrevious: true,
      canNext: true,
    })
  })

  it('disables the buttons at the ends', () => {
    expect(jumpStatus(seqs, { from: 30, to: 30 })).toMatchObject({
      position: 3,
      canPrevious: true,
      canNext: false,
    })
    expect(jumpStatus(seqs, { from: 10, to: 10 })).toMatchObject({
      position: 1,
      canPrevious: false,
      canNext: true,
    })
  })

  it('uses the end of a range for next and the start for previous', () => {
    expect(jumpStatus(seqs, { from: 10, to: 20 })).toMatchObject({
      position: 2,
      canPrevious: false,
      canNext: true,
    })
  })

  it('shows zero when the selection is before every entry', () => {
    expect(jumpStatus(seqs, { from: 1, to: 1 }).position).toBe(0)
  })
})
