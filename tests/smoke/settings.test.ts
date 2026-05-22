import { test, expect, type ElectronApplication, type Page } from '@playwright/test'
import { launchApp, closeApp } from './helpers/electron-app'

let app: ElectronApplication
let window: Page
let isOnAuthPage: boolean

test.beforeAll(async () => {
  const result = await launchApp()
  app = result.app
  window = result.window

  await window.waitForTimeout(2000)
  isOnAuthPage = window.url().includes('/auth/')
})

test.afterAll(async () => {
  if (app) {
    await closeApp(app)
  }
})

test('settings page loads', async () => {
  test.skip(isOnAuthPage, 'Skipped — app is on auth page (no credentials)')

  await window.getByText('Settings').click()
  await window.waitForTimeout(1000)

  expect(window.url()).toContain('/settings')
})

test('settings page shows toggle switches', async () => {
  test.skip(isOnAuthPage, 'Skipped — app is on auth page')

  if (!window.url().includes('/settings')) {
    await window.getByText('Settings').click()
    await window.waitForTimeout(1000)
  }

  const switches = window.locator('button[role="switch"]')
  const count = await switches.count()
  expect(count).toBeGreaterThan(0)
})

test('toggle a setting and verify it persists after navigation', async () => {
  test.skip(isOnAuthPage, 'Skipped — app is on auth page')

  if (!window.url().includes('/settings')) {
    await window.getByText('Settings').click()
    await window.waitForTimeout(1000)
  }

  const firstSwitch = window.locator('button[role="switch"]').first()
  if ((await firstSwitch.count()) === 0) {
    test.skip()
    return
  }

  // Record current state
  const initialState = await firstSwitch.getAttribute('data-state')

  // Toggle
  await firstSwitch.click()
  await window.waitForTimeout(500)

  const newState = await firstSwitch.getAttribute('data-state')
  expect(newState).not.toEqual(initialState)

  // Navigate away and back
  await window.getByText('Dashboard').click()
  await window.waitForTimeout(1000)
  await window.getByText('Settings').click()
  await window.waitForTimeout(1000)

  // Verify persistence
  const persistedState = await window
    .locator('button[role="switch"]')
    .first()
    .getAttribute('data-state')
  expect(persistedState).toEqual(newState)

  // Restore original state
  await window.locator('button[role="switch"]').first().click()
  await window.waitForTimeout(500)
})
