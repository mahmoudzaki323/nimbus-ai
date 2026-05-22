import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests/smoke',
  timeout: 60_000,
  retries: 1,
  workers: 1, // Electron tests must run serially
  reporter: [['html', { open: 'never' }], ['list']],
  projects: [
    {
      name: 'electron',
      use: {},
    },
  ],
})
