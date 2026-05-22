/**
 * Active Window Detection Module
 *
 * Tracks the currently active application and window.
 * Detects app switches and provides context for captures.
 */

import activeWin from 'active-win'
import { execFile } from 'child_process'
import { promisify } from 'util'
import { systemPreferences } from 'electron'
import { ActiveApp, BROWSER_BUNDLE_IDS } from './types'

// State
let previousActiveApp: ActiveApp | null = null
let appSwitchCallback: ((newApp: ActiveApp, oldApp: ActiveApp | null) => void) | null = null
let pollingInterval: ReturnType<typeof setInterval> | null = null
let isPolling = false
let accessibilityUnavailable = false
let screenRecordingUnavailable = false
let activeWinPermissionlessUnavailable = false
let lastScreenRecordingErrorLog = 0
let lastAccessibilityErrorLog = 0
let lastFallbackAttempt = 0
let lastPermissionRetry = 0

const execFileAsync = promisify(execFile)

const SCREEN_RECORDING_LOG_THROTTLE_MS = 60_000
const FALLBACK_THROTTLE_MS = 1500
const PERMISSION_RETRY_INTERVAL_MS = 30_000
const SCREEN_RECORDING_ERROR_PATTERN = /screen recording permission/i
const ACCESSIBILITY_ERROR_PATTERN =
  /accessibility permission|not authorized to send Apple events|not authorised to send Apple events/i
const ACTIVE_WIN_MISMATCH_LOG_THROTTLE_MS = 5 * 60_000
let lastActiveWinMismatchLog = 0

function coerceErrorOutput(value: unknown): string {
  if (value === undefined || value === null) return ''
  if (Buffer.isBuffer(value)) {
    return value.toString('utf8')
  }
  return String(value)
}

function isScreenRecordingPermissionError(error: unknown): boolean {
  const baseMessage =
    error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  const extraMessage =
    typeof error === 'object' && error !== null
      ? `${coerceErrorOutput((error as { stdout?: unknown }).stdout)}${coerceErrorOutput(
          (error as { stderr?: unknown }).stderr
        )}`
      : ''
  const combined = `${baseMessage}\n${extraMessage}\n${String(error ?? '')}`
  return SCREEN_RECORDING_ERROR_PATTERN.test(combined)
}

function isAccessibilityPermissionError(error: unknown): boolean {
  const baseMessage =
    error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  const extraMessage =
    typeof error === 'object' && error !== null
      ? `${coerceErrorOutput((error as { stdout?: unknown }).stdout)}${coerceErrorOutput(
          (error as { stderr?: unknown }).stderr
        )}`
      : ''
  const combined = `${baseMessage}\n${extraMessage}\n${String(error ?? '')}`
  return ACCESSIBILITY_ERROR_PATTERN.test(combined)
}

function logScreenRecordingErrorOnce(error: unknown): void {
  const now = Date.now()
  if (now - lastScreenRecordingErrorLog < SCREEN_RECORDING_LOG_THROTTLE_MS) {
    return
  }
  lastScreenRecordingErrorLog = now
  console.error('[ActiveWindow] Screen recording permission required:', error)
}

function logAccessibilityErrorOnce(error: unknown): void {
  const now = Date.now()
  if (now - lastAccessibilityErrorLog < SCREEN_RECORDING_LOG_THROTTLE_MS) {
    return
  }
  lastAccessibilityErrorLog = now
  console.error('[ActiveWindow] Accessibility permission required:', error)
}

function hasMacScreenPermission(): boolean {
  if (process.platform !== 'darwin') {
    return false
  }
  try {
    return systemPreferences.getMediaAccessStatus('screen') === 'granted'
  } catch {
    return false
  }
}

function hasMacAccessibilityPermission(): boolean {
  if (process.platform !== 'darwin') {
    return true
  }
  try {
    return systemPreferences.isTrustedAccessibilityClient(false)
  } catch {
    return false
  }
}

function logActiveWinMismatchOnce(): void {
  const now = Date.now()
  if (now - lastActiveWinMismatchLog < ACTIVE_WIN_MISMATCH_LOG_THROTTLE_MS) {
    return
  }
  lastActiveWinMismatchLog = now
  console.warn(
    '[ActiveWindow] active-win permission probe failed despite macOS screen permission showing granted. Falling back to frontmost-app detection.'
  )
}

async function getFrontmostAppFallback(): Promise<ActiveApp | null> {
  if (process.platform !== 'darwin') {
    return previousActiveApp
  }

  // AppleScript System Events requires accessibility — skip to avoid triggering the macOS dialog.
  if (!hasMacAccessibilityPermission()) {
    return previousActiveApp
  }

  const now = Date.now()
  if (now - lastFallbackAttempt < FALLBACK_THROTTLE_MS) {
    return previousActiveApp
  }
  lastFallbackAttempt = now

  try {
    const args = [
      '-e',
      'tell application "System Events"',
      '-e',
      'set frontApp to first application process whose frontmost is true',
      '-e',
      'set appName to name of frontApp',
      '-e',
      'set bundleId to bundle identifier of frontApp',
      '-e',
      'set pidValue to unix id of frontApp',
      '-e',
      'return appName & "||" & bundleId & "||" & pidValue',
      '-e',
      'end tell'
    ]

    const { stdout } = await execFileAsync('osascript', args)
    const [name, bundleId, pidValue] = stdout.trim().split('||')

    if (!name) {
      return previousActiveApp
    }

    const pid = pidValue ? Number(pidValue) : undefined

    return {
      bundle_id: bundleId || null,
      name,
      window_title: '',
      pid: Number.isFinite(pid) ? pid : undefined
    }
  } catch (error) {
    if (isAccessibilityPermissionError(error)) {
      accessibilityUnavailable = true
      logAccessibilityErrorOnce(error)
      return previousActiveApp
    }
    if (isScreenRecordingPermissionError(error)) {
      logScreenRecordingErrorOnce(error)
      return previousActiveApp
    }
    console.error('[ActiveWindow] Fallback error:', error)
    return previousActiveApp
  }
}

function shouldRetryPermissions(): boolean {
  const now = Date.now()
  if (now - lastPermissionRetry < PERMISSION_RETRY_INTERVAL_MS) {
    return false
  }
  lastPermissionRetry = now
  // Only retry if the user has actually granted accessibility since we last checked.
  // This prevents re-triggering the macOS dialog on every retry interval.
  if (accessibilityUnavailable && !hasMacAccessibilityPermission()) {
    return false
  }
  return true
}

// Default polling interval (ms)
const DEFAULT_POLL_INTERVAL = 1500

/**
 * Get the currently active window information
 */
export async function getActiveWindow(): Promise<ActiveApp | null> {
  if (activeWinPermissionlessUnavailable) {
    if (shouldRetryPermissions()) {
      try {
        const recovered = await activeWin({
          screenRecordingPermission: true,
          accessibilityPermission: true
        })
        if (recovered) {
          const owner = recovered.owner as { bundleId?: string; name: string; processId: number }
          activeWinPermissionlessUnavailable = false
          screenRecordingUnavailable = false
          accessibilityUnavailable = false
          return {
            bundle_id: owner.bundleId || null,
            name: owner.name,
            window_title: recovered.title,
            pid: owner.processId
          }
        }
      } catch {
        // Keep fallback mode when permissionless probe still fails.
      }
    }
    return getFrontmostAppFallback()
  }

  try {
    const retryPermissions =
      (screenRecordingUnavailable || accessibilityUnavailable) && shouldRetryPermissions()
    const window = await activeWin({
      screenRecordingPermission: !screenRecordingUnavailable || retryPermissions,
      accessibilityPermission: !accessibilityUnavailable || retryPermissions
    })

    if (!window) {
      if (screenRecordingUnavailable || accessibilityUnavailable) {
        let permissionlessActiveWinFailed = false
        try {
          const fallback = await activeWin({
            screenRecordingPermission: false,
            accessibilityPermission: false
          })
          if (fallback) {
            const owner = fallback.owner as { bundleId?: string; name: string; processId: number }
            return {
              bundle_id: owner.bundleId || null,
              name: owner.name,
              window_title: fallback.title,
              pid: owner.processId
            }
          }
          permissionlessActiveWinFailed = true
        } catch (fallbackError) {
          if (isScreenRecordingPermissionError(fallbackError)) {
            logScreenRecordingErrorOnce(fallbackError)
            permissionlessActiveWinFailed = true
          } else if (isAccessibilityPermissionError(fallbackError)) {
            logAccessibilityErrorOnce(fallbackError)
          } else {
            console.error('[ActiveWindow] Fallback error:', fallbackError)
          }
          if (permissionlessActiveWinFailed) {
            activeWinPermissionlessUnavailable = true
          }
          return getFrontmostAppFallback()
        }
        if (permissionlessActiveWinFailed) {
          activeWinPermissionlessUnavailable = true
          return getFrontmostAppFallback()
        }
      }
      return previousActiveApp
    }

    // Handle macOS-specific bundleId (cast to access bundleId property)
    const owner = window.owner as { bundleId?: string; name: string; processId: number }

    screenRecordingUnavailable = false
    accessibilityUnavailable = false
    activeWinPermissionlessUnavailable = false

    return {
      bundle_id: owner.bundleId || null,
      name: owner.name,
      window_title: window.title,
      pid: owner.processId
    }
  } catch (error) {
    if (isScreenRecordingPermissionError(error)) {
      screenRecordingUnavailable = true
      if (hasMacScreenPermission()) {
        activeWinPermissionlessUnavailable = true
        logActiveWinMismatchOnce()
        return getFrontmostAppFallback()
      }

      logScreenRecordingErrorOnce(error)

      let permissionlessActiveWinFailed = false
      try {
        const fallback = await activeWin({
          screenRecordingPermission: false,
          accessibilityPermission: false
        })
        if (fallback) {
          const owner = fallback.owner as { bundleId?: string; name: string; processId: number }
          return {
            bundle_id: owner.bundleId || null,
            name: owner.name,
            window_title: fallback.title,
            pid: owner.processId
          }
        }
        permissionlessActiveWinFailed = true
      } catch (fallbackError) {
        if (isScreenRecordingPermissionError(fallbackError)) {
          logScreenRecordingErrorOnce(fallbackError)
          permissionlessActiveWinFailed = true
        } else if (isAccessibilityPermissionError(fallbackError)) {
          logAccessibilityErrorOnce(fallbackError)
        } else {
          console.error('[ActiveWindow] Fallback error:', fallbackError)
        }
      }
      if (permissionlessActiveWinFailed) {
        activeWinPermissionlessUnavailable = true
      }
      return getFrontmostAppFallback()
    }
    if (isAccessibilityPermissionError(error)) {
      accessibilityUnavailable = true
      logAccessibilityErrorOnce(error)
      try {
        const fallback = await activeWin({
          screenRecordingPermission: false,
          accessibilityPermission: false
        })
        if (fallback) {
          const owner = fallback.owner as { bundleId?: string; name: string; processId: number }
          return {
            bundle_id: owner.bundleId || null,
            name: owner.name,
            window_title: fallback.title,
            pid: owner.processId
          }
        }
      } catch (fallbackError) {
        if (isScreenRecordingPermissionError(fallbackError)) {
          logScreenRecordingErrorOnce(fallbackError)
        } else if (isAccessibilityPermissionError(fallbackError)) {
          logAccessibilityErrorOnce(fallbackError)
        } else {
          console.error('[ActiveWindow] Fallback error:', fallbackError)
        }
      }
      return previousActiveApp
    }
    console.error('[ActiveWindow] Error getting active window:', error)
    return null
  }
}

/**
 * Get active window synchronously (best effort, may return cached value)
 * Note: active-win is async-only, so this returns the last known value
 */
export function getActiveWindowSync(): ActiveApp | null {
  return previousActiveApp
}

/**
 * Check if the current app is a browser
 */
export function isBrowser(bundleId: string | null): boolean {
  if (!bundleId) return false
  return Object.values(BROWSER_BUNDLE_IDS).includes(bundleId)
}

/**
 * Get the browser type from bundle ID
 */
export function getBrowserType(
  bundleId: string | null
): 'safari' | 'chrome' | 'firefox' | 'edge' | 'brave' | 'arc' | 'opera' | null {
  if (!bundleId) return null

  for (const [browser, bid] of Object.entries(BROWSER_BUNDLE_IDS)) {
    if (bid === bundleId) {
      return browser as
        | 'safari'
        | 'chrome'
        | 'firefox'
        | 'edge'
        | 'brave'
        | 'arc'
        | 'opera'
    }
  }

  return null
}

/**
 * Check if apps are the same (by bundle ID)
 */
function isSameApp(app1: ActiveApp | null, app2: ActiveApp | null): boolean {
  if (app1 === null && app2 === null) return true
  if (app1 === null || app2 === null) return false
  return app1.bundle_id === app2.bundle_id
}

/**
 * Check if window titles are the same
 * Reserved for future window-level change detection
 */
function _isSameWindow(app1: ActiveApp | null, app2: ActiveApp | null): boolean {
  if (app1 === null && app2 === null) return true
  if (app1 === null || app2 === null) return false
  return app1.bundle_id === app2.bundle_id && app1.window_title === app2.window_title
}
// Export to silence unused warning
export { _isSameWindow as isSameWindow }

/**
 * Poll for active window changes
 */
async function pollActiveWindow(): Promise<void> {
  const currentApp = await getActiveWindow()

  // Check if app has changed
  if (currentApp && !isSameApp(currentApp, previousActiveApp)) {
    if (appSwitchCallback) {
      appSwitchCallback(currentApp, previousActiveApp)
    }
  }

  previousActiveApp = currentApp
}

/**
 * Start polling for window changes
 */
export function startWindowPolling(intervalMs: number = DEFAULT_POLL_INTERVAL): boolean {
  if (isPolling) {
    console.log('[ActiveWindow] Already polling')
    return true
  }

  try {
    screenRecordingUnavailable = false
    // Pre-check accessibility so we never trigger the macOS dialog on first poll.
    accessibilityUnavailable = !hasMacAccessibilityPermission()
    lastPermissionRetry = 0
    // Initial poll
    pollActiveWindow()

    // Start interval
    pollingInterval = setInterval(pollActiveWindow, intervalMs)
    isPolling = true
    console.log('[ActiveWindow] Polling started')
    return true
  } catch (error) {
    console.error('[ActiveWindow] Failed to start polling:', error)
    return false
  }
}

/**
 * Stop polling for window changes
 */
export function stopWindowPolling(): void {
  if (pollingInterval) {
    clearInterval(pollingInterval)
    pollingInterval = null
  }
  isPolling = false
  console.log('[ActiveWindow] Polling stopped')
}

/**
 * Check if polling is active
 */
export function isWindowPollingActive(): boolean {
  return isPolling
}

/**
 * Set callback for app switch events
 */
export function setAppSwitchCallback(
  callback: ((newApp: ActiveApp, oldApp: ActiveApp | null) => void) | null
): void {
  appSwitchCallback = callback
}

/**
 * Get the previous active app
 */
export function getPreviousActiveApp(): ActiveApp | null {
  return previousActiveApp
}

/**
 * Force refresh the active window state
 */
export async function refreshActiveWindow(): Promise<ActiveApp | null> {
  const app = await getActiveWindow()
  previousActiveApp = app
  return app
}

/**
 * Check if a specific app is currently active
 */
export async function isAppActive(bundleId: string): Promise<boolean> {
  const app = await getActiveWindow()
  return app?.bundle_id === bundleId
}

/**
 * Wait for a specific app to become active (with timeout)
 */
export async function waitForApp(
  bundleId: string,
  timeoutMs: number = 5000
): Promise<boolean> {
  const startTime = Date.now()

  while (Date.now() - startTime < timeoutMs) {
    if (await isAppActive(bundleId)) {
      return true
    }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }

  return false
}

/**
 * Get app statistics
 */
export interface ActiveWindowStats {
  isPolling: boolean
  currentApp: ActiveApp | null
  isBrowser: boolean
  browserType: string | null
}

export async function getActiveWindowStats(): Promise<ActiveWindowStats> {
  const currentApp = await getActiveWindow()
  const browserType = currentApp ? getBrowserType(currentApp.bundle_id) : null

  return {
    isPolling,
    currentApp,
    isBrowser: currentApp ? isBrowser(currentApp.bundle_id) : false,
    browserType
  }
}
