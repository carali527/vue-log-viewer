<script setup lang="ts">
import { nextTick, useTemplateRef, watch } from 'vue'
import { SHORTCUTS } from '@/core/shortcuts'

/** 開啟與否。開啟時焦點移進對話框，關閉時回到開啟前的元素。 */
const open = defineModel<boolean>('open', { default: false })
const dialog = useTemplateRef<HTMLElement>('dialog')
let returnFocus: HTMLElement | null = null

watch(open, async (isOpen) => {
  if (isOpen) {
    returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    await nextTick()
    dialog.value?.focus()
  } else {
    returnFocus?.focus()
    returnFocus = null
  }
})

const FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'

/** Esc 關閉。Tab 在對話框裡循環，不會跑到後面的頁面。 */
function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    event.preventDefault()
    open.value = false
    return
  }
  if (event.key !== 'Tab' || !dialog.value) return
  const items = dialog.value.querySelectorAll<HTMLElement>(FOCUSABLE)
  const first = items[0]
  const last = items[items.length - 1]
  if (!first || !last) return
  const active = document.activeElement
  if (event.shiftKey && (active === first || active === dialog.value)) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && active === last) {
    event.preventDefault()
    first.focus()
  }
}
</script>

<template>
  <div v-if="open" class="backdrop" @mousedown.self="open = false">
    <div
      ref="dialog"
      class="dialog"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shortcut-title"
      tabindex="-1"
      data-test="shortcut-help"
      @keydown="onKeydown"
    >
      <h2 id="shortcut-title" class="heading">快捷鍵</h2>
      <dl class="list">
        <template v-for="shortcut in SHORTCUTS" :key="shortcut.action">
          <dt>
            <kbd>{{ shortcut.label }}</kbd>
          </dt>
          <dd>{{ shortcut.description }}</dd>
        </template>
      </dl>
      <div class="footer">
        <button type="button" class="close" @click="open = false">關閉</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.backdrop {
  position: fixed;
  inset: 0;
  z-index: 10;
  display: grid;
  place-items: center;
  background: rgba(0, 0, 0, 0.5);
}

.dialog {
  width: min(420px, calc(100vw - 32px));
  padding: 20px 24px;
  border: 1px solid var(--border-strong);
  border-radius: 10px;
  background: var(--surface-raised);
  box-shadow: 0 16px 48px rgba(0, 0, 0, 0.5);
  color: var(--text);
}

.dialog:focus {
  outline: none;
}

.heading {
  margin: 0;
  font: 600 15px/20px var(--font-ui);
}

.list {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 10px 16px;
  margin: 16px 0 0;
}

.list dt {
  display: flex;
  align-items: center;
}

.list dd {
  margin: 0;
  color: var(--text-muted);
  font: 500 13px/20px var(--font-ui);
}

kbd {
  padding: 2px 6px;
  border: 1px solid var(--border-strong);
  border-radius: 4px;
  background: var(--input);
  color: var(--text);
  font: 600 12px/16px var(--font-mono);
  white-space: nowrap;
}

.footer {
  display: flex;
  justify-content: flex-end;
  margin-top: 20px;
}

.close {
  height: 30px;
  padding: 0 14px;
  border: 1px solid var(--border-strong);
  border-radius: 6px;
  background: var(--surface);
  color: var(--text);
  font: 600 12px/16px var(--font-ui);
  cursor: pointer;
}
</style>
