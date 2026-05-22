import { test, expect, type ElectronApplication, type Page } from '@playwright/test'
import { launchApp, closeApp } from './helpers/electron-app'

let app: ElectronApplication
let window: Page

test.beforeAll(async () => {
  const result = await launchApp()
  app = result.app
  window = result.window
})

test.afterAll(async () => {
  if (app) {
    await closeApp(app)
  }
})

test('app creates a visible window', async () => {
  const windowCount = await app.evaluate(async ({ BrowserWindow }) => {
    return BrowserWindow.getAllWindows().length
  })
  expect(windowCount).toBeGreaterThanOrEqual(1)
})

test('main window is visible', async () => {
  const isVisible = await app.evaluate(async ({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]
    return win?.isVisible() ?? false
  })
  expect(isVisible).toBe(true)
})

test('window title contains Nimbus', async () => {
  const title = await window.title()
  expect(title.toLowerCase()).toContain('nimbus')
})

test('window has reasonable dimensions', async () => {
  const { width, height } = await app.evaluate(async ({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]
    const [w, h] = win?.getSize() ?? [0, 0]
    return { width: w, height: h }
  })
  expect(width).toBeGreaterThanOrEqual(900)
  expect(height).toBeGreaterThanOrEqual(600)
})

test('renderer has no critical errors in first 5 seconds', async () => {
  const errors: string[] = []
  window.on('pageerror', (error) => errors.push(error.message))

  await window.waitForTimeout(5000)

  // Filter out expected errors (network requests, Sentry IPC, etc.)
  const criticalErrors = errors.filter(
    (msg) =>
      !msg.includes('fetch') &&
      !msg.includes('network') &&
      !msg.includes('Failed to fetch') &&
      !msg.includes('ERR_') &&
      !msg.includes('ECONNREFUSED') &&
      !msg.includes('sentry') &&
      !msg.includes('Sentry')
  )

  expect(criticalErrors).toEqual([])
})

test('app is still running after 5 seconds', async () => {
  const isRunning = await app
    .evaluate(async ({ app: electronApp }) => electronApp.isReady())
    .catch(() => false)

  expect(isRunning).toBe(true)
})
