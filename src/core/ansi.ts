/**
 * ANSI 色碼處理：把一行文字切成帶樣式的片段，供畫面渲染與篩選比對使用。
 *
 * 只處理 SGR（顏色、粗體、重設）。其他控制序列（游標移動、清除、標題等）與
 * 控制字元整段去除。文字本身不經過 HTML 解析：看起來像標籤的內容（例如 `<img>`）
 * 會原樣保留，渲染時以文字節點顯示。
 */

export interface AnsiStyle {
  /** 前景色的 SGR 代碼（30 到 37、90 到 97），null 代表預設。 */
  readonly fg: number | null
  /** 背景色的 SGR 代碼（40 到 47、100 到 107），null 代表預設。 */
  readonly bg: number | null
  readonly bold: boolean
}

export interface AnsiSegment extends AnsiStyle {
  readonly text: string
}

export interface MarkedSegment extends AnsiSegment {
  /** 符合關鍵字，要用 <mark> 顯示。 */
  readonly match: boolean
}

export interface ParsedLine {
  /** 解析前的原始文字，快取用來確認結果還對得上。 */
  readonly source: string
  readonly segments: readonly AnsiSegment[]
  /** 去掉色碼之後的字元數。 */
  readonly length: number
}

const PLAIN: AnsiStyle = { fg: null, bg: null, bold: false }

// 需要清理的字元：ESC 與除了 TAB 以外的控制字元。沒有這些字元時不必解析。
// oxlint-disable-next-line no-control-regex -- 比對控制字元就是這個正規表達式的用途
const NEEDS_CLEANUP = /[\u0000-\u0008\u000a-\u001f\u007f-\u009f]/

// 要去除的序列：
// 1. CSI：ESC [ 參數 中間字元 終結字元（SGR 的終結字元是 m）
// 2. OSC：ESC ] … BEL 或 ESC \
// 3. 結尾不完整的 CSI
// 4. 其他兩字元的 ESC 序列
// 5. 除了 TAB 以外的控制字元
const SEQUENCE =
  // oxlint-disable-next-line no-control-regex -- 第 5 點本來就要比對控制字元
  /\u001b\[([0-9:;?<=>]*)[ -/]*([@-~])|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b\[[0-9:;?<=>]*[ -/]*$|\u001b[^\u0000-\u001f]|[\u0000-\u0008\u000a-\u001f\u007f-\u009f]/g

/** 把一行文字切成片段。相鄰且樣式相同的片段會合併；空片段不輸出。 */
export function parseAnsi(input: string): AnsiSegment[] {
  if (!NEEDS_CLEANUP.test(input)) return input === '' ? [] : [{ text: input, ...PLAIN }]
  const out: AnsiSegment[] = []
  let style = PLAIN
  let last = 0
  for (const match of input.matchAll(SEQUENCE)) {
    const at = match.index ?? 0
    appendText(out, input.slice(last, at), style)
    if (match[2] === 'm') style = applySgr(style, match[1] ?? '')
    last = at + match[0].length
  }
  appendText(out, input.slice(last), style)
  return out
}

/** 去掉所有色碼與控制字元，只留下看得到的文字。篩選比對用這個結果。 */
export function stripAnsi(input: string): string {
  return NEEDS_CLEANUP.test(input) ? input.replace(SEQUENCE, '') : input
}

/** 解析一行，並算出去掉色碼之後的長度。 */
export function parseLine(text: string): ParsedLine {
  const segments = parseAnsi(text)
  let length = 0
  for (const segment of segments) length += segment.text.length
  return { source: text, segments, length }
}

/** 只保留前 `limit` 個字元（去掉色碼之後計算），樣式照舊。 */
export function truncateSegments(segments: readonly AnsiSegment[], limit: number): AnsiSegment[] {
  const out: AnsiSegment[] = []
  let left = limit
  for (const segment of segments) {
    if (left <= 0) break
    if (segment.text.length <= left) {
      out.push(segment)
      left -= segment.text.length
    } else {
      out.push({ ...segment, text: segment.text.slice(0, left) })
      left = 0
    }
  }
  return out
}

/**
 * 在片段上標出關鍵字的位置（不分大小寫）。關鍵字可以跨越多個片段；
 * 每個輸出片段要嘛全部符合、要嘛全部不符合，所以樣式不會被切錯。
 */
export function highlightSegments(
  segments: readonly AnsiSegment[],
  query: string,
): MarkedSegment[] {
  if (query === '') return segments.map((segment) => ({ ...segment, match: false }))
  const text = segments.map((segment) => segment.text).join('')
  const marks = new Uint8Array(text.length)
  const lower = foldCase(text)
  const needle = foldCase(query)
  for (let at = lower.indexOf(needle); at !== -1; at = lower.indexOf(needle, at + needle.length)) {
    marks.fill(1, at, at + needle.length)
  }
  const out: MarkedSegment[] = []
  let offset = 0
  for (const segment of segments) {
    let start = 0
    while (start < segment.text.length) {
      const match = marks[offset + start] === 1
      let end = start + 1
      while (end < segment.text.length && (marks[offset + end] === 1) === match) end++
      out.push({ ...segment, text: segment.text.slice(start, end), match })
      start = end
    }
    offset += segment.text.length
  }
  return out
}

/**
 * 轉小寫，但每個字元的長度不變：有些字轉小寫會變長（例如 `İ` 變成兩個字元），
 * 那種字維持原樣，不然找到的位置就會對不上原本的文字。
 */
function foldCase(text: string): string {
  // 純 ASCII 的文字轉小寫一定不變長，直接用內建的，省下逐字處理。
  // oxlint-disable-next-line no-control-regex -- 這裡只是要判斷是不是 ASCII
  if (!/[^\u0000-\u007f]/.test(text)) return text.toLowerCase()
  let out = ''
  for (const char of text) {
    const lower = char.toLowerCase()
    out += lower.length === char.length ? lower : char
  }
  return out
}

function appendText(out: AnsiSegment[], text: string, style: AnsiStyle): void {
  if (text === '') return
  const last = out[out.length - 1]
  if (last !== undefined && sameStyle(last, style)) {
    out[out.length - 1] = { ...last, text: last.text + text }
  } else {
    out.push({ text, fg: style.fg, bg: style.bg, bold: style.bold })
  }
}

function sameStyle(a: AnsiStyle, b: AnsiStyle): boolean {
  return a.fg === b.fg && a.bg === b.bg && a.bold === b.bold
}

/** 套用一組 SGR 參數（例如 `1;31`）。不認得的參數忽略；256 色與真彩色略過、不支援。 */
function applySgr(style: AnsiStyle, params: string): AnsiStyle {
  const codes =
    params === '' ? [0] : params.split(';').map((part) => (part === '' ? 0 : Number(part)))
  let { fg, bg, bold } = style
  for (let i = 0; i < codes.length; i++) {
    const code = codes[i] as number
    if (code === 0) {
      fg = null
      bg = null
      bold = false
    } else if (code === 1) {
      bold = true
    } else if (code === 22) {
      bold = false
    } else if (code === 39) {
      fg = null
    } else if (code === 49) {
      bg = null
    } else if ((code >= 30 && code <= 37) || (code >= 90 && code <= 97)) {
      fg = code
    } else if ((code >= 40 && code <= 47) || (code >= 100 && code <= 107)) {
      bg = code
    } else if (code === 38 || code === 48) {
      // 38;5;n（256 色）與 38;2;r;g;b（真彩色）：略過後面的參數。
      const mode = codes[i + 1]
      i += mode === 5 ? 2 : mode === 2 ? 4 : 0
    }
  }
  return { fg, bg, bold }
}
