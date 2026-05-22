import { test, expect, type ElectronApplication, type Page } from '@playwright/test'
import { launchApp, closeApp } from './helpers/electron-app'

let app: ElectronApplication
let window: Page
let isOnAuthPage: boolean

test.beforeAll(async () => {
  const result = await launchApp()
  app = result.app
  window = result.window

  // Wait for the app to settle — it may redirect to auth or dashboard
  await window.waitForTimeout(2000)
  isOnAuthPage = window.url().includes('/auth/')
})

test.afterAll(async () => {
  if (app) {
    await closeApp(app)
  }
})

test('auth page renders when not authenticated', async () => {
  // In test mode with no stored credentials, the app should show the auth page
  if (!isOnAuthPage) {
    test.skip()
    return
  }

  // Login form should be visible
  const hasLoginElements = await window
    .locator('input, button, form')
    .first()
    .isVisible({ timeout: 5000 })
    .catch(() => false)

  expect(hasLoginElements).toBe(true)
})

test('sidebar shows all navigation items', async () => {
  test.skip(isOnAuthPage, 'Skipped — app is on auth page (no credentials)')

  await expect(window.getByText('Dashboard')).toBeVisible({ timeout: 10_000 })
  await expect(window.getByText('Workflows')).toBeVisible()
  await expect(window.getByText('Chat')).toBeVisible()
  await expect(window.getByText('Settings')).toBeVisible()
})

test('navigate to Workflows page', async () => {
  test.skip(isOnAuthPage, 'Skipped — app is on auth page')

  await window.getByText('Workflows').click()
  await window.waitForTimeout(500)
  expect(window.url()).toContain('/tasks')
})

test('navigate to Chat page', async () => {
  test.skip(isOnAuthPage, 'Skipped — app is on auth page')

  await window.getByText('Chat').click()
  await window.waitForTimeout(500)
  expect(window.url()).toContain('/chat')
})

test('navigate to Settings page', async () => {
  test.skip(isOnAuthPage, 'Skipped — app is on auth page')

  await window.getByText('Settings').click()
  await window.waitForTimeout(500)
  expect(window.url()).toContain('/settings')
})

test('navigate back to Dashboard', async () => {
  test.skip(isOnAuthPage, 'Skipped — app is on auth page')

  await window.getByText('Dashboard').click()
  await window.waitForTimeout(500)

  const currentUrl = window.url()
  const pathname = new URL(currentUrl).pathname
  expect(pathname === '/' || pathname === '/index.html').toBeTruthy()
})

test('each page renders without console errors', async () => {
  test.skip(isOnAuthPage, 'Skipped — app is on auth page')

  const pages = ['Dashboard', 'Workflows', 'Chat', 'Settings']

  for (const pageName of pages) {
    const errors: string[] = []
    const handler = (error: Error) => errors.push(error.message)
    window.on('pageerror', handler)

    await window.getByText(pageName).click()
    await window.waitForTimeout(1000)

    window.removeListener('pageerror', handler)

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

    expect(criticalErrors, `Errors on ${pageName} page`).toEqual([])
  }
})
