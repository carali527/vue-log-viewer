import { describe, expect, it } from 'vitest'
import { RATE_MAX, RATE_MIN } from '../generatorParams'
import { SLIDER_STEPS, rateToSlider, sliderToRate } from '../rateScale'

describe('rate slider scale', () => {
  it('maps the ends of the slider to the rate limits', () => {
    expect(sliderToRate(0)).toBe(RATE_MIN)
    expect(sliderToRate(SLIDER_STEPS)).toBe(RATE_MAX)
  })

  it('is logarithmic', () => {
    // 100 * 500^0.5 ≈ 2,236
    expect(sliderToRate(SLIDER_STEPS / 2)).toBe(2_200)
  })

  it('rounds to two significant digits', () => {
    for (let position = 0; position <= SLIDER_STEPS; position += 7) {
      const rate = sliderToRate(position)
      expect(String(rate).replace(/0+$/, '').length).toBeLessThanOrEqual(2)
    }
  })

  it('places a rate back on the same slider position', () => {
    for (const rate of [100, 1_000, 10_000, 50_000]) {
      expect(sliderToRate(rateToSlider(rate))).toBe(rate)
    }
  })
})
