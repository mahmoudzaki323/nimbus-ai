/**
 * Capture Engine Tests
 *
 * Tests the main capture orchestrator: periodic capture timing,
 * event-driven captures, inactivity pause/resume, privacy filter
 * integration, deduplication, state transitions, and statistics.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

// ─── Hoisted mocks ─────────────────────────────────────────────────────────
// vi.mock factories are hoisted above imports, so any external variables
// must be created via vi.hoisted() to be available at hoist time.

const mocks = vi.hoisted(() => {
  // screen-capture
  const captureScreen = vi.fn()
  const getScreenDimensions = vi.fn(() => ({ width: 1920, height: 1080, scale: 2 }))
  const isFrameDuplicate = vi.fn(() => false)
  const clearHashCache = vi.fn()

  // event-detector
  const startEventDetection = vi.fn(() => true)
  const stopEventDetection = vi.fn()
  const isUserActive = vi.fn(() => true)
  const getActivityState = vi.fn(() => ({ lastActivityTime: Date.now(), isActive: true, lastInputType: null }))
  const getModifierKeys = vi.fn(() => ({ shift: false, control: false, alt: false, meta: false }))
  const resetActivityTimer = vi.fn()

  // active-window
  const getActiveWindow = vi.fn()
  const getActiveWindowSync = vi.fn(() => null)
  const startWindowPolling = vi.fn()
  const stopWindowPolling = vi.fn()
  const isBrowser = vi.fn(() => false)

  // url-tracker
  const getUrlForBrowser = vi.fn(() => Promise.resolve({ url: null }))
  const startUrlPolling = vi.fn()
  const stopUrlPolling = vi.fn()
  const clearUrlCache = vi.fn()

  // privacy-filter
  const checkPrivacy = vi.fn(() => ({ allowed: true }))
  const initFromCaptureConfig = vi.fn()
  const getPrivacyStats = vi.fn(() => ({ totalBlocked: 0 }))
  const resetPrivacyStats = vi.fn()

  // storage
  const saveCapture = vi.fn(() => Promise.resolve())

  // Callback holders (mutated by the mocks)
  const callbacks = {
    click: null as ((...args: unknown[]) => void) | null,
    keypress: null as ((...args: unknown[]) => void) | null,
    appSwitch: null as ((...args: unknown[]) => void) | null,
    urlChange: null as ((...args: unknown[]) => void) | null,
  }

  return {
    captureScreen, getScreenDimensions, isFrameDuplicate, clearHashCache,
    startEventDetection, stopEventDetection, isUserActive, getActivityState, getModifierKeys, resetActivityTimer,
    getActiveWindow, getActiveWindowSync, startWindowPolling, stopWindowPolling, isBrowser,
    getUrlForBrowser, startUrlPolling, stopUrlPolling, clearUrlCache,
    checkPrivacy, initFromCaptureConfig, getPrivacyStats, resetPrivacyStats,
    saveCapture,
    callbacks,
  }
})

// ─── vi.mock calls ──────────────────────────────────────────────────────────

vi.mock('./screen-capture', () => ({
  captureScreen: (...args: unknown[]) => mocks.captureScreen(...args),
  getScreenDimensions: () => mocks.getScreenDimensions(),
  isFrameDuplicate: (...args: unknown[]) => mocks.isFrameDuplicate(...args),
  clearHashCache: () => mocks.clearHashCache(),
}))

vi.mock('./event-detector', () => ({
  startEventDetection: () => mocks.startEventDetection(),
  stopEventDetection: () => mocks.stopEventDetection(),
  setClickCallback: (cb: unknown) => { mocks.callbacks.click = cb as typeof mocks.callbacks.click },
  setKeypressCallback: (cb: unknown) => { mocks.callbacks.keypress = cb as typeof mocks.callbacks.keypress },
  getModifierKeys: () => mocks.getModifierKeys(),
  isUserActive: (...args: unknown[]) => mocks.isUserActive(...args),
  getActivityState: () => mocks.getActivityState(),
  resetActivityTimer: () => mocks.resetActivityTimer(),
}))

vi.mock('./active-window', () => ({
  getActiveWindow: () => mocks.getActiveWindow(),
  getActiveWindowSync: () => mocks.getActiveWindowSync(),
  startWindowPolling: () => mocks.startWindowPolling(),
  stopWindowPolling: () => mocks.stopWindowPolling(),
  setAppSwitchCallback: (cb: unknown) => { mocks.callbacks.appSwitch = cb as typeof mocks.callbacks.appSwitch },
  isBrowser: (...args: unknown[]) => mocks.isBrowser(...args),
}))

vi.mock('./url-tracker', () => ({
  getUrlForBrowser: (...args: unknown[]) => mocks.getUrlForBrowser(...args),
  startUrlPolling: (...args: unknown[]) => mocks.startUrlPolling(...args),
  stopUrlPolling: () => mocks.stopUrlPolling(),
  setUrlChangeCallback: (cb: unknown) => { mocks.callbacks.urlChange = cb as typeof mocks.callbacks.urlChange },
  clearUrlCache: () => mocks.clearUrlCache(),
}))

vi.mock('./privacy-filter', () => ({
  checkPrivacy: (...args: unknown[]) => mocks.checkPrivacy(...args),
  initFromCaptureConfig: (...args: unknown[]) => mocks.initFromCaptureConfig(...args),
  getPrivacyStats: () => mocks.getPrivacyStats(),
  resetPrivacyStats: () => mocks.resetPrivacyStats(),
}))

vi.mock('../storage', () => ({
  saveCapture: (...args: unknown[]) => mocks.saveCapture(...args),
}))

vi.mock('../lib/perf', () => ({
  PerfTimer: { start: () => ({ mark: () => {}, end: () => {} }) },
  timeAsync: (_n: string, fn: Function) => fn(),
  timeSync: (_n: string, fn: Function) => fn(),
  isPerfEnabled: () => false,
}))

// ─── Import module under test ───────────────────────────────────────────────

import {
  initCaptureEngine,
  startCaptureEngine,
  stopCaptureEngine,
  pauseCaptureEngine,
  resumeCaptureEngine,
  triggerManualCapture,
  getCaptureEngineState,
  getCaptureStatistics,
  getCaptureConfig,
  updateCaptureConfig,
  setCaptureCallbacks,
  isCaptureEngineRunning,
  isCaptureEngineRecording,
  getCaptureEngineStatus,
  resetCaptureStatistics,
  setActiveTaskSessionId,
  getActiveTaskSessionId,
} from './engine'

// Default active app returned by getActiveWindow mock
const defaultApp = {
  bundle_id: 'com.apple.finder',
  name: 'Finder',
  window_title: 'Documents',
}

describe('Capture Engine', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()

    // Reset stored callbacks
    mocks.callbacks.click = null
    mocks.callbacks.keypress = null
    mocks.callbacks.appSwitch = null
    mocks.callbacks.urlChange = null

    // Default mocks
    mocks.getActiveWindow.mockResolvedValue(defaultApp)
    mocks.captureScreen.mockResolvedValue(Buffer.from('screenshot-data'))
    mocks.isFrameDuplicate.mockReturnValue(false)
    mocks.checkPrivacy.mockReturnValue({ allowed: true })
    mocks.isUserActive.mockReturnValue(true)

    // Stop any leftover state from previous tests
    stopCaptureEngine()
    resetCaptureStatistics()

    // Initialize with defaults
    initCaptureEngine()
  })

  afterEach(() => {
    stopCaptureEngine()
    vi.useRealTimers()
  })

  // =========================================================================
  // Initialization
  // =========================================================================

  describe('initCaptureEngine', () => {
    it('initializes with default config', () => {
      initCaptureEngine()
      const config = getCaptureConfig()
      expect(config.periodicIntervalMs).toBe(3000)
      expect(config.inactivityThresholdMs).toBe(120000)
      expect(config.captureOnClick).toBe(true)
    })

    it('merges user config with defaults', () => {
      initCaptureEngine({ periodicIntervalMs: 5000 })
      const config = getCaptureConfig()
      expect(config.periodicIntervalMs).toBe(5000)
      expect(config.captureOnKeypress).toBe(true) // default preserved
    })

    it('initializes privacy filter from config', () => {
      initCaptureEngine()
      expect(mocks.initFromCaptureConfig).toHaveBeenCalled()
    })
  })

  // =========================================================================
  // State Transitions
  // =========================================================================

  describe('State Transitions', () => {
    it('starts in stopped state', () => {
      expect(getCaptureEngineState()).toBe('stopped')
      expect(isCaptureEngineRunning()).toBe(false)
      expect(isCaptureEngineRecording()).toBe(false)
    })

    it('transitions to recording on start', () => {
      startCaptureEngine()
      expect(getCaptureEngineState()).toBe('recording')
      expect(isCaptureEngineRunning()).toBe(true)
      expect(isCaptureEngineRecording()).toBe(true)
    })

    it('transitions to paused', () => {
      startCaptureEngine()
      pauseCaptureEngine()
      expect(getCaptureEngineState()).toBe('paused')
      expect(isCaptureEngineRunning()).toBe(true)
      expect(isCaptureEngineRecording()).toBe(false)
    })

    it('transitions back to recording on resume', () => {
      startCaptureEngine()
      pauseCaptureEngine()
      resumeCaptureEngine()
      expect(getCaptureEngineState()).toBe('recording')
    })

    it('transitions to stopped on stop', () => {
      startCaptureEngine()
      stopCaptureEngine()
      expect(getCaptureEngineState()).toBe('stopped')
      expect(isCaptureEngineRunning()).toBe(false)
    })

    it('starting when already recording returns true (idempotent)', () => {
      startCaptureEngine()
      expect(startCaptureEngine()).toBe(true)
    })

    it('stopping when already stopped is a no-op', () => {
      expect(() => stopCaptureEngine()).not.toThrow()
    })

    it('pausing when not recording is a no-op', () => {
      pauseCaptureEngine() // stopped state
      expect(getCaptureEngineState()).toBe('stopped')
    })

    it('resuming when not paused is a no-op', () => {
      startCaptureEngine()
      resumeCaptureEngine() // recording, not paused
      expect(getCaptureEngineState()).toBe('recording')
    })

    it('fires onStateChange callback on transitions', () => {
      const onStateChange = vi.fn()
      setCaptureCallbacks({ onStateChange })

      startCaptureEngine()
      expect(onStateChange).toHaveBeenCalledWith('recording')

      pauseCaptureEngine()
      expect(onStateChange).toHaveBeenCalledWith('paused')

      resumeCaptureEngine()
      expect(onStateChange).toHaveBeenLastCalledWith('recording')

      stopCaptureEngine()
      expect(onStateChange).toHaveBeenLastCalledWith('stopped')
    })
  })

  // =========================================================================
  // Starting the Engine
  // =========================================================================

  describe('Starting the Engine', () => {
    it('resets session statistics on start', () => {
      startCaptureEngine()
      const stats = getCaptureStatistics()
      expect(stats.capturesThisSession).toBe(0)
    })

    it('clears hash and URL caches', () => {
      startCaptureEngine()
      expect(mocks.clearHashCache).toHaveBeenCalled()
      expect(mocks.clearUrlCache).toHaveBeenCalled()
    })

    it('starts event detection', () => {
      startCaptureEngine()
      expect(mocks.startEventDetection).toHaveBeenCalled()
    })

    it('starts window polling', () => {
      startCaptureEngine()
      expect(mocks.startWindowPolling).toHaveBeenCalled()
    })

    it('resets activity timer', () => {
      startCaptureEngine()
      expect(mocks.resetActivityTimer).toHaveBeenCalled()
    })

    it('returns false when event detection fails', () => {
      mocks.startEventDetection.mockReturnValueOnce(false)
      expect(startCaptureEngine()).toBe(false)
    })

    it('sets click and keypress callbacks', () => {
      startCaptureEngine()
      expect(mocks.callbacks.click).not.toBe(null)
      expect(mocks.callbacks.keypress).not.toBe(null)
    })

    it('fires an immediate manual capture after 300ms', async () => {
      startCaptureEngine()
      expect(mocks.captureScreen).not.toHaveBeenCalled()

      await vi.advanceTimersByTimeAsync(300)
      expect(mocks.captureScreen).toHaveBeenCalledTimes(1)
    })
  })

  // =========================================================================
  // Stopping the Engine
  // =========================================================================

  describe('Stopping the Engine', () => {
    it('stops all timers and polling', () => {
      startCaptureEngine()
      stopCaptureEngine()

      expect(mocks.stopEventDetection).toHaveBeenCalled()
      expect(mocks.stopWindowPolling).toHaveBeenCalled()
      expect(mocks.stopUrlPolling).toHaveBeenCalled()
    })

    it('clears event callbacks', () => {
      startCaptureEngine()
      stopCaptureEngine()

      expect(mocks.callbacks.click).toBe(null)
      expect(mocks.callbacks.keypress).toBe(null)
      expect(mocks.callbacks.appSwitch).toBe(null)
      expect(mocks.callbacks.urlChange).toBe(null)
    })
  })

  // =========================================================================
  // Periodic Capture
  // =========================================================================

  describe('Periodic Capture', () => {
    it('triggers periodic capture at configured interval (3s default)', async () => {
      initCaptureEngine({ periodicIntervalMs: 3000 })
      startCaptureEngine()

      // Wait past the 300ms immediate capture
      await vi.advanceTimersByTimeAsync(300)
      mocks.captureScreen.mockClear()

      // First periodic tick at T=3000 is only 2700ms after initial capture
      // → suppressed by shared cooldown. Second tick at T=6000 fires.
      await vi.advanceTimersByTimeAsync(5700)
      expect(mocks.captureScreen).toHaveBeenCalledTimes(1)
    })

    it('does not trigger periodic capture when paused', async () => {
      initCaptureEngine({ periodicIntervalMs: 1000 })
      startCaptureEngine()
      await vi.advanceTimersByTimeAsync(300)
      mocks.captureScreen.mockClear()

      pauseCaptureEngine()

      await vi.advanceTimersByTimeAsync(5000)
      expect(mocks.captureScreen).not.toHaveBeenCalled()
    })

    it('resumes periodic capture after unpause', async () => {
      initCaptureEngine({ periodicIntervalMs: 1000 })
      startCaptureEngine()
      await vi.advanceTimersByTimeAsync(300)

      pauseCaptureEngine()
      await vi.advanceTimersByTimeAsync(3000)

      mocks.captureScreen.mockClear()
      resumeCaptureEngine()

      await vi.advanceTimersByTimeAsync(1000)
      expect(mocks.captureScreen).toHaveBeenCalled()
    })

    it('skips periodic capture when user is inactive', async () => {
      mocks.isUserActive.mockReturnValue(false)

      initCaptureEngine({ periodicIntervalMs: 1000 })
      startCaptureEngine()
      await vi.advanceTimersByTimeAsync(300)
      mocks.captureScreen.mockClear()

      await vi.advanceTimersByTimeAsync(1000)
      expect(mocks.captureScreen).not.toHaveBeenCalled()
    })

    it('does not fire periodic capture when captureOnPeriodic is false', async () => {
      initCaptureEngine({ captureOnPeriodic: false })
      startCaptureEngine()
      await vi.advanceTimersByTimeAsync(300)
      mocks.captureScreen.mockClear()

      await vi.advanceTimersByTimeAsync(10000)
      expect(mocks.captureScreen).not.toHaveBeenCalled()
    })
  })

  // =========================================================================
  // Event-Driven Captures
  // =========================================================================

  describe('Event-Driven Captures', () => {
    it('triggers capture on click event', async () => {
      initCaptureEngine({ captureOnClick: true })
      startCaptureEngine()
      await vi.advanceTimersByTimeAsync(300)
      mocks.captureScreen.mockClear()

      mocks.callbacks.click!({ x: 100, y: 200 })
      await vi.advanceTimersByTimeAsync(0)
      expect(mocks.captureScreen).toHaveBeenCalled()
    })

    it('does not trigger capture on click when captureOnClick is disabled', async () => {
      initCaptureEngine({ captureOnClick: false })
      startCaptureEngine()
      await vi.advanceTimersByTimeAsync(300)
      mocks.captureScreen.mockClear()

      mocks.callbacks.click!({ x: 100, y: 200 })
      await vi.advanceTimersByTimeAsync(0)
      expect(mocks.captureScreen).not.toHaveBeenCalled()
    })

    it('triggers capture on keypress event', async () => {
      initCaptureEngine({ captureOnKeypress: true })
      startCaptureEngine()
      await vi.advanceTimersByTimeAsync(300)
      mocks.captureScreen.mockClear()

      // Wait past the shared cooldown (keypressDebounceMs = 3000)
      await vi.advanceTimersByTimeAsync(3000)
      mocks.captureScreen.mockClear()
      mocks.callbacks.keypress!()
      await vi.advanceTimersByTimeAsync(0)
      expect(mocks.captureScreen).toHaveBeenCalled()
    })

    it('does not trigger capture on keypress when captureOnKeypress is disabled', async () => {
      initCaptureEngine({ captureOnKeypress: false })
      startCaptureEngine()
      await vi.advanceTimersByTimeAsync(300)
      mocks.captureScreen.mockClear()

      mocks.callbacks.keypress!()
      await vi.advanceTimersByTimeAsync(0)
      expect(mocks.captureScreen).not.toHaveBeenCalled()
    })

    it('triggers capture on app switch', async () => {
      initCaptureEngine({ captureOnAppSwitch: true })
      startCaptureEngine()
      await vi.advanceTimersByTimeAsync(300)
      mocks.captureScreen.mockClear()

      const newApp = { bundle_id: 'com.apple.Safari', name: 'Safari', window_title: '' }
      mocks.callbacks.appSwitch!(newApp, defaultApp)
      await vi.advanceTimersByTimeAsync(0)
      expect(mocks.captureScreen).toHaveBeenCalled()
    })

    it('starts URL polling when switching to a browser', async () => {
      mocks.isBrowser.mockReturnValue(true)
      initCaptureEngine({ captureOnAppSwitch: true })
      startCaptureEngine()
      await vi.advanceTimersByTimeAsync(300)

      const browserApp = { bundle_id: 'com.google.Chrome', name: 'Chrome', window_title: '' }
      mocks.callbacks.appSwitch!(browserApp, defaultApp)

      expect(mocks.startUrlPolling).toHaveBeenCalledWith('com.google.Chrome')
    })

    it('stops URL polling when switching to a non-browser', async () => {
      mocks.isBrowser.mockReturnValue(false)
      initCaptureEngine({ captureOnAppSwitch: true })
      startCaptureEngine()
      await vi.advanceTimersByTimeAsync(300)
      mocks.stopUrlPolling.mockClear()

      mocks.callbacks.appSwitch!(defaultApp, null)
      expect(mocks.stopUrlPolling).toHaveBeenCalled()
    })

    it('triggers capture on URL change', async () => {
      initCaptureEngine({ captureOnUrlChange: true })
      startCaptureEngine()
      await vi.advanceTimersByTimeAsync(300)
      mocks.captureScreen.mockClear()

      mocks.callbacks.urlChange!('https://new-page.com', 'https://old-page.com')
      await vi.advanceTimersByTimeAsync(0)
      expect(mocks.captureScreen).toHaveBeenCalled()
    })
  })

  // =========================================================================
  // Privacy Filter Integration
  // =========================================================================

  describe('Privacy Filter Integration', () => {
    it('blocks capture when privacy check fails', async () => {
      mocks.checkPrivacy.mockReturnValue({ allowed: false, reason: 'password_manager' })

      startCaptureEngine()
      await vi.advanceTimersByTimeAsync(300)

      expect(mocks.saveCapture).not.toHaveBeenCalled()
    })

    it('fires onPrivacyBlock callback when blocked', async () => {
      const onPrivacyBlock = vi.fn()
      setCaptureCallbacks({ onPrivacyBlock })
      mocks.checkPrivacy.mockReturnValue({ allowed: false, reason: 'blocked_app' })

      startCaptureEngine()
      await vi.advanceTimersByTimeAsync(300)

      expect(onPrivacyBlock).toHaveBeenCalledWith(defaultApp)
    })

    it('increments privacyBlockedCount in statistics', async () => {
      mocks.checkPrivacy.mockReturnValue({ allowed: false, reason: 'blocked' })
      startCaptureEngine()
      await vi.advanceTimersByTimeAsync(300)

      const stats = getCaptureStatistics()
      expect(stats.privacyBlockedCount).toBeGreaterThanOrEqual(1)
    })
  })

  // =========================================================================
  // Deduplication Integration
  // =========================================================================

  describe('Deduplication', () => {
    it('skips duplicate frames and increments counter', async () => {
      mocks.isFrameDuplicate.mockReturnValue(true)
      initCaptureEngine({ enableDeduplication: true })
      startCaptureEngine()
      await vi.advanceTimersByTimeAsync(300)

      const stats = getCaptureStatistics()
      expect(stats.duplicatesSkipped).toBeGreaterThanOrEqual(1)
      expect(mocks.saveCapture).not.toHaveBeenCalled()
    })

    it('does not check deduplication when disabled', async () => {
      initCaptureEngine({ enableDeduplication: false })
      startCaptureEngine()
      await vi.advanceTimersByTimeAsync(300)

      expect(mocks.isFrameDuplicate).not.toHaveBeenCalled()
      expect(mocks.saveCapture).toHaveBeenCalled()
    })
  })

  // =========================================================================
  // Manual Capture
  // =========================================================================

  describe('Manual Capture', () => {
    it('triggers a manual capture', async () => {
      startCaptureEngine()
      await vi.advanceTimersByTimeAsync(300)
      mocks.captureScreen.mockClear()

      await triggerManualCapture()
      expect(mocks.captureScreen).toHaveBeenCalledTimes(1)
    })

    it('does nothing when engine is stopped', async () => {
      mocks.captureScreen.mockClear()
      await triggerManualCapture()
      expect(mocks.captureScreen).not.toHaveBeenCalled()
    })

    it('skips when engine is paused (not recording)', async () => {
      startCaptureEngine()
      await vi.advanceTimersByTimeAsync(300)
      pauseCaptureEngine()
      mocks.captureScreen.mockClear()

      await triggerManualCapture()
      // performCapture checks engineState !== 'recording' and skips
      expect(mocks.captureScreen).not.toHaveBeenCalled()
    })
  })

  // =========================================================================
  // Statistics
  // =========================================================================

  describe('Statistics', () => {
    it('tracks total captures and session captures', async () => {
      startCaptureEngine()
      await vi.advanceTimersByTimeAsync(300) // immediate capture

      const stats = getCaptureStatistics()
      expect(stats.totalCaptures).toBe(1)
      expect(stats.capturesThisSession).toBe(1)
    })

    it('tracks trigger breakdown', async () => {
      initCaptureEngine({ periodicIntervalMs: 1000 })
      startCaptureEngine()
      await vi.advanceTimersByTimeAsync(300) // manual capture

      const stats = getCaptureStatistics()
      expect(stats.triggerBreakdown.manual).toBe(1)
    })

    it('tracks lastCaptureTime', async () => {
      startCaptureEngine()
      await vi.advanceTimersByTimeAsync(300)

      const stats = getCaptureStatistics()
      expect(stats.lastCaptureTime).not.toBe(null)
    })

    it('resets statistics', async () => {
      startCaptureEngine()
      await vi.advanceTimersByTimeAsync(300)
      stopCaptureEngine()

      resetCaptureStatistics()
      const stats = getCaptureStatistics()
      expect(stats.totalCaptures).toBe(0)
      expect(stats.capturesThisSession).toBe(0)
      expect(stats.duplicatesSkipped).toBe(0)
      expect(stats.privacyBlockedCount).toBe(0)
    })

    it('fires onStatisticsUpdate callback', async () => {
      const onStatisticsUpdate = vi.fn()
      setCaptureCallbacks({ onStatisticsUpdate })

      startCaptureEngine()
      await vi.advanceTimersByTimeAsync(300)

      expect(onStatisticsUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ totalCaptures: 1 })
      )
    })
  })

  // =========================================================================
  // Configuration
  // =========================================================================

  describe('Configuration', () => {
    it('returns a copy of config (not the internal reference)', () => {
      const config = getCaptureConfig()
      config.periodicIntervalMs = 99999
      expect(getCaptureConfig().periodicIntervalMs).not.toBe(99999)
    })

    it('updates config', () => {
      updateCaptureConfig({ periodicIntervalMs: 5000 })
      expect(getCaptureConfig().periodicIntervalMs).toBe(5000)
    })

    it('re-initializes privacy filter on config update', () => {
      mocks.initFromCaptureConfig.mockClear()
      updateCaptureConfig({ blockedApps: ['com.test'] })
      expect(mocks.initFromCaptureConfig).toHaveBeenCalled()
    })
  })

  // =========================================================================
  // Task Session ID
  // =========================================================================

  describe('Task Session ID', () => {
    it('sets and gets active task session ID', () => {
      setActiveTaskSessionId('session-123')
      expect(getActiveTaskSessionId()).toBe('session-123')
    })

    it('clears task session ID with null', () => {
      setActiveTaskSessionId('session-123')
      setActiveTaskSessionId(null)
      expect(getActiveTaskSessionId()).toBe(null)
    })
  })

  // =========================================================================
  // Engine Status
  // =========================================================================

  describe('getCaptureEngineStatus', () => {
    it('returns comprehensive status', () => {
      startCaptureEngine()
      const status = getCaptureEngineStatus()

      expect(status.state).toBe('recording')
      expect(status.statistics).toBeDefined()
      expect(status.privacyStats).toBeDefined()
      expect(status.config).toBeDefined()
      expect(status.sessionDuration).toBeGreaterThanOrEqual(0)
    })

    it('returns non-negative session duration when engine is stopped', () => {
      // sessionStartTime is module-level and persists across start/stop cycles,
      // so after any prior startCaptureEngine call, sessionDuration may be > 0.
      const status = getCaptureEngineStatus()
      expect(status.sessionDuration).toBeGreaterThanOrEqual(0)
    })
  })

  // =========================================================================
  // Error Handling
  // =========================================================================

  describe('Error Handling', () => {
    it('fires onCaptureError when captureScreen throws', async () => {
      const onCaptureError = vi.fn()
      setCaptureCallbacks({ onCaptureError })
      mocks.captureScreen.mockRejectedValueOnce(new Error('screen capture failed'))

      startCaptureEngine()
      await vi.advanceTimersByTimeAsync(300)

      expect(onCaptureError).toHaveBeenCalledWith(expect.any(Error))
    })

    it('handles null screenshot gracefully', async () => {
      mocks.captureScreen.mockResolvedValueOnce(null)
      startCaptureEngine()
      await vi.advanceTimersByTimeAsync(300)

      expect(mocks.saveCapture).not.toHaveBeenCalled()
    })

    it('handles getActiveWindow timeout gracefully', async () => {
      mocks.getActiveWindow.mockImplementationOnce(
        () => new Promise((resolve) => setTimeout(() => resolve(defaultApp), 5000))
      )

      startCaptureEngine()
      await vi.advanceTimersByTimeAsync(300)
      await vi.advanceTimersByTimeAsync(3000)
      // No crash — the 3s race resolves with null
    })
  })

  // =========================================================================
  // Shared Capture Cooldown
  // =========================================================================

  describe('Shared Capture Cooldown', () => {
    it('skips periodic capture when a click happened within periodicIntervalMs', async () => {
      initCaptureEngine({ periodicIntervalMs: 5000 })
      startCaptureEngine()
      await vi.advanceTimersByTimeAsync(300) // initial manual capture
      mocks.captureScreen.mockClear()

      // Click at T=2300 (2s after initial capture)
      await vi.advanceTimersByTimeAsync(2000)
      mocks.callbacks.click!({ x: 10, y: 20 })
      await vi.advanceTimersByTimeAsync(0)
      expect(mocks.captureScreen).toHaveBeenCalledTimes(1)
      mocks.captureScreen.mockClear()

      // Periodic fires at T=5300 (3s after click, < 5s periodicIntervalMs) → skip
      await vi.advanceTimersByTimeAsync(3000)
      expect(mocks.captureScreen).not.toHaveBeenCalled()

      // Next periodic at T=10300 (8s after click, >= 5s) → fire
      await vi.advanceTimersByTimeAsync(5000)
      expect(mocks.captureScreen).toHaveBeenCalledTimes(1)
    })

    it('skips keypress capture when any capture happened within keypressDebounceMs', async () => {
      initCaptureEngine({ captureOnKeypress: true })
      startCaptureEngine()
      await vi.advanceTimersByTimeAsync(300) // initial manual capture
      mocks.captureScreen.mockClear()

      // Keypress immediately after initial capture → skip (0ms < 3000ms)
      mocks.callbacks.keypress!()
      await vi.advanceTimersByTimeAsync(0)
      expect(mocks.captureScreen).not.toHaveBeenCalled()
    })

    it('allows keypress capture after keypressDebounceMs since last capture', async () => {
      initCaptureEngine({ captureOnKeypress: true })
      startCaptureEngine()
      await vi.advanceTimersByTimeAsync(300) // initial manual capture
      mocks.captureScreen.mockClear()

      // Wait 3000ms past the initial capture
      await vi.advanceTimersByTimeAsync(3000)
      mocks.captureScreen.mockClear() // clear any periodic captures
      mocks.callbacks.keypress!()
      await vi.advanceTimersByTimeAsync(0)
      expect(mocks.captureScreen).toHaveBeenCalledTimes(1)
    })

    it('never suppresses click, app_switch, or url_change captures', async () => {
      initCaptureEngine({ periodicIntervalMs: 10000 })
      startCaptureEngine()
      await vi.advanceTimersByTimeAsync(300) // initial manual capture
      mocks.captureScreen.mockClear()

      // Click immediately after initial capture → should NOT be suppressed
      mocks.callbacks.click!({ x: 1, y: 1 })
      await vi.advanceTimersByTimeAsync(0)
      expect(mocks.captureScreen).toHaveBeenCalledTimes(1)
      mocks.captureScreen.mockClear()

      // App switch immediately after click → should NOT be suppressed
      const newApp = { bundle_id: 'com.apple.Safari', name: 'Safari', window_title: '' }
      mocks.callbacks.appSwitch!(newApp, defaultApp)
      await vi.advanceTimersByTimeAsync(0)
      expect(mocks.captureScreen).toHaveBeenCalledTimes(1)
      mocks.captureScreen.mockClear()

      // URL change immediately after app switch → should NOT be suppressed
      mocks.callbacks.urlChange!('https://new.com', 'https://old.com')
      await vi.advanceTimersByTimeAsync(0)
      expect(mocks.captureScreen).toHaveBeenCalledTimes(1)
    })

    it('resets lastCaptureTime on new session start', async () => {
      startCaptureEngine()
      await vi.advanceTimersByTimeAsync(300) // initial capture sets lastCaptureTime
      stopCaptureEngine()

      // Start new session — lastCaptureTime should be reset
      startCaptureEngine()
      const stats = getCaptureStatistics()
      expect(stats.lastCaptureTime).toBe(null)
    })
  })

  // =========================================================================
  // Capture-in-progress guard
  // =========================================================================

  describe('Capture-in-progress guard', () => {
    it('skips concurrent captures', async () => {
      let resolveCapture!: (value: Buffer) => void
      mocks.captureScreen.mockImplementationOnce(() => new Promise<Buffer>((r) => { resolveCapture = r }))

      startCaptureEngine()
      // Trigger the immediate capture at 300ms — it will hang
      await vi.advanceTimersByTimeAsync(300)

      // Now try another capture via keypress — it should be skipped
      mocks.captureScreen.mockClear()
      mocks.callbacks.keypress!()
      await vi.advanceTimersByTimeAsync(0)
      expect(mocks.captureScreen).not.toHaveBeenCalled()

      // Resolve the first capture
      resolveCapture(Buffer.from('done'))
    })
  })
})
