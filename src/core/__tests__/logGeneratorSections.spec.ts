import { describe, expect, it } from 'vitest'
import { DEFAULT_PARAMS, normalizeParams } from '../generatorParams'
import { LogGenerator } from '../logGenerator'
import type { LogLine } from '../logLine'
import { SECTION_END, SECTION_START } from '../sections'

const withSections = (sectionLines: number) => normalizeParams({ ...DEFAULT_PARAMS, sectionLines })

const textsOf = (lines: readonly LogLine[]) => lines.map((line) => line.text)

describe('LogGenerator with sections', () => {
  it('puts a start marker, the lines, then an end marker, one section after another', () => {
    const texts = textsOf(new LogGenerator(withSections(10)).next(24, 0, 2_400))
    expect(texts[0]).toBe(`${SECTION_START} checkout #1`)
    expect(texts.slice(1, 11).some((text) => text.startsWith('::'))).toBe(false)
    expect(texts[11]).toBe(SECTION_END)
    expect(texts[12]).toBe(`${SECTION_START} install #2`)
    expect(texts[23]).toBe(SECTION_END)
  })

  it('gives markers sequence numbers like any other line', () => {
    const lines = new LogGenerator(withSections(10)).next(24, 0, 2_400)
    expect(lines.map((line) => line.seq)).toEqual(Array.from({ length: 24 }, (_, i) => i))
  })

  it('makes some sections failing and some clean', () => {
    // ERROR 的權重調高，含錯誤的區段幾乎一定會有 ERROR 行，讓結果不依賴運氣。
    const params = normalizeParams({
      ...DEFAULT_PARAMS,
      sectionLines: 10,
      levels: { ERROR: 1, WARN: 0, INFO: 1, DEBUG: 0 },
    })
    const lines = new LogGenerator(params).next(10 * 40 + 80, 0, 10_000)
    const failing: boolean[] = []
    let current = false
    for (const line of lines) {
      if (line.text.startsWith(SECTION_START)) current = false
      else if (line.text === SECTION_END) failing.push(current)
      else if (line.level === 'ERROR') current = true
    }
    expect(failing.length).toBeGreaterThan(20)
    expect(failing.some(Boolean)).toBe(true)
    expect(failing.some((hasError) => !hasError)).toBe(true)
  })

  it('names the sections from a fixed list and numbers them', () => {
    const texts = textsOf(new LogGenerator(withSections(10)).next(12 * 9, 0, 1_080))
    const starts = texts.filter((text) => text.startsWith(SECTION_START))
    expect(starts).toHaveLength(9)
    expect(starts[0]).toBe(`${SECTION_START} checkout #1`)
    expect(starts[1]).toBe(`${SECTION_START} install #2`)
    expect(starts[8]).toBe(`${SECTION_START} checkout #9`)
  })

  it('writes no markers when sections are off', () => {
    const texts = textsOf(new LogGenerator(normalizeParams(DEFAULT_PARAMS)).next(200, 0, 2_000))
    expect(texts.some((text) => text.startsWith('::'))).toBe(false)
  })

  it('ends an open section when sections are switched off in the middle of it', () => {
    const generator = new LogGenerator(withSections(10))
    const first = textsOf(generator.next(5, 0, 500))
    expect(first[0]).toBe(`${SECTION_START} checkout #1`)
    generator.setParams(normalizeParams({ ...DEFAULT_PARAMS, sectionLines: 0 }))
    const after = textsOf(generator.next(2, 500, 700))
    expect(after[0]).toBe(SECTION_END)
    expect(after[1]?.startsWith('::')).toBe(false)
  })

  it('starts the sections over after a reset', () => {
    const generator = new LogGenerator(withSections(10))
    generator.next(12, 0, 1_200)
    generator.reset()
    const lines = generator.next(12, 0, 1_200)
    expect(lines[0]).toMatchObject({ seq: 0, text: `${SECTION_START} checkout #1` })
  })
})
