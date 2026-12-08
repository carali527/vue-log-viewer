import { onScopeDispose } from 'vue'
import { isTextEntry, shortcutFor, type ShortcutAction } from '@/core/shortcuts'

/**
 * 在 window 上聽快捷鍵，卸載時移除。
 *
 * - `blocked()` 為 true 時（說明對話框開著）全部不處理。
 * - 焦點在文字輸入區時，只處理標記為 inTextEntry 的按鍵（Esc）。
 * - 已經被其他元件處理的按鍵（defaultPrevented）略過。
 */
export function useShortcuts(
  handlers: Record<ShortcutAction, () => void>,
  blocked: () => boolean,
): void {
  function onKeydown(event: KeyboardEvent): void {
    if (event.defaultPrevented || blocked()) return
    const shortcut = shortcutFor(event)
    if (shortcut === null) return
    const target = event.target instanceof Element ? event.target : null
    if (!shortcut.inTextEntry && isTextEntry(target)) return
    event.preventDefault()
    handlers[shortcut.action]()
  }

  window.addEventListener('keydown', onKeydown)
  onScopeDispose(() => window.removeEventListener('keydown', onKeydown))
}
