/**
 * Capture Engine Service
 *
 * Main orchestrator for the screen capture system.
 * Coordinates screen capture, event detection, window tracking,
 * URL extraction, and privacy filtering.
 */

import {
  TriggerType,
  RawCapture,
  CaptureConfig,
  DEFAULT_CAPTURE_CONFIG,
  CaptureEngineState,
  CaptureStatistics,
  CaptureEngineCallbacks,
  ActiveApp,
  MousePosition
} from './types'

import {
  captureScreen,
  getScreenDimensions,
  isFrameDuplicate,
  clearHashCache
} from './screen-capture'

import {
  startEventDetection,
  stopEventDetection,
  setClickCallback,
  setKeypressCallback,
  getModifierKeys,
  isUserActive,
  getActivityState,
  resetActivityTimer
} from './event-detector'

import {
  getActiveWindow,
  getActiveWindowSync,
  startWindowPolling,
  stopWindowPolling,
  setAppSwitchCallback,
  isBrowser
} from './active-window'

import {
  getUrlForBrowser,
  startUrlPolling,
  stopUrlPolling,
  setUrlChangeCallback,
  clearUrlCache
} from './url-tracker'

import {
  checkPrivacy,
  initFromCaptureConfig,
  getPrivacyStats,
  resetPrivacyStats,
  PrivacyCheckResult
} from './privacy-filter'

import { saveCapture as saveToStorage } from '../storage'
import { PerfTimer } from '../lib/perf'

// Engine state
let engineState: CaptureEngineState = 'stopped'
let config: CaptureConfig = { ...DEFAULT_CAPTURE_CONFIG }
let callbacks: CaptureEngineCallbacks = {}
let activeTaskSessionId: string | null = null
let captureInProgress = false
let captureSessionToken = 0

// Statistics
let statistics: CaptureStatistics = {
  totalCaptures: 0,
  capturesThisSession: 0,
  capturesPerHour: 0,
  lastCaptureTime: null,
  triggerBreakdown: {
    click: 0,
    keypress: 0,
    app_switch: 0,
    url_change: 0,
    periodic: 0,
    manual: 0
  },
  duplicatesSkipped: 0,
  privacyBlockedCount: 0
}

// Timers
let periodicCaptureTimer: ReturnType<typeof setInterval> | null = null
let inactivityCheckTimer: ReturnType<typeof setInterval> | null = null
let statsUpdateTimer: ReturnType<typeof setInterval> | null = null

// Rate tracking for captures per hour
let capturesInLastHour: number[] = []

// Session start time for statistics
let sessionStartTime: number = 0

/**
 * Perform a capture with the given trigger type
 */
async function performCapture(
  triggerType: TriggerType,
  mousePosition?: MousePosition
): Promise<void> {
  // Don't capture if not recording
  if (engineState !== 'recording') {
    console.log(`[CaptureEngine] Skipping ${triggerType} - not recording (state: ${engineState})`)
    return
  }

  if (captureInProgress) {
    console.log(`[CaptureEngine] Skipping ${triggerType} - capture already in progress`)
    return
  }

  captureInProgress = true
  const sessionToken = captureSessionToken
  const timer = PerfTimer.start(`capture.${triggerType}`)
  console.log(`[CaptureEngine] Starting capture: ${triggerType}`)

  try {
    // Shared cooldown: suppress periodic and keypress captures if a recent
    // capture from ANY source happened within their cooldown window.
    // Click, app_switch, url_change, and manual always proceed but still
    // update lastCaptureTime (via updateStatistics), suppressing subsequent
    // periodic/keypress captures.
    if (statistics.lastCaptureTime !== null) {
      const elapsed = Date.now() - statistics.lastCaptureTime

      if (triggerType === 'periodic' && elapsed < config.periodicIntervalMs) {
        console.log(
          `[CaptureEngine] Skipping periodic - recent capture ${elapsed}ms ago (< ${config.periodicIntervalMs}ms)`
        )
        timer.end()
        return
      }

      if (triggerType === 'keypress' && elapsed < config.keypressDebounceMs) {
        console.log(
          `[CaptureEngine] Skipping keypress - recent capture ${elapsed}ms ago (< ${config.keypressDebounceMs}ms)`
        )
        timer.end()
        return
      }
    }

    // Check user activity (skip if inactive for periodic captures)
    if (triggerType === 'periodic' && !isUserActive(config.inactivityThresholdMs)) {
      console.log('[CaptureEngine] Skipping periodic capture - user inactive')
      timer.end()
      return
    }

    // Get active window with timeout to prevent blocking
    const activeApp = await Promise.race([
      getActiveWindow(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 3000))
    ]) as Awaited<ReturnType<typeof getActiveWindow>>

    timer.mark('activeWindow')

    if (sessionToken !== captureSessionToken || engineState !== 'recording') {
      console.log(`[CaptureEngine] Aborting ${triggerType} - session changed during getActiveWindow`)
      timer.end()
      return
    }

    // Get URL if browser
    let activeUrl: string | null = null
    let isPrivateBrowsing = false

    if (activeApp && isBrowser(activeApp.bundle_id)) {
      const urlResult = await getUrlForBrowser(activeApp.bundle_id!)
      activeUrl = urlResult.url || null
      isPrivateBrowsing = urlResult.isPrivate || false
    }
    timer.mark('urlLookup')

    // Privacy check — run against both the freshly-fetched app AND the last
    // known app from the window poller. This prevents a race where the poller
    // has already detected a blocked app but the async getActiveWindow() call
    // returned stale data (e.g. null, or the previously active app).
    const privacyResult: PrivacyCheckResult = checkPrivacy(
      activeApp,
      activeUrl,
      isPrivateBrowsing
    )

    if (!privacyResult.allowed) {
      statistics.privacyBlockedCount++
      console.log(`[CaptureEngine] Capture blocked: ${privacyResult.reason}`)

      if (callbacks.onPrivacyBlock && activeApp) {
        callbacks.onPrivacyBlock(activeApp)
      }
      timer.end()
      return
    }

    // Secondary check: the window poller may have detected a blocked app
    // between when this capture started and now. Check the poller's last
    // known app as a safety net.
    const pollerApp = getActiveWindowSync()
    if (pollerApp && pollerApp.bundle_id !== activeApp?.bundle_id) {
      const pollerPrivacy = checkPrivacy(pollerApp, null, false)
      if (!pollerPrivacy.allowed) {
        statistics.privacyBlockedCount++
        console.log(`[CaptureEngine] Capture blocked (poller check): ${pollerPrivacy.reason}`)

        if (callbacks.onPrivacyBlock) {
          callbacks.onPrivacyBlock(pollerApp)
        }
        timer.end()
        return
      }
    }
    timer.mark('privacy')

    // Capture screenshot (use selected display if configured)
    const displayId = config.selectedDisplayId ?? undefined
    console.log(`[CaptureEngine] Taking screenshot for ${triggerType}...`)
    const screenshot = await captureScreen(displayId)
    if (!screenshot) {
      console.error('[CaptureEngine] Failed to capture screenshot - null returned')
      timer.end()
      return
    }
    console.log(`[CaptureEngine] Screenshot captured: ${screenshot.length} bytes`)
    timer.mark('screenshot')

    if (sessionToken !== captureSessionToken || engineState !== 'recording') {
      console.log(`[CaptureEngine] Aborting ${triggerType} - session changed during captureScreen`)
      timer.end()
      return
    }

    // Check for duplicate frames (if enabled)
    if (config.enableDeduplication) {
      if (isFrameDuplicate(screenshot, config.deduplicationThreshold)) {
        statistics.duplicatesSkipped++
        console.log('[CaptureEngine] Skipping duplicate frame')
        timer.end()
        return
      }
    }
    timer.mark('dedup')

    // Build capture object
    // Only include mouse position for click triggers - this represents where the user clicked
    const capture: RawCapture = {
      timestamp: Date.now(),
      screenshot,
      triggerType,
      activeApp: activeApp || {
        bundle_id: null,
        name: 'Unknown',
        window_title: ''
      },
      activeUrl,
      mousePosition: mousePosition ?? null,
      modifierKeys: getModifierKeys(),
      screenDimensions: getScreenDimensions()
    }

    // Update statistics
    updateStatistics(triggerType)

    // Save to local storage first so renderer refresh sees the capture
    await saveCaptureToStorage(capture)
    timer.mark('storage')

    if (sessionToken !== captureSessionToken || engineState !== 'recording') {
      timer.end()
      return
    }

    // Notify callback only after persistence
    console.log('[CaptureEngine] >>>>>>>>>> CALLING onCapture CALLBACK <<<<<<<<<<')
    console.log('[CaptureEngine] callbacks.onCapture exists:', !!callbacks.onCapture)
    if (callbacks.onCapture) {
      callbacks.onCapture(capture)
    }

    const coordsInfo = capture.mousePosition
      ? ` at (${capture.mousePosition.x}, ${capture.mousePosition.y})`
      : ''
    timer.end()
    console.log(`[CaptureEngine] Capture saved: ${triggerType}${coordsInfo}`)
  } catch (error) {
    timer.end()
    console.error('[CaptureEngine] Capture error:', error)
    if (callbacks.onCaptureError) {
      callbacks.onCaptureError(error as Error)
    }
  } finally {
    captureInProgress = false
  }
}

/**
 * Save capture to local storage
 */
async function saveCaptureToStorage(capture: RawCapture): Promise<void> {
  try {
    // Convert ActiveApp to the format expected by storage
    const activeApp = capture.activeApp
      ? {
          bundle_id: capture.activeApp.bundle_id ?? null,
          name: capture.activeApp.name,
          window_title: capture.activeApp.window_title
        }
      : undefined

    await saveToStorage({
      timestamp: capture.timestamp,
      screenshotBuffer: capture.screenshot,
      triggerType: capture.triggerType,
      activeApp,
      activeUrl: capture.activeUrl || undefined,
      mousePosition: capture.mousePosition || undefined,
      taskSessionId: activeTaskSessionId
    })
  } catch (error) {
    console.error('[CaptureEngine] Failed to save to storage:', error)
    throw error
  }
}

/**
 * Update capture statistics
 */
function updateStatistics(triggerType: TriggerType): void {
  const now = Date.now()

  statistics.totalCaptures++
  statistics.capturesThisSession++
  statistics.lastCaptureTime = now
  statistics.triggerBreakdown[triggerType]++

  // Track captures for per-hour calculation
  capturesInLastHour.push(now)

  // Remove captures older than 1 hour
  const oneHourAgo = now - 3600000
  capturesInLastHour = capturesInLastHour.filter((t) => t > oneHourAgo)

  statistics.capturesPerHour = capturesInLastHour.length

  // Notify callback
  if (callbacks.onStatisticsUpdate) {
    callbacks.onStatisticsUpdate({ ...statistics })
  }
}

/**
 * Handle click events
 */
function handleClick(position: MousePosition): void {
  if (!config.captureOnClick) return
  performCapture('click', position)
}

/**
 * Handle keypress events
 */
function handleKeypress(): void {
  if (!config.captureOnKeypress) return
  performCapture('keypress')
}

/**
 * Handle app switch events
 */
function handleAppSwitch(newApp: ActiveApp, oldApp: ActiveApp | null): void {
  if (!config.captureOnAppSwitch) return

  console.log(
    `[CaptureEngine] App switch: ${oldApp?.name || 'none'} -> ${newApp.name}`
  )

  // If new app is a browser, start URL polling
  if (isBrowser(newApp.bundle_id)) {
    startUrlPolling(newApp.bundle_id!)
  } else {
    stopUrlPolling()
  }

  performCapture('app_switch')
}

/**
 * Handle URL change events
 */
function handleUrlChange(newUrl: string, oldUrl: string | null): void {
  if (!config.captureOnUrlChange) return

  console.log(`[CaptureEngine] URL change: ${oldUrl || 'none'} -> ${newUrl}`)
  performCapture('url_change')
}

/**
 * Start periodic capture timer
 */
function startPeriodicCapture(): void {
  if (periodicCaptureTimer) {
    clearInterval(periodicCaptureTimer)
  }

  if (config.captureOnPeriodic) {
    periodicCaptureTimer = setInterval(() => {
      performCapture('periodic')
    }, config.periodicIntervalMs)

    console.log(
      `[CaptureEngine] Periodic capture started (${config.periodicIntervalMs}ms)`
    )
  }
}

/**
 * Stop periodic capture timer
 */
function stopPeriodicCapture(): void {
  if (periodicCaptureTimer) {
    clearInterval(periodicCaptureTimer)
    periodicCaptureTimer = null
    console.log('[CaptureEngine] Periodic capture stopped')
  }
}

/**
 * Start inactivity check timer
 */
function startInactivityCheck(): void {
  if (inactivityCheckTimer) {
    clearInterval(inactivityCheckTimer)
  }

  inactivityCheckTimer = setInterval(() => {
    const activityState = getActivityState()
    const isActive = activityState.isActive

    // Log inactivity state changes
    if (!isActive) {
      console.log('[CaptureEngine] User inactive - capture paused')
    }
  }, 30000) // Check every 30 seconds
}

/**
 * Stop inactivity check timer
 */
function stopInactivityCheck(): void {
  if (inactivityCheckTimer) {
    clearInterval(inactivityCheckTimer)
    inactivityCheckTimer = null
  }
}

/**
 * Start statistics update timer
 */
function startStatsUpdate(): void {
  if (statsUpdateTimer) {
    clearInterval(statsUpdateTimer)
  }

  statsUpdateTimer = setInterval(() => {
    // Recalculate captures per hour
    const now = Date.now()
    const oneHourAgo = now - 3600000
    capturesInLastHour = capturesInLastHour.filter((t) => t > oneHourAgo)
    statistics.capturesPerHour = capturesInLastHour.length

    if (callbacks.onStatisticsUpdate) {
      callbacks.onStatisticsUpdate({ ...statistics })
    }
  }, 60000) // Update every minute
}

/**
 * Stop statistics update timer
 */
function stopStatsUpdate(): void {
  if (statsUpdateTimer) {
    clearInterval(statsUpdateTimer)
    statsUpdateTimer = null
  }
}

/**
 * Set the engine state and notify callbacks
 */
function setEngineState(newState: CaptureEngineState): void {
  const oldState = engineState
  engineState = newState

  if (callbacks.onStateChange) {
    callbacks.onStateChange(newState)
  }

  if (oldState !== newState) {
    captureSessionToken += 1
    if (newState !== 'recording') {
      captureInProgress = false
    }
  }

  console.log(`[CaptureEngine] State changed: ${oldState} -> ${newState}`)
}

// =============================================================================
// Public API
// =============================================================================

/**
 * Initialize the capture engine with configuration
 */
export function initCaptureEngine(
  userConfig?: Partial<CaptureConfig>,
  userCallbacks?: CaptureEngineCallbacks
): void {
  // Merge with default config
  config = { ...DEFAULT_CAPTURE_CONFIG, ...userConfig }

  // Store callbacks
  callbacks = userCallbacks || {}

  // Initialize privacy filter
  initFromCaptureConfig(config)

  console.log('[CaptureEngine] Initialized')
}

/**
 * Start the capture engine
 */
export function startCaptureEngine(): boolean {
  if (engineState === 'recording') {
    console.log('[CaptureEngine] Already recording')
    return true
  }

  try {
    // Reset session stats
    statistics.capturesThisSession = 0
    statistics.lastCaptureTime = null
    capturesInLastHour = []
    sessionStartTime = Date.now()

    // Clear hash cache for fresh deduplication
    clearHashCache()
    clearUrlCache()

    // Set up event callbacks
    setClickCallback(handleClick)
    setKeypressCallback(handleKeypress)
    setAppSwitchCallback(handleAppSwitch)
    setUrlChangeCallback(handleUrlChange)

    // Start event detection
    if (!startEventDetection()) {
      console.error('[CaptureEngine] Failed to start event detection')
      return false
    }

    // Reset activity timer so periodic captures are not skipped on start
    resetActivityTimer()

    // Start window polling
    startWindowPolling()

    // Check if current app is a browser and start URL polling
    getActiveWindow().then((app) => {
      if (app && isBrowser(app.bundle_id)) {
        startUrlPolling(app.bundle_id!)
      }
    })

    // Start periodic capture
    startPeriodicCapture()

    // Start inactivity check
    startInactivityCheck()

    // Start stats update
    startStatsUpdate()

    // Update state
    setEngineState('recording')

    // Take an immediate capture so the user sees activity right away.
    // This avoids waiting on periodic/event triggers after starting.
    setTimeout(() => {
      void performCapture('manual')
    }, 300)

    console.log('[CaptureEngine] Started')
    return true
  } catch (error) {
    console.error('[CaptureEngine] Failed to start:', error)
    return false
  }
}

/**
 * Stop the capture engine
 */
export function stopCaptureEngine(): void {
  if (engineState === 'stopped') {
    console.log('[CaptureEngine] Already stopped')
    return
  }

  captureInProgress = false

  // Stop all timers
  stopPeriodicCapture()
  stopInactivityCheck()
  stopStatsUpdate()

  // Stop event detection
  stopEventDetection()

  // Stop window polling
  stopWindowPolling()

  // Stop URL polling
  stopUrlPolling()

  // Clear callbacks
  setClickCallback(null)
  setKeypressCallback(null)
  setAppSwitchCallback(null)
  setUrlChangeCallback(null)

  // Update state
  setEngineState('stopped')

  console.log('[CaptureEngine] Stopped')
}

/**
 * Pause the capture engine
 */
export function pauseCaptureEngine(): void {
  if (engineState !== 'recording') {
    console.log('[CaptureEngine] Not recording, cannot pause')
    return
  }

  captureInProgress = false

  // Stop periodic capture but keep event detection running
  stopPeriodicCapture()
  // Stop window + URL polling to avoid permission noise while paused
  stopWindowPolling()
  stopUrlPolling()

  // Update state
  setEngineState('paused')

  console.log('[CaptureEngine] Paused')
}

/**
 * Resume the capture engine
 */
export function resumeCaptureEngine(): void {
  if (engineState !== 'paused') {
    console.log('[CaptureEngine] Not paused, cannot resume')
    return
  }

  captureInProgress = false

  // Restart window polling
  startWindowPolling()

  // Restart URL polling if current app is a browser
  getActiveWindow().then((app) => {
    if (app && isBrowser(app.bundle_id)) {
      startUrlPolling(app.bundle_id!)
    }
  })

  // Restart periodic capture
  startPeriodicCapture()

  // Update state
  setEngineState('recording')

  console.log('[CaptureEngine] Resumed')
}

/**
 * Trigger a manual capture
 */
export async function triggerManualCapture(): Promise<void> {
  if (engineState === 'stopped') {
    console.log('[CaptureEngine] Engine stopped, cannot capture')
    return
  }

  await performCapture('manual')
}

/**
 * Get the current engine state
 */
export function getCaptureEngineState(): CaptureEngineState {
  return engineState
}

/**
 * Get capture statistics
 */
export function getCaptureStatistics(): CaptureStatistics {
  return { ...statistics }
}

/**
 * Get the current configuration
 */
export function getCaptureConfig(): CaptureConfig {
  return { ...config }
}

/**
 * Update configuration (requires restart to take effect)
 */
export function updateCaptureConfig(newConfig: Partial<CaptureConfig>): void {
  config = { ...config, ...newConfig }
  initFromCaptureConfig(config)
  console.log('[CaptureEngine] Configuration updated')
}

/**
 * Set capture callbacks
 */
export function setCaptureCallbacks(newCallbacks: CaptureEngineCallbacks): void {
  callbacks = { ...callbacks, ...newCallbacks }
}

/**
 * Check if the engine is running
 */
export function isCaptureEngineRunning(): boolean {
  return engineState !== 'stopped'
}

/**
 * Check if the engine is actively recording
 */
export function isCaptureEngineRecording(): boolean {
  return engineState === 'recording'
}

/**
 * Get comprehensive engine status
 */
export interface CaptureEngineStatus {
  state: CaptureEngineState
  statistics: CaptureStatistics
  privacyStats: ReturnType<typeof getPrivacyStats>
  config: CaptureConfig
  sessionDuration: number
}

export function getCaptureEngineStatus(): CaptureEngineStatus {
  return {
    state: engineState,
    statistics: { ...statistics },
    privacyStats: getPrivacyStats(),
    config: { ...config },
    sessionDuration: sessionStartTime > 0 ? Date.now() - sessionStartTime : 0
  }
}

/**
 * Reset all statistics
 */
export function resetCaptureStatistics(): void {
  statistics = {
    totalCaptures: 0,
    capturesThisSession: 0,
    capturesPerHour: 0,
    lastCaptureTime: null,
    triggerBreakdown: {
      click: 0,
      keypress: 0,
      app_switch: 0,
      url_change: 0,
      periodic: 0,
      manual: 0
    },
    duplicatesSkipped: 0,
    privacyBlockedCount: 0
  }
  capturesInLastHour = []
  resetPrivacyStats()
  console.log('[CaptureEngine] Statistics reset')
}

export function setActiveTaskSessionId(sessionId: string | null): void {
  activeTaskSessionId = sessionId
}

export function getActiveTaskSessionId(): string | null {
  return activeTaskSessionId
}
