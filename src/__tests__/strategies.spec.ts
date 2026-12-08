import { describe, expect, it } from 'vitest'
import {
  STRATEGY_NAMES,
  defaultStrategy,
  defaultStrategies,
  hasNaiveStrategy,
  isImplemented,
  naiveStrategies,
  readGuardEnabled,
  readStrategies,
  writeStrategies,
} from '../strategies'

describe('strategies', () => {
  it('uses the defaults for an empty URL', () => {
    const strategies = readStrategies(new URLSearchParams())
    for (const name of STRATEGY_NAMES) expect(strategies[name]).toBe(defaultStrategy(name))
  })

  it('reads known values from the URL', () => {
    const strategies = readStrategies(new URLSearchParams('render=all&write=each'))
    expect(strategies.render).toBe('all')
    expect(strategies.write).toBe('each')
  })

  it('falls back to the default for unknown values', () => {
    const strategies = readStrategies(new URLSearchParams('render=fancy&buffer='))
    expect(strategies.render).toBe(defaultStrategy('render'))
    expect(strategies.buffer).toBe(defaultStrategy('buffer'))
  })

  it('parses in the worker by default, and main is the straightforward option', () => {
    expect(isImplemented('parse', 'worker')).toBe(true)
    expect(defaultStrategy('parse')).toBe('worker')
    expect(readStrategies(new URLSearchParams('parse=main')).parse).toBe('main')
    expect(hasNaiveStrategy(readStrategies(new URLSearchParams('parse=main')))).toBe(true)
    expect(hasNaiveStrategy(readStrategies(new URLSearchParams()))).toBe(false)
  })

  it('writes only non-default values and keeps unrelated keys', () => {
    const search = new URLSearchParams('rate=5000&render=all')
    writeStrategies(search, defaultStrategies())
    expect(search.toString()).toBe('rate=5000')
  })

  it('reports when any straightforward strategy is on', () => {
    expect(hasNaiveStrategy(readStrategies(new URLSearchParams('render=all')))).toBe(true)
    expect(naiveStrategies(readStrategies(new URLSearchParams()))).not.toContain('parse')
  })

  it('keeps the guard on unless guard=off', () => {
    expect(readGuardEnabled(new URLSearchParams())).toBe(true)
    expect(readGuardEnabled(new URLSearchParams('guard=0'))).toBe(true)
    expect(readGuardEnabled(new URLSearchParams('guard=off'))).toBe(false)
  })
})
