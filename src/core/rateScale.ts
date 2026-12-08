import { RATE_MAX, RATE_MIN } from './generatorParams'

/** 滑桿位置從 0 到 SLIDER_STEPS。 */
export const SLIDER_STEPS = 1000

/**
 * 速度滑桿是對數刻度：100 到 1,000 行/秒和 10,000 到 50,000 佔一樣長的距離，
 * 低速也容易選。
 */
export function sliderToRate(position: number): number {
  const t = Math.min(1, Math.max(0, position / SLIDER_STEPS))
  const raw = RATE_MIN * (RATE_MAX / RATE_MIN) ** t
  return roundToTwoDigits(raw)
}

export function rateToSlider(rate: number): number {
  const clamped = Math.min(RATE_MAX, Math.max(RATE_MIN, rate))
  return Math.round((Math.log(clamped / RATE_MIN) / Math.log(RATE_MAX / RATE_MIN)) * SLIDER_STEPS)
}

/** 12,345 變成 12,000，顯示的數字好讀也好記。 */
function roundToTwoDigits(value: number): number {
  const magnitude = 10 ** Math.max(0, Math.floor(Math.log10(value)) - 1)
  return Math.min(RATE_MAX, Math.max(RATE_MIN, Math.round(value / magnitude) * magnitude))
}
