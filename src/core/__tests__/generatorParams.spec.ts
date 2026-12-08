import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PARAMS,
  RATE_MAX,
  RATE_MIN,
  normalizeParams,
  readGeneratorParams,
  writeGeneratorParams,
} from '../generatorParams'

describe('generator params', () => {
  it('uses the defaults for an empty URL', () => {
    expect(readGeneratorParams(new URLSearchParams())).toEqual(DEFAULT_PARAMS)
  })

  it('reads values from the URL', () => {
    const params = readGeneratorParams(
      new URLSearchParams('rate=10000&seed=7&burst=1&levels=5,5,80,10&long=0.01'),
    )
    expect(params.rate).toBe(10_000)
    expect(params.seed).toBe(7)
    expect(params.burst).toBe(true)
    expect(params.levels).toEqual({ ERROR: 5, WARN: 5, INFO: 80, DEBUG: 10 })
    expect(params.longLineRatio).toBe(0.01)
  })

  it('clamps out-of-range values and ignores invalid ones', () => {
    const params = readGeneratorParams(
      new URLSearchParams('rate=999999&seed=abc&ansi=-1&longLen=50000&levels=1,2'),
    )
    expect(params.rate).toBe(RATE_MAX)
    expect(params.seed).toBe(DEFAULT_PARAMS.seed)
    expect(params.ansiRatio).toBe(0)
    expect(params.longLineLength).toBe(10_000)
    expect(params.levels).toEqual(DEFAULT_PARAMS.levels)
    expect(normalizeParams({ rate: 1 }).rate).toBe(RATE_MIN)
  })

  it('falls back to the default levels when every weight is zero', () => {
    expect(readGeneratorParams(new URLSearchParams('levels=0,0,0,0')).levels).toEqual(
      DEFAULT_PARAMS.levels,
    )
  })

  it('writes only changed values and keeps unrelated keys', () => {
    const search = new URLSearchParams('render=all')
    writeGeneratorParams(search, normalizeParams({ rate: 5_000, burst: true }))
    expect(search.toString()).toBe('render=all&rate=5000&burst=1')
    writeGeneratorParams(search, normalizeParams())
    expect(search.toString()).toBe('render=all')
  })

  it('round-trips through the URL', () => {
    const params = normalizeParams({
      rate: 25_000,
      seed: 123,
      levels: { ERROR: 10, WARN: 10, INFO: 40, DEBUG: 40 },
      ansiRatio: 0.5,
      burst: true,
      burstLines: 20_000,
    })
    const search = new URLSearchParams()
    writeGeneratorParams(search, params)
    expect(readGeneratorParams(search)).toEqual(params)
  })
})
