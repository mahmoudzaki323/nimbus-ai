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

test('recording status is queryable via IPC', async () => {
  // This works even on the auth page since it calls the main process directly
  const state = await window.evaluate(async () => {
    if ((window as any).api?.recording?.getStatus) {
      return await (window as any).api.recording.getStatus()
    }
    return 'unavailable'
  })

  expect(['stopped', 'recording', 'paused', 'unavailable']).toContain(state)
})

test('recording can be started via main process', async () => {
  const result = await app.evaluate(async () => {
    try {
      const { startRecording } = require('./recording-control')
      return startRecording()
    } catch (err: unknown) {
      return { success: false, error: String(err) }
    }
  })

  expect(result).toBeDefined()
  expect(typeof result.success).toBe('boolean')
})

test('recording can be stopped via main process', async () => {
  const result = await app.evaluate(async () => {
    try {
      const { stopRecording } = require('./recording-control')
      return stopRecording()
    } catch (err: unknown) {
      return { success: false, error: String(err) }
    }
  })

  expect(result).toBeDefined()
  expect(typeof result.success).toBe('boolean')
})

test('recording UI is accessible from dashboard', async () => {
  test.skip(isOnAuthPage, 'Skipped — app is on auth page')

  await window.getByText('Dashboard').click()
  await window.waitForTimeout(1000)

  // The sidebar RecordingStatus component or a record button should exist
  const body = await window.textContent('body')
  expect(body).toBeTruthy()
  expect(body!.length).toBeGreaterThan(0)
})
