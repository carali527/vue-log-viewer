import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import type { SseStatus } from '@/sources/sseSource'
import SourceBanner from '../SourceBanner.vue'

const bannerFor = (status: SseStatus | null) =>
  mount(SourceBanner, { props: { status } }).find('[data-test=source-banner]')

describe('SourceBanner', () => {
  it('is hidden without a connection status', () => {
    expect(bannerFor(null).exists()).toBe(false)
  })

  it('is hidden while the connection is open or paused', () => {
    expect(bannerFor({ state: 'open' }).exists()).toBe(false)
    expect(bannerFor({ state: 'paused' }).exists()).toBe(false)
  })

  it('describes the first connection and later reconnects', () => {
    expect(bannerFor({ state: 'connecting', attempt: 0 }).text()).toContain('正在連線')
    expect(bannerFor({ state: 'connecting', attempt: 3 }).text()).toContain('第 3 次重連')
  })

  it('says when the next retry happens', () => {
    const banner = bannerFor({ state: 'retrying', attempt: 2, delayMs: 2_000 })
    expect(banner.text()).toContain('2 秒後進行第 2 次重連')
  })

  it('explains a released connection and an ended stream', () => {
    expect(bannerFor({ state: 'released' }).text()).toContain('釋放連線')
    expect(bannerFor({ state: 'ended' }).text()).toContain('結束訊號')
  })
})
