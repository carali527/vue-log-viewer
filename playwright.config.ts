import process from 'node:process'
import { defineConfig, devices } from '@playwright/test'

// e2e 使用專屬的 port，不會重用開發中的伺服器。Vite 預設不允許同一個專案
// 同時開兩個 dev server，所以加上 --bypass-lock。
const PORT = 5191

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 5_000 },
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'on-first-retry',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `npx vite --port ${PORT} --strictPort --bypass-lock`,
    port: PORT,
    reuseExistingServer: false,
  },
})
