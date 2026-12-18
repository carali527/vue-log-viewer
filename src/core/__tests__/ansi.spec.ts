import { describe, expect, it } from 'vitest'
import {
  highlightSegments,
  parseAnsi,
  parseLine,
  stripAnsi,
  truncateSegments,
  type AnsiSegment,
} from '@/core/ansi'

const plain = (text: string): AnsiSegment => ({ text, fg: null, bg: null, bold: false })

describe('parseAnsi', () => {
  it('回傳一個預設樣式的片段，沒有色碼時不解析', () => {
    expect(parseAnsi('hello world')).toEqual([plain('hello world')])
    expect(parseAnsi('')).toEqual([])
  })

  it('前景色套用到之後的文字，遇到重設碼回到預設', () => {
    expect(parseAnsi('\x1b[31mred\x1b[0m plain')).toEqual([
      { text: 'red', fg: 31, bg: null, bold: false },
      plain(' plain'),
    ])
  })

  it('空參數的 SGR 等同重設', () => {
    expect(parseAnsi('\x1b[32mgreen\x1b[mnormal')).toEqual([
      { text: 'green', fg: 32, bg: null, bold: false },
      plain('normal'),
    ])
  })

  it('粗體與關閉粗體（22）', () => {
    expect(parseAnsi('\x1b[1mbold\x1b[22m off')).toEqual([
      { text: 'bold', fg: null, bg: null, bold: true },
      plain(' off'),
    ])
  })

  it('一個序列可以同時設定多個參數，例如 1;33', () => {
    expect(parseAnsi('\x1b[1;33mwarn\x1b[0m')).toEqual([
      { text: 'warn', fg: 33, bg: null, bold: true },
    ])
  })

  it('亮色前景（90 到 97）與背景色（41、104）', () => {
    expect(parseAnsi('\x1b[91mbright\x1b[0m')).toEqual([
      { text: 'bright', fg: 91, bg: null, bold: false },
    ])
    expect(parseAnsi('\x1b[41;104mbg\x1b[49m')).toEqual([
      { text: 'bg', fg: null, bg: 104, bold: false },
    ])
  })

  it('39 只清除前景色，保留粗體', () => {
    expect(parseAnsi('\x1b[1;31ma\x1b[39mb')).toEqual([
      { text: 'a', fg: 31, bg: null, bold: true },
      { text: 'b', fg: null, bg: null, bold: true },
    ])
  })

  it('同樣式的相鄰片段會合併', () => {
    expect(parseAnsi('\x1b[31ma\x1b[31mb')).toEqual([{ text: 'ab', fg: 31, bg: null, bold: false }])
  })

  it('256 色與真彩色的參數被略過，不影響後面的文字', () => {
    expect(parseAnsi('\x1b[38;5;196mx\x1b[38;2;1;2;3mA\x1b[0m')).toEqual([plain('xA')])
  })

  it('去除非 SGR 的 CSI（清除行、游標移動），不改變樣式', () => {
    expect(parseAnsi('\x1b[31ma\x1b[2K\x1b[1Ab')).toEqual([
      { text: 'ab', fg: 31, bg: null, bold: false },
    ])
  })

  it('去除 OSC（例如視窗標題），結束符是 BEL 或 ESC \\', () => {
    expect(parseAnsi('\x1b]0;title\x07text')).toEqual([plain('text')])
    expect(parseAnsi('\x1b]0;title\x1b\\text')).toEqual([plain('text')])
  })

  it('去除其他控制字元，但保留 TAB', () => {
    expect(parseAnsi('a\rb\x07c\x7fd\te')).toEqual([plain('abcd\te')])
  })

  it('HTML 樣的文字原樣保留，不被當成標籤', () => {
    expect(parseAnsi('\x1b[31m<img src=x onerror=alert(1)>\x1b[0m')).toEqual([
      { text: '<img src=x onerror=alert(1)>', fg: 31, bg: null, bold: false },
    ])
  })

  it('結尾沒有完成的色碼會被去掉，前面的文字保留', () => {
    expect(parseAnsi('abc\x1b[31')).toEqual([plain('abc')])
    expect(parseAnsi('abc\x1b[')).toEqual([plain('abc')])
  })

  it('沒有結尾重設的色碼套用到行尾', () => {
    expect(parseAnsi('\x1b[35mopen')).toEqual([{ text: 'open', fg: 35, bg: null, bold: false }])
  })
})

describe('stripAnsi', () => {
  it('只留下看得到的文字', () => {
    expect(stripAnsi('\x1b[31mred\x1b[0m and \x1b[1mbold\x1b[0m')).toBe('red and bold')
    expect(stripAnsi('plain')).toBe('plain')
  })
})

describe('parseLine', () => {
  it('長度是去掉色碼之後的字元數', () => {
    const parsed = parseLine('\x1b[31mabc\x1b[0m de')
    expect(parsed.length).toBe(6)
    expect(parsed.source).toBe('\x1b[31mabc\x1b[0m de')
  })
})

describe('truncateSegments', () => {
  it('只保留前 N 個字元，樣式照舊，剛好跨在片段中間時切斷', () => {
    const segments = parseAnsi('\x1b[31mabcd\x1b[0mefgh')
    expect(truncateSegments(segments, 6)).toEqual([
      { text: 'abcd', fg: 31, bg: null, bold: false },
      plain('ef'),
    ])
  })

  it('長度不足時回傳全部', () => {
    expect(truncateSegments(parseAnsi('ab'), 10)).toEqual([plain('ab')])
  })
})

describe('highlightSegments', () => {
  it('marks the right letters when an earlier letter changes length in lowercase', () => {
    // `İ`（大寫有點的 I）轉小寫會變成兩個字元，位置不能跟著錯開。
    const marked = highlightSegments([plain('İstanbul timeout')], 'timeout')
    expect(marked.filter((part) => part.match).map((part) => part.text)).toEqual(['timeout'])
  })

  it('沒有關鍵字時每個片段都不標出', () => {
    expect(highlightSegments([plain('abc')], '')).toEqual([{ ...plain('abc'), match: false }])
  })

  it('不分大小寫標出符合的部分，並保留片段的顏色', () => {
    const segments = parseAnsi('\x1b[31mERROR\x1b[0m: timeout')
    expect(highlightSegments(segments, 'error')).toEqual([
      { text: 'ERROR', fg: 31, bg: null, bold: false, match: true },
      { text: ': timeout', fg: null, bg: null, bold: false, match: false },
    ])
  })

  it('關鍵字跨越兩個片段時，兩邊都要標出', () => {
    const segments = parseAnsi('\x1b[31mtime\x1b[0mout')
    const marked = highlightSegments(segments, 'timeout')
    expect(marked.map((s) => [s.text, s.match])).toEqual([
      ['time', true],
      ['out', true],
    ])
  })

  it('標出的文字拼起來等於原文', () => {
    const segments = parseAnsi('\x1b[1mtimeout\x1b[0m after timeout')
    const marked = highlightSegments(segments, 'timeout')
    expect(marked.map((s) => s.text).join('')).toBe('timeout after timeout')
    expect(marked.filter((s) => s.match).map((s) => s.text)).toEqual(['timeout', 'timeout'])
  })

  it('正規表示式的特殊字元照字面比對', () => {
    expect(highlightSegments([plain('a.*(b')], '.*(')).toEqual([
      { ...plain('a'), match: false },
      { ...plain('.*('), match: true },
      { ...plain('b'), match: false },
    ])
  })
})
