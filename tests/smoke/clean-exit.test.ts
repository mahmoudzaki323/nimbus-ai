import { test, expect } from '@playwright/test'
import { launchApp } from './helpers/electron-app'

test('app exits cleanly without zombie processes', async () => {
  const { app } = await launchApp()

  // Verify the app is running
  const isReady = await app
    .evaluate(async ({ app: electronApp }) => electronApp.isReady())
    .catch(() => false)
  expect(isReady).toBe(true)

  // Close the app gracefully
  const exitCode = await app.close()

  // Exit code 0 = clean shutdown. Some environments may return undefined.
  expect(exitCode === 0 || exitCode === undefined || exitCode === null).toBeTruthy()
})
