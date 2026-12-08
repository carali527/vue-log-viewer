import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { mount } from '@vue/test-utils'
import type { LogLine } from '@/core/logLine'
import { liveLines } from '../../__tests__/liveLines'
import LogView from '../LogView.vue'

const line = (seq: number, text: string, level: LogLine['level'] = 'INFO'): LogLine => ({
  seq,
  ts: new Date(2026, 0, 1, 14, 32, 8, 401).getTime(),
  level,
  text,
})

describe('LogView', () => {
  it('shows line number, time, level and message', () => {
    const wrapper = mount(LogView, {
      props: {
        lines: liveLines([line(1233, 'request completed')]).visible,
        render: 'all',
        query: '',
      },
    })
    const row = wrapper.get('[data-test=log-row]')
    expect(row.text()).toContain('1,234')
    expect(row.text()).toContain('14:32:08.401')
    expect(row.text()).toContain('INFO')
    expect(row.text()).toContain('request completed')
  })

  it('renders HTML in log text as plain text', () => {
    const texts = [
      'rejected input value="<img src=x onerror=alert(1)>"',
      'user-agent=<script>alert(document.cookie)</script>',
      'unexpected tag <iframe src=//example.com></iframe> in comment body',
    ]
    const wrapper = mount(LogView, {
      props: {
        lines: liveLines(texts.map((text, i) => line(i, text))).visible,
        render: 'all',
        query: '',
      },
    })
    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.find('script').exists()).toBe(false)
    expect(wrapper.find('iframe').exists()).toBe(false)
    const rows = wrapper.findAll('[data-test=log-row]')
    texts.forEach((text, i) => expect(rows[i]?.text()).toContain(text))
  })

  it('marks error rows', () => {
    const wrapper = mount(LogView, {
      props: {
        lines: liveLines([line(0, 'ok'), line(1, 'connection refused', 'ERROR')]).visible,
        render: 'all',
        query: '',
      },
    })
    const rows = wrapper.findAll('[data-test=log-row]')
    expect(rows[0]?.classes()).not.toContain('error')
    expect(rows[1]?.classes()).toContain('error')
  })
})

describe('LogView with render=virtual', () => {
  const VIEWPORT = 600 // 30 列，每列 20 px
  const OVERSCAN = 20

  // jsdom 沒有版面配置，所有尺寸都是 0。virtualizer 掛載時會讀捲動容器的
  // clientHeight，所以給它一個高度。
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(VIEWPORT)
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  const many = (count: number) => Array.from({ length: count }, (_, i) => line(i, `line ${i}`))

  async function mountVirtual(lines: LogLine[], query = '') {
    const wrapper = mount(LogView, {
      props: { lines: liveLines(lines).visible, render: 'virtual', query },
      attachTo: document.body,
    })
    await nextTick()
    return wrapper
  }

  it('renders only the rows in view plus the overscan for 100,000 lines', async () => {
    const wrapper = await mountVirtual(many(100_000))
    const rows = wrapper.findAll('[data-test=log-row]')
    expect(rows.length).toBeGreaterThanOrEqual(VIEWPORT / 20)
    expect(rows.length).toBeLessThanOrEqual(VIEWPORT / 20 + 2 * OVERSCAN)
    expect(rows[0]?.text()).toContain('line 0')
    wrapper.unmount()
  })

  it('sizes the scroll area for every line', async () => {
    const wrapper = await mountVirtual(many(100_000))
    const spacer = wrapper.get('.spacer').element as HTMLElement
    expect(spacer.style.height).toBe(`${100_000 * 20}px`)
    wrapper.unmount()
  })

  it('places rows with an inline transform, not a class per position', async () => {
    const wrapper = await mountVirtual(many(100))
    const row = wrapper.findAll('[data-test=log-row]')[3]!
    expect((row.element as HTMLElement).style.transform).toBe('translateY(60px)')
    expect(row.classes()).toEqual(['row', 'positioned'])
    wrapper.unmount()
  })

  it('shows the rows at the scroll position', async () => {
    const wrapper = await mountVirtual(many(100_000))
    const scroller = wrapper.get('[data-test=log-scroller]').element as HTMLElement
    scroller.scrollTop = 50_000 * 20
    scroller.dispatchEvent(new Event('scroll'))
    await nextTick()
    const texts = wrapper.findAll('[data-test=log-row] .message').map((row) => row.text())
    expect(texts).toContain('line 50000')
    expect(texts).not.toContain('line 0')
    wrapper.unmount()
  })

  it('picks up lines appended in place when told they changed', async () => {
    const live = liveLines(many(5))
    const wrapper = mount(LogView, {
      props: { lines: live.visible, render: 'virtual', query: '' },
      attachTo: document.body,
    })
    await nextTick()
    expect(wrapper.findAll('[data-test=log-row]')).toHaveLength(5)
    live.lines.push(line(5, 'line 5'))
    live.changed()
    await nextTick()
    expect(wrapper.findAll('[data-test=log-row]')).toHaveLength(6)
    wrapper.unmount()
  })

  it('highlights the keyword without parsing the text as HTML', async () => {
    const wrapper = await mountVirtual(
      [line(0, 'read Timeout after 3s, <b>timeout</b> again'), line(1, 'ok')],
      'timeout',
    )
    const marks = wrapper.findAll('[data-test=log-row] mark').map((mark) => mark.text())
    expect(marks).toEqual(['Timeout', 'timeout'])
    expect(wrapper.find('[data-test=log-row] b').exists()).toBe(false)
    expect(wrapper.findAll('[data-test=log-row]')[0]!.text()).toContain(
      'read Timeout after 3s, <b>timeout</b> again',
    )
    wrapper.unmount()
  })

  it('renders HTML in log text as plain text', async () => {
    const wrapper = await mountVirtual([line(0, '<img src=x onerror=alert(1)>')])
    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.get('[data-test=log-row]').text()).toContain('<img src=x onerror=alert(1)>')
    wrapper.unmount()
  })
})
