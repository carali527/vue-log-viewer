// 行號連結與快捷鍵的 e2e：打開帶 hash 的網址會捲到那一行並高亮；`e` 跳到下一個錯誤，
// 並把那一行寫進網址；`?` 開啟快捷鍵說明，Esc 關閉。
// 時間窗、截斷、篩選排除等細節由 src/__tests__/App.navigation.spec.ts 與
// src/composables/__tests__/useLineLink.spec.ts 驗證。

import { expect, test } from '@playwright/test'

test('opens a line link, waits for the line, and highlights it', async ({ page }) => {
  await page.goto('/?rate=1000&seed=7#L500')
  await page.locator('[data-test=toggle]').click()

  const selected = page.locator('[data-test=log-row].selected')
  await expect(selected).toHaveCount(1)
  await expect(selected.locator('.line-number')).toHaveText('500')
  await expect(page.locator('[data-test=follow-status]')).toHaveText('已暫停自動捲動')
})

test('e jumps to the next error and writes its line to the URL', async ({ page }) => {
  await page.goto('/?rate=1000&seed=7')
  await page.locator('[data-test=toggle]').click()
  await expect(page.locator('[data-test=error-count]')).not.toHaveText('沒有錯誤')

  await page.keyboard.press('e')
  const selected = page.locator('[data-test=log-row].selected')
  await expect(selected).toHaveCount(1)
  await expect(selected.locator('.level')).toHaveText('ERROR')

  // 畫面上的行號有千分位，網址裡沒有。
  const shown = (await selected.locator('.line-number').innerText()).replace(/,/g, '')
  expect(new URL(page.url()).hash).toBe(`#L${shown}`)
})

test('? opens the shortcut help, and Escape closes it', async ({ page }) => {
  await page.goto('/')
  await page.keyboard.press('?')
  const dialog = page.locator('[data-test=shortcut-help]')
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
})
