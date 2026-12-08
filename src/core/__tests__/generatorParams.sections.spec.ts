import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PARAMS,
  normalizeParams,
  readGeneratorParams,
  SECTION_LINES_MAX,
  writeGeneratorParams,
} from '../generatorParams'

describe('sectionLines', () => {
  it('is off by default', () => {
    expect(DEFAULT_PARAMS.sectionLines).toBe(0)
    expect(normalizeParams().sectionLines).toBe(0)
  })

  it.each([
    [-5, 0],
    [0, 0],
    [4, 10],
    [10, 10],
    [1_234.6, 1_235],
    [1e9, SECTION_LINES_MAX],
  ])('normalizes %p to %p', (input, expected) => {
    expect(normalizeParams({ sectionLines: input }).sectionLines).toBe(expected)
  })

  it('reads the sections parameter from the URL', () => {
    expect(readGeneratorParams(new URLSearchParams('sections=1000')).sectionLines).toBe(1_000)
  })

  it('writes it only when it differs from the default', () => {
    const search = new URLSearchParams()
    writeGeneratorParams(search, normalizeParams({ ...DEFAULT_PARAMS }))
    expect(search.has('sections')).toBe(false)

    writeGeneratorParams(search, normalizeParams({ ...DEFAULT_PARAMS, sectionLines: 1_000 }))
    expect(search.get('sections')).toBe('1000')
  })
})
