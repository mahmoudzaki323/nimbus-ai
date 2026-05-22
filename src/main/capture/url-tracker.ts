/**
 * URL Tracking Module
 *
 * Extracts URLs from browser windows using AppleScript (macOS).
 * Supports Safari, Chrome, Firefox, and other Chromium-based browsers.
 */

import { execFile } from 'child_process'
import { promisify } from 'util'
import { AppleScriptResult, BROWSER_BUNDLE_IDS } from './types'

const execFileAsync = promisify(execFile)

// State
let previousUrl: string | null = null
let urlChangeCallback: ((newUrl: string, oldUrl: string | null) => void) | null = null
let pollingInterval: ReturnType<typeof setInterval> | null = null
let isPolling = false
let currentBundleId: string | null = null

// Default polling interval (ms)
const DEFAULT_POLL_INTERVAL = 1000

// Cache for URL results to avoid repeated AppleScript calls
const urlCache: Map<string, { url: string | null; timestamp: number }> = new Map()
const CACHE_TTL_MS = 900

/**
 * Execute AppleScript and return the result
 */
async function execAppleScript(script: string): Promise<string | null> {
  try {
    const { stdout, stderr } = await execFileAsync('osascript', ['-e', script], {
      timeout: 2000 // 2 second timeout
    })

    if (stderr) {
      console.warn('[URLTracker] AppleScript warning:', stderr)
    }

    return stdout.trim() || null
  } catch {
    // This is expected when the browser isn't running or doesn't have windows
    return null
  }
}

/**
 * Get URL from Safari
 */
async function getSafariUrl(): Promise<AppleScriptResult> {
  const script = `
    tell application "Safari"
      if (count of windows) > 0 then
        set currentTab to current tab of window 1
        set tabUrl to URL of currentTab
        set isPrivate to false
        try
          set isPrivate to private browsing of window 1
        end try
        return tabUrl & "|PRIVATE|" & isPrivate
      end if
    end tell
  `

  const result = await execAppleScript(script)
  if (!result) return {}

  const parts = result.split('|PRIVATE|')
  return {
    url: parts[0] || undefined,
    isPrivate: parts[1] === 'true'
  }
}

/**
 * Get URL from Chrome (and Chromium-based browsers)
 */
async function getChromeUrl(appName: string = 'Google Chrome'): Promise<AppleScriptResult> {
  const script = `
    tell application "${appName}"
      if (count of windows) > 0 then
        set activeTab to active tab of window 1
        set tabUrl to URL of activeTab
        return tabUrl
      end if
    end tell
  `

  const result = await execAppleScript(script)
  if (!result) return {}

  return { url: result }
}

/**
 * Check if Chrome window is incognito
 */
async function isChromeIncognito(appName: string = 'Google Chrome'): Promise<boolean> {
  const script = `
    tell application "${appName}"
      if (count of windows) > 0 then
        try
          set windowMode to mode of window 1
          if windowMode is "incognito" then
            return "true"
          end if
        end try
        return "false"
      end if
    end tell
  `

  const result = await execAppleScript(script)
  return result === 'true'
}

/**
 * Get URL from Firefox
 */
async function getFirefoxUrl(): Promise<AppleScriptResult> {
  // Firefox doesn't support AppleScript well for URL extraction
  // We need to use a different approach - parse the window title
  // Firefox window title format is typically: "Page Title — Mozilla Firefox"
  // For now, return empty - Firefox URL tracking requires additional setup
  return {}
}

/**
 * Get URL from Arc browser
 */
async function getArcUrl(): Promise<AppleScriptResult> {
  const script = `
    tell application "Arc"
      if (count of windows) > 0 then
        tell front window
          set tabUrl to URL of active tab
          return tabUrl
        end tell
      end if
    end tell
  `

  const result = await execAppleScript(script)
  if (!result) return {}

  return { url: result }
}

/**
 * Get URL from Brave browser
 */
async function getBraveUrl(): Promise<AppleScriptResult> {
  return getChromeUrl('Brave Browser')
}

/**
 * Get URL from Edge browser
 */
async function getEdgeUrl(): Promise<AppleScriptResult> {
  return getChromeUrl('Microsoft Edge')
}

/**
 * Get URL from Opera browser
 */
async function getOperaUrl(): Promise<AppleScriptResult> {
  return getChromeUrl('Opera')
}

/**
 * Get URL for a browser by bundle ID
 */
export async function getUrlForBrowser(bundleId: string): Promise<AppleScriptResult> {
  // Check cache first
  const cached = urlCache.get(bundleId)
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
    return { url: cached.url || undefined }
  }

  let result: AppleScriptResult = {}

  switch (bundleId) {
    case BROWSER_BUNDLE_IDS.safari:
      result = await getSafariUrl()
      break
    case BROWSER_BUNDLE_IDS.chrome:
      result = await getChromeUrl()
      if (!result.isPrivate) {
        result.isPrivate = await isChromeIncognito()
      }
      break
    case BROWSER_BUNDLE_IDS.firefox:
      result = await getFirefoxUrl()
      break
    case BROWSER_BUNDLE_IDS.arc:
      result = await getArcUrl()
      break
    case BROWSER_BUNDLE_IDS.brave:
      result = await getBraveUrl()
      if (!result.isPrivate) {
        result.isPrivate = await isChromeIncognito('Brave Browser')
      }
      break
    case BROWSER_BUNDLE_IDS.edge:
      result = await getEdgeUrl()
      if (!result.isPrivate) {
        result.isPrivate = await isChromeIncognito('Microsoft Edge')
      }
      break
    case BROWSER_BUNDLE_IDS.opera:
      result = await getOperaUrl()
      break
    default:
      console.log(`[URLTracker] Unknown browser bundle ID: ${bundleId}`)
  }

  // Update cache
  urlCache.set(bundleId, { url: result.url || null, timestamp: Date.now() })

  return result
}

/**
 * Poll for URL changes
 */
async function pollUrl(): Promise<void> {
  if (!currentBundleId) return

  const result = await getUrlForBrowser(currentBundleId)
  const newUrl = result.url || null

  if (newUrl && newUrl !== previousUrl) {
    if (urlChangeCallback) {
      urlChangeCallback(newUrl, previousUrl)
    }
  }

  previousUrl = newUrl
}

/**
 * Start URL polling for a specific browser
 */
export function startUrlPolling(
  bundleId: string,
  intervalMs: number = DEFAULT_POLL_INTERVAL
): boolean {
  if (isPolling && currentBundleId === bundleId) {
    return true
  }

  // Stop existing polling if for a different browser
  if (isPolling) {
    stopUrlPolling()
  }

  currentBundleId = bundleId

  try {
    // Initial poll
    pollUrl()

    // Start interval
    pollingInterval = setInterval(pollUrl, intervalMs)
    isPolling = true
    console.log(`[URLTracker] Started polling for ${bundleId}`)
    return true
  } catch (error) {
    console.error('[URLTracker] Failed to start polling:', error)
    return false
  }
}

/**
 * Stop URL polling
 */
export function stopUrlPolling(): void {
  if (pollingInterval) {
    clearInterval(pollingInterval)
    pollingInterval = null
  }
  isPolling = false
  currentBundleId = null
  console.log('[URLTracker] Stopped polling')
}

/**
 * Check if URL polling is active
 */
export function isUrlPollingActive(): boolean {
  return isPolling
}

/**
 * Set callback for URL change events
 */
export function setUrlChangeCallback(
  callback: ((newUrl: string, oldUrl: string | null) => void) | null
): void {
  urlChangeCallback = callback
}

/**
 * Get the current URL (cached)
 */
export function getCurrentUrl(): string | null {
  return previousUrl
}

/**
 * Clear the URL cache
 */
export function clearUrlCache(): void {
  urlCache.clear()
}

// Pre-compiled at module load — avoids re-creating RegExp objects per capture
const PRIVATE_BROWSING_PATTERNS: readonly RegExp[] = [
  /^about:privatebrowsing/i,
  /^chrome:\/\/newtab.*incognito/i,
  /^edge:\/\/newtab.*inprivate/i
]

/**
 * Check if a URL matches private browsing patterns
 */
export function isPrivateBrowsingUrl(url: string | null): boolean {
  if (!url) return false
  return PRIVATE_BROWSING_PATTERNS.some((pattern) => pattern.test(url))
}

/**
 * Extract domain from URL
 */
export function extractDomain(url: string | null): string | null {
  if (!url) return null

  try {
    const urlObj = new URL(url)
    return urlObj.hostname
  } catch {
    return null
  }
}

// Compiled regex cache: pattern string → RegExp. Same pattern always produces the same regex.
const compiledPatternCache = new Map<string, RegExp>()

function getCompiledPattern(pattern: string): RegExp {
  let regex = compiledPatternCache.get(pattern)
  if (!regex) {
    const regexPattern = pattern
      .replace(/[.+?^${}()|[\]\\]/g, '\\$&') // Escape special chars except *
      .replace(/\*/g, '.*') // Convert * to .*
      .replace(/(\.\*)+/g, '.*') // Collapse consecutive .* to prevent ReDoS
    regex = new RegExp(`^${regexPattern}$`, 'i')
    compiledPatternCache.set(pattern, regex)
  }
  return regex
}

/**
 * Check if URL matches a pattern
 * Supports wildcards: *.example.com, example.com/*
 */
export function urlMatchesPattern(url: string, pattern: string): boolean {
  return getCompiledPattern(pattern).test(url)
}

/**
 * Check if URL matches any pattern in a list
 */
export function urlMatchesAnyPattern(url: string, patterns: string[]): boolean {
  const domain = extractDomain(url)
  const fullUrl = url

  for (const pattern of patterns) {
    // Check against full URL
    if (urlMatchesPattern(fullUrl, pattern)) {
      return true
    }
    // Check against domain only
    if (domain && urlMatchesPattern(domain, pattern)) {
      return true
    }
  }

  return false
}

/**
 * Get URL tracker statistics
 */
export interface UrlTrackerStats {
  isPolling: boolean
  currentBundleId: string | null
  currentUrl: string | null
  cacheSize: number
}

export function getUrlTrackerStats(): UrlTrackerStats {
  return {
    isPolling,
    currentBundleId,
    currentUrl: previousUrl,
    cacheSize: urlCache.size
  }
}
