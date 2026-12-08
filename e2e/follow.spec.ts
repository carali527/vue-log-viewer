// 自動捲動的 e2e 只驗證整個流程接得起來：放著不動會一直跟著最新一行、
// 滾輪往上會暫停、按「回到最新」會恢復。
//
// 它不是這個行為的主要防護。誤判通常只在特定時序下發生（兩次跟隨之間長出新列、
// 虛擬列表微調幾 px、剛按完「回到最新」又被微調），真實瀏覽器裡很難穩定重現；
// 這些情況由 src/components/__tests__/LogView.follow.spec.ts 用假的時間逐一驗證。

import { expect, test, type Page } from '@playwright/test'

async function scrollTop(page: Page): Promise<number> {
  return page.locator('[data-test=log-scroller]').evaluate((element) => element.scrollTop)
}

test('follows, pauses on wheel up, and resumes on jump to latest', async ({ page }) => {
  await page.goto('/?rate=1000')
  await page.locator('[data-test=toggle]').click()

  const status = page.locator('[data-test=follow-status]')
  await expect(status).toHaveText('跟隨中')

  // 放著 10 秒：一直在跟隨，捲動位置也一直往下。突發時底部會一次長出很多列，
  // 所以不檢查「剛好在底部」，只檢查有跟上。
  const start = Date.now()
  let previous = await scrollTop(page)
  while (Date.now() - start < 10_000) {
    await expect.poll(() => scrollTop(page)).toBeGreaterThan(previous)
    await expect(status).toHaveText('跟隨中')
    previous = await scrollTop(page)
  }

  const scroller = page.locator('[data-test=log-scroller]')
  await scroller.hover()
  await page.mouse.wheel(0, -2_000)
  await expect(status).toHaveText('已暫停自動捲動')
  const jump = page.locator('[data-test=jump-to-latest]')
  await expect(jump).toContainText('行新內容')

  await jump.click()
  await expect(status).toHaveText('跟隨中')
  await expect(jump).toBeHidden()
  const afterJump = await scrollTop(page)
  await expect.poll(() => scrollTop(page)).toBeGreaterThan(afterJump)
  await expect(status).toHaveText('跟隨中')
})
