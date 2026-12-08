/**
 * 快捷鍵的定義。鍵盤處理與說明對話框都從這裡取得，不各自寫一份。
 */
export type ShortcutAction =
  | 'focusSearch'
  | 'escape'
  | 'nextResult'
  | 'previousResult'
  | 'nextError'
  | 'previousError'
  | 'latest'
  | 'help'

export interface ShortcutDefinition {
  readonly action: ShortcutAction
  /** KeyboardEvent.key 的值，符合其中一個就觸發。 */
  readonly keys: readonly string[]
  /** 說明對話框裡顯示的寫法。 */
  readonly label: string
  readonly description: string
  /** 焦點在文字輸入區時也觸發。只有 Esc 需要。 */
  readonly inTextEntry?: boolean
}

export const SHORTCUTS: readonly ShortcutDefinition[] = [
  { action: 'focusSearch', keys: ['/'], label: '/', description: '聚焦搜尋框' },
  { action: 'nextResult', keys: ['n'], label: 'n', description: '下一個搜尋結果' },
  { action: 'previousResult', keys: ['N'], label: 'Shift+N', description: '上一個搜尋結果' },
  { action: 'nextError', keys: ['e'], label: 'e', description: '下一個錯誤' },
  { action: 'previousError', keys: ['E'], label: 'Shift+E', description: '上一個錯誤' },
  {
    action: 'latest',
    keys: ['G', 'End'],
    label: 'Shift+G、End',
    description: '跳到最新並恢復自動捲動',
  },
  { action: 'help', keys: ['?'], label: '?', description: '顯示這份快捷鍵說明' },
  {
    action: 'escape',
    keys: ['Escape'],
    label: 'Esc',
    description: '在搜尋框裡清除並離開；在這個對話框裡關閉',
    inTextEntry: true,
  },
]

/** 鍵盤事件裡快捷鍵需要的欄位。 */
export interface KeyEventLike {
  readonly key: string
  readonly ctrlKey: boolean
  readonly metaKey: boolean
  readonly altKey: boolean
  readonly isComposing: boolean
}

/**
 * 按下的鍵對應的快捷鍵。輸入法組字中，或帶 Ctrl、Cmd、Alt 時不對應，
 * 以免攔截瀏覽器與作業系統的快捷鍵。Shift 不看：`N` 的 key 本來就是大寫。
 */
export function shortcutFor(event: KeyEventLike): ShortcutDefinition | null {
  if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return null
  return SHORTCUTS.find((shortcut) => shortcut.keys.includes(event.key)) ?? null
}

const TEXT_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT'])

/** 元素是否接受文字輸入：表單欄位，或在 contenteditable 區域裡面。 */
export function isTextEntry(element: Element | null): boolean {
  if (element === null) return false
  return (
    TEXT_TAGS.has(element.tagName) ||
    element.closest('[contenteditable]:not([contenteditable="false"])') !== null
  )
}
