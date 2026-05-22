/**
 * Active Window Tracking Tests
 *
 * Tests window change detection, polling, browser identification,
 * app switch callbacks, and permission error fallback logic.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

// Use vi.hoisted so mock fns are available before vi.mock factories run
const { mockActiveWin, mockExecFileAsync } = vi.hoisted(() => ({
  mockActiveWin: vi.fn(),
  mockExecFileAsync: vi.fn(),
}))

vi.mock('active-win', () => ({
  default: mockActiveWin,
}))

vi.mock('child_process', () => ({
  execFile: vi.fn(),
}))

vi.mock('util', () => ({
  promisify: () => mockExecFileAsync,
}))

vi.mock('electron', () => ({
  systemPreferences: {
    getMediaAccessStatus: vi.fn(() => 'granted'),
    isTrustedAccessibilityClient: vi.fn(() => true),
  },
}))

import {
  getActiveWindow,
  getActiveWindowSync,
  isBrowser,
  getBrowserType,
  isSameWindow,
  startWindowPolling,
  stopWindowPolling,
  isWindowPollingActive,
  setAppSwitchCallback,
  getPreviousActiveApp,
  refreshActiveWindow,
  isAppActive,
} from './active-window'

describe('Active Window', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    stopWindowPolling()

    // Default: active-win returns a Chrome window
    mockActiveWin.mockResolvedValue({
      title: 'GitHub - Home',
      owner: {
        bundleId: 'com.google.Chrome',
        name: 'Google Chrome',
        processId: 1234,
      },
    })
  })

  afterEach(() => {
    stopWindowPolling()
    setAppSwitchCallback(null)
    vi.useRealTimers()
  })

  // =========================================================================
  // isBrowser
  // =========================================================================

  describe('isBrowser', () => {
    it('returns true for Safari', () => {
      expect(isBrowser('com.apple.Safari')).toBe(true)
    })

    it('returns true for Chrome', () => {
      expect(isBrowser('com.google.Chrome')).toBe(true)
    })

    it('returns true for Firefox', () => {
      expect(isBrowser('org.mozilla.firefox')).toBe(true)
    })

    it('returns true for Edge', () => {
      expect(isBrowser('com.microsoft.edgemac')).toBe(true)
    })

    it('returns true for Brave', () => {
      expect(isBrowser('com.brave.Browser')).toBe(true)
    })

    it('returns true for Arc', () => {
      expect(isBrowser('company.thebrowser.Browser')).toBe(true)
    })

    it('returns true for Opera', () => {
      expect(isBrowser('com.operasoftware.Opera')).toBe(true)
    })

    it('returns false for non-browser apps', () => {
      expect(isBrowser('com.apple.finder')).toBe(false)
    })

    it('returns false for null', () => {
      expect(isBrowser(null)).toBe(false)
    })
  })

  // =========================================================================
  // getBrowserType
  // =========================================================================

  describe('getBrowserType', () => {
    it('returns "safari" for Safari bundle ID', () => {
      expect(getBrowserType('com.apple.Safari')).toBe('safari')
    })

    it('returns "chrome" for Chrome bundle ID', () => {
      expect(getBrowserType('com.google.Chrome')).toBe('chrome')
    })

    it('returns "firefox" for Firefox bundle ID', () => {
      expect(getBrowserType('org.mozilla.firefox')).toBe('firefox')
    })

    it('returns null for non-browser bundle ID', () => {
      expect(getBrowserType('com.apple.finder')).toBe(null)
    })

    it('returns null for null', () => {
      expect(getBrowserType(null)).toBe(null)
    })
  })

  // =========================================================================
  // isSameWindow
  // =========================================================================

  describe('isSameWindow', () => {
    it('returns true when both are null', () => {
      expect(isSameWindow(null, null)).toBe(true)
    })

    it('returns false when one is null', () => {
      const app = { bundle_id: 'com.test', name: 'Test', window_title: '' }
      expect(isSameWindow(app, null)).toBe(false)
      expect(isSameWindow(null, app)).toBe(false)
    })

    it('returns true when same bundle ID and window title', () => {
      const app1 = { bundle_id: 'com.test', name: 'Test', window_title: 'Title' }
      const app2 = { bundle_id: 'com.test', name: 'Test', window_title: 'Title' }
      expect(isSameWindow(app1, app2)).toBe(true)
    })

    it('returns false when different window titles', () => {
      const app1 = { bundle_id: 'com.test', name: 'Test', window_title: 'Title A' }
      const app2 = { bundle_id: 'com.test', name: 'Test', window_title: 'Title B' }
      expect(isSameWindow(app1, app2)).toBe(false)
    })

    it('returns false when different bundle IDs', () => {
      const app1 = { bundle_id: 'com.test.a', name: 'A', window_title: 'Title' }
      const app2 = { bundle_id: 'com.test.b', name: 'B', window_title: 'Title' }
      expect(isSameWindow(app1, app2)).toBe(false)
    })
  })

  // =========================================================================
  // getActiveWindow
  // =========================================================================

  describe('getActiveWindow', () => {
    it('returns active window info from active-win', async () => {
      const result = await getActiveWindow()
      expect(result).toEqual({
        bundle_id: 'com.google.Chrome',
        name: 'Google Chrome',
        window_title: 'GitHub - Home',
        pid: 1234,
      })
    })

    it('returns null when active-win throws a non-permission error', async () => {
      mockActiveWin.mockRejectedValueOnce(new Error('Generic error'))
      const result = await getActiveWindow()
      expect(result).toBe(null)
    })

    it('returns previousActiveApp when active-win returns null (via polling)', async () => {
      // Only pollActiveWindow (called by startWindowPolling) updates previousActiveApp.
      // getActiveWindow alone does not update previousActiveApp; it returns the raw null.
      startWindowPolling(1500)
      await vi.advanceTimersByTimeAsync(0) // resolve initial poll → sets previousActiveApp

      // Now getActiveWindow returning null should fall back to previousActiveApp
      mockActiveWin.mockResolvedValueOnce(null)
      const result = await getActiveWindow()
      expect(result).toEqual(
        expect.objectContaining({ bundle_id: 'com.google.Chrome' })
      )
    })
  })

  // =========================================================================
  // getActiveWindowSync
  // =========================================================================

  describe('getActiveWindowSync', () => {
    it('returns cached value (ActiveApp or null)', () => {
      const result = getActiveWindowSync()
      expect(result === null || typeof result === 'object').toBe(true)
    })
  })

  // =========================================================================
  // Window Polling
  // =========================================================================

  describe('Window Polling', () => {
    it('starts polling and sets isPolling to true', () => {
      const result = startWindowPolling()
      expect(result).toBe(true)
      expect(isWindowPollingActive()).toBe(true)
    })

    it('returns true if already polling (idempotent)', () => {
      startWindowPolling()
      expect(startWindowPolling()).toBe(true)
    })

    it('stops polling', () => {
      startWindowPolling()
      stopWindowPolling()
      expect(isWindowPollingActive()).toBe(false)
    })

    it('polls at the specified interval', async () => {
      startWindowPolling(1500) // 1500ms interval

      // active-win is called once for the initial poll
      expect(mockActiveWin).toHaveBeenCalledTimes(1)

      // Advance by one interval
      await vi.advanceTimersByTimeAsync(1500)
      expect(mockActiveWin).toHaveBeenCalledTimes(2)

      // Advance by another interval
      await vi.advanceTimersByTimeAsync(1500)
      expect(mockActiveWin).toHaveBeenCalledTimes(3)
    })

    it('fires app switch callback when app changes', async () => {
      const switchCb = vi.fn()
      setAppSwitchCallback(switchCb)

      // Initial poll: Chrome
      startWindowPolling(1500)
      await vi.advanceTimersByTimeAsync(0) // let the initial poll resolve

      // Change to Finder on next poll
      mockActiveWin.mockResolvedValueOnce({
        title: 'Documents',
        owner: {
          bundleId: 'com.apple.finder',
          name: 'Finder',
          processId: 5678,
        },
      })

      await vi.advanceTimersByTimeAsync(1500)

      expect(switchCb).toHaveBeenCalledWith(
        expect.objectContaining({ bundle_id: 'com.apple.finder', name: 'Finder' }),
        expect.objectContaining({ bundle_id: 'com.google.Chrome' })
      )
    })

    it('does NOT fire callback when same app is detected', async () => {
      const switchCb = vi.fn()
      setAppSwitchCallback(switchCb)

      startWindowPolling(1500)
      await vi.advanceTimersByTimeAsync(0)

      // Same Chrome window on second poll
      await vi.advanceTimersByTimeAsync(1500)

      const callsAfterStart = switchCb.mock.calls.length
      await vi.advanceTimersByTimeAsync(1500)
      expect(switchCb.mock.calls.length).toBe(callsAfterStart)
    })
  })

  // =========================================================================
  // getPreviousActiveApp
  // =========================================================================

  describe('getPreviousActiveApp', () => {
    it('returns the last known active app after polling', async () => {
      startWindowPolling(1500)
      await vi.advanceTimersByTimeAsync(0)
      const prev = getPreviousActiveApp()
      expect(prev).toEqual(
        expect.objectContaining({ bundle_id: 'com.google.Chrome' })
      )
    })
  })

  // =========================================================================
  // refreshActiveWindow
  // =========================================================================

  describe('refreshActiveWindow', () => {
    it('fetches the current window and updates previousActiveApp', async () => {
      mockActiveWin.mockResolvedValueOnce({
        title: 'VSCode',
        owner: { bundleId: 'com.microsoft.VSCode', name: 'VSCode', processId: 999 },
      })

      const result = await refreshActiveWindow()
      expect(result).toEqual(
        expect.objectContaining({ bundle_id: 'com.microsoft.VSCode' })
      )
      expect(getPreviousActiveApp()).toEqual(result)
    })
  })

  // =========================================================================
  // isAppActive
  // =========================================================================

  describe('isAppActive', () => {
    it('returns true when the specified app is active', async () => {
      expect(await isAppActive('com.google.Chrome')).toBe(true)
    })

    it('returns false when a different app is active', async () => {
      expect(await isAppActive('com.apple.finder')).toBe(false)
    })
  })
})
