// 篩選與搜尋的 e2e：條件寫進網址、重新整理後還在、每一列都符合條件，
// 關鍵字不分大小寫，以 <mark> 標出。

import { expect, test } from '@playwright/test'

test('filters by level and keyword, and keeps the criteria in the URL', async ({ page }) => {
  await page.goto('/?rate=1000&seed=7')
  await page.locator('[data-test=toggle]').click()
  const count = page.locator('[data-test=line-count]')
  await expect
    .poll(async () => Number((await count.innerText()).replace(/\D/g, '')))
    .toBeGreaterThan(3_000)
  await page.locator('[data-test=toggle]').click()

  await page.locator('[data-test=level-INFO]').click()
  await page.locator('[data-test=level-DEBUG]').click()
  await page.locator('[data-test=search]').fill('TIMEOUT')

  await expect(count).toContainText('/')
  await expect(page).toHaveURL(/show=error%2Cwarn/)
  await expect(page).toHaveURL(/q=TIMEOUT/)

  const rows = page.locator('[data-test=log-row]')
  await expect(rows.first()).toBeVisible()
  for (const level of await rows.locator('.level').allInnerTexts()) {
    expect(['ERROR', 'WARN']).toContain(level)
  }
  for (const text of await rows.locator('.message').allInnerTexts()) {
    expect(text.toLowerCase()).toContain('timeout')
  }
  await expect(rows.first().locator('mark')).toHaveText(/timeout/i)

  // 重新整理後條件還在（工具列在有 log 後才出現）。
  await page.reload()
  await page.locator('[data-test=toggle]').click()
  await expect(page.locator('[data-test=level-INFO]')).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('[data-test=search]')).toHaveValue('TIMEOUT')
})
