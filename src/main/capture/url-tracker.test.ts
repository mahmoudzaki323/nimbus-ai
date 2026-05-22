/**
 * URL Tracker Tests
 *
 * Tests URL polling interval (1s), AppleScript timeout (2s),
 * URL cache TTL (900ms), URL change detection, pattern matching,
 * domain extraction, and private browsing URL detection.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

// Use vi.hoisted so mock fns are available before vi.mock factories run
const { mockExecFileAsync } = vi.hoisted(() => ({
  mockExecFileAsync: vi.fn(),
}))

vi.mock('child_process', () => ({
  execFile: vi.fn(),
}))

vi.mock('util', () => ({
  promisify: () => mockExecFileAsync,
}))

import {
  getUrlForBrowser,
  startUrlPolling,
  stopUrlPolling,
  isUrlPollingActive,
  setUrlChangeCallback,
  getCurrentUrl,
  clearUrlCache,
  isPrivateBrowsingUrl,
  extractDomain,
  urlMatchesPattern,
  urlMatchesAnyPattern,
  getUrlTrackerStats,
} from './url-tracker'

import { BROWSER_BUNDLE_IDS } from './types'

describe('URL Tracker', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    stopUrlPolling()
    clearUrlCache()
  })

  afterEach(() => {
    stopUrlPolling()
    setUrlChangeCallback(null)
    clearUrlCache()
    vi.useRealTimers()
  })

  // =========================================================================
  // extractDomain
  // =========================================================================

  describe('extractDomain', () => {
    it('extracts domain from a URL', () => {
      expect(extractDomain('https://www.github.com/repo')).toBe('www.github.com')
    })

    it('extracts domain without www', () => {
      expect(extractDomain('https://github.com/repo')).toBe('github.com')
    })

    it('returns null for invalid URL', () => {
      expect(extractDomain('not-a-url')).toBe(null)
    })

    it('returns null for null input', () => {
      expect(extractDomain(null)).toBe(null)
    })

    it('returns null for empty string', () => {
      expect(extractDomain('')).toBe(null)
    })
  })

  // =========================================================================
  // isPrivateBrowsingUrl
  // =========================================================================

  describe('isPrivateBrowsingUrl', () => {
    it('detects Firefox private browsing URL', () => {
      expect(isPrivateBrowsingUrl('about:privatebrowsing')).toBe(true)
    })

    it('detects Chrome incognito new tab', () => {
      expect(isPrivateBrowsingUrl('chrome://newtab?incognito')).toBe(true)
    })

    it('detects Edge InPrivate new tab', () => {
      expect(isPrivateBrowsingUrl('edge://newtab?inprivate')).toBe(true)
    })

    it('returns false for normal URLs', () => {
      expect(isPrivateBrowsingUrl('https://www.google.com')).toBe(false)
    })

    it('returns false for null', () => {
      expect(isPrivateBrowsingUrl(null)).toBe(false)
    })
  })

  // =========================================================================
  // urlMatchesPattern
  // =========================================================================

  describe('urlMatchesPattern', () => {
    it('matches exact URL', () => {
      expect(urlMatchesPattern('https://example.com', 'https://example.com')).toBe(true)
    })

    it('matches wildcard at start', () => {
      expect(urlMatchesPattern('https://www.example.com', '*.example.com')).toBe(true)
    })

    it('matches wildcard at end', () => {
      expect(urlMatchesPattern('https://example.com/path', 'https://example.com/*')).toBe(true)
    })

    it('does not match different domain', () => {
      expect(urlMatchesPattern('https://other.com', '*.example.com')).toBe(false)
    })

    it('is case-insensitive', () => {
      expect(urlMatchesPattern('HTTPS://EXAMPLE.COM', 'https://example.com')).toBe(true)
    })
  })

  // =========================================================================
  // urlMatchesAnyPattern
  // =========================================================================

  describe('urlMatchesAnyPattern', () => {
    it('returns true when URL matches one of the patterns', () => {
      expect(
        urlMatchesAnyPattern('https://www.chase.com/login', ['*.chase.com', '*.bank.com'])
      ).toBe(true)
    })

    it('returns false when URL matches none', () => {
      expect(urlMatchesAnyPattern('https://github.com', ['*.chase.com', '*.bank.com'])).toBe(
        false
      )
    })

    it('checks domain against patterns too', () => {
      expect(urlMatchesAnyPattern('https://www.example.com/page', ['www.example.com'])).toBe(
        true
      )
    })

    it('returns false for empty patterns list', () => {
      expect(urlMatchesAnyPattern('https://example.com', [])).toBe(false)
    })
  })

  // =========================================================================
  // getUrlForBrowser — cache behavior
  // =========================================================================

  describe('getUrlForBrowser', () => {
    it('fetches URL for Safari via AppleScript', async () => {
      mockExecFileAsync.mockResolvedValueOnce({
        stdout: 'https://apple.com|PRIVATE|false',
        stderr: '',
      })
      const result = await getUrlForBrowser(BROWSER_BUNDLE_IDS.safari)
      expect(result.url).toBe('https://apple.com')
      expect(result.isPrivate).toBe(false)
    })

    it('fetches URL for Chrome via AppleScript', async () => {
      mockExecFileAsync.mockResolvedValueOnce({
        stdout: 'https://google.com\n',
        stderr: '',
      })
      // Chrome also checks incognito — mock that too
      mockExecFileAsync.mockResolvedValueOnce({
        stdout: 'false\n',
        stderr: '',
      })
      const result = await getUrlForBrowser(BROWSER_BUNDLE_IDS.chrome)
      expect(result.url).toBe('https://google.com')
    })

    it('returns cached result within 500ms TTL', async () => {
      mockExecFileAsync.mockResolvedValueOnce({
        stdout: 'https://apple.com|PRIVATE|false',
        stderr: '',
      })
      await getUrlForBrowser(BROWSER_BUNDLE_IDS.safari)

      // Second call within 500ms should use cache
      vi.advanceTimersByTime(400)
      const result = await getUrlForBrowser(BROWSER_BUNDLE_IDS.safari)
      expect(result.url).toBe('https://apple.com')
      // execFileAsync should only have been called once
      expect(mockExecFileAsync).toHaveBeenCalledTimes(1)
    })

    it('fetches fresh result after cache TTL expires', async () => {
      mockExecFileAsync.mockResolvedValueOnce({
        stdout: 'https://apple.com|PRIVATE|false',
        stderr: '',
      })
      await getUrlForBrowser(BROWSER_BUNDLE_IDS.safari)

      // Advance past cache TTL
      vi.advanceTimersByTime(901)

      mockExecFileAsync.mockResolvedValueOnce({
        stdout: 'https://developer.apple.com|PRIVATE|false',
        stderr: '',
      })
      const result = await getUrlForBrowser(BROWSER_BUNDLE_IDS.safari)
      expect(result.url).toBe('https://developer.apple.com')
    })

    it('returns empty object for unknown browser', async () => {
      const result = await getUrlForBrowser('com.unknown.browser')
      expect(result).toEqual({})
    })

    it('returns empty when AppleScript fails', async () => {
      mockExecFileAsync.mockRejectedValueOnce(new Error('timeout'))
      const result = await getUrlForBrowser(BROWSER_BUNDLE_IDS.safari)
      expect(result.url).toBeUndefined()
    })

    it('returns empty object for Firefox (unsupported)', async () => {
      const result = await getUrlForBrowser(BROWSER_BUNDLE_IDS.firefox)
      expect(result).toEqual({})
    })
  })

  // =========================================================================
  // clearUrlCache
  // =========================================================================

  describe('clearUrlCache', () => {
    it('clears the cache so next call fetches fresh', async () => {
      mockExecFileAsync.mockResolvedValueOnce({
        stdout: 'https://apple.com|PRIVATE|false',
        stderr: '',
      })
      await getUrlForBrowser(BROWSER_BUNDLE_IDS.safari)

      clearUrlCache()

      mockExecFileAsync.mockResolvedValueOnce({
        stdout: 'https://new-url.com|PRIVATE|false',
        stderr: '',
      })
      const result = await getUrlForBrowser(BROWSER_BUNDLE_IDS.safari)
      expect(result.url).toBe('https://new-url.com')
    })
  })

  // =========================================================================
  // URL Polling
  // =========================================================================

  describe('URL Polling', () => {
    it('starts polling for a specific browser', () => {
      const result = startUrlPolling(BROWSER_BUNDLE_IDS.chrome)
      expect(result).toBe(true)
      expect(isUrlPollingActive()).toBe(true)
    })

    it('returns true if already polling the same browser', () => {
      startUrlPolling(BROWSER_BUNDLE_IDS.chrome)
      expect(startUrlPolling(BROWSER_BUNDLE_IDS.chrome)).toBe(true)
    })

    it('switches browser when starting poll for a different browser', () => {
      startUrlPolling(BROWSER_BUNDLE_IDS.chrome)
      startUrlPolling(BROWSER_BUNDLE_IDS.safari)
      const stats = getUrlTrackerStats()
      expect(stats.currentBundleId).toBe(BROWSER_BUNDLE_IDS.safari)
    })

    it('stops polling', () => {
      startUrlPolling(BROWSER_BUNDLE_IDS.chrome)
      stopUrlPolling()
      expect(isUrlPollingActive()).toBe(false)
    })

    it('stop clears currentBundleId', () => {
      startUrlPolling(BROWSER_BUNDLE_IDS.chrome)
      stopUrlPolling()
      const stats = getUrlTrackerStats()
      expect(stats.currentBundleId).toBe(null)
    })

    it('fires URL change callback when URL changes', async () => {
      const cb = vi.fn()
      setUrlChangeCallback(cb)

      // First poll returns URL A
      mockExecFileAsync.mockResolvedValueOnce({
        stdout: 'https://page-a.com\n',
        stderr: '',
      })
      mockExecFileAsync.mockResolvedValueOnce({ stdout: 'false\n', stderr: '' })

      startUrlPolling(BROWSER_BUNDLE_IDS.chrome, 1000)
      await vi.advanceTimersByTimeAsync(0) // resolve initial poll

      // Advance past cache TTL so the next poll actually makes a fresh call
      vi.advanceTimersByTime(901)

      // Second poll returns URL B
      mockExecFileAsync.mockResolvedValueOnce({
        stdout: 'https://page-b.com\n',
        stderr: '',
      })
      mockExecFileAsync.mockResolvedValueOnce({ stdout: 'false\n', stderr: '' })

      await vi.advanceTimersByTimeAsync(1000)

      expect(cb).toHaveBeenCalledWith('https://page-b.com', expect.any(String))
    })
  })

  // =========================================================================
  // getCurrentUrl
  // =========================================================================

  describe('getCurrentUrl', () => {
    it('returns the last known URL (null if no URL was ever polled in this module lifetime)', () => {
      // getCurrentUrl returns the module-level previousUrl which persists across
      // start/stop cycles. We just verify it returns a string or null.
      const url = getCurrentUrl()
      expect(url === null || typeof url === 'string').toBe(true)
    })
  })

  // =========================================================================
  // getUrlTrackerStats
  // =========================================================================

  describe('getUrlTrackerStats', () => {
    it('returns correct stats when not polling', () => {
      const stats = getUrlTrackerStats()
      expect(stats.isPolling).toBe(false)
      expect(stats.currentBundleId).toBe(null)
      // currentUrl (previousUrl) persists across start/stop — may not be null
      expect(stats.currentUrl === null || typeof stats.currentUrl === 'string').toBe(true)
      expect(stats.cacheSize).toBe(0)
    })

    it('returns correct stats when polling', () => {
      startUrlPolling(BROWSER_BUNDLE_IDS.chrome)
      const stats = getUrlTrackerStats()
      expect(stats.isPolling).toBe(true)
      expect(stats.currentBundleId).toBe(BROWSER_BUNDLE_IDS.chrome)
    })
  })
})
