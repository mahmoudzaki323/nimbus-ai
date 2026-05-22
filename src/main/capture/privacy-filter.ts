/**
 * Privacy Filter Module
 *
 * Filters out sensitive apps and content from capture.
 * Supports app blocklists, URL patterns, and automatic detection
 * of password managers and private browsing.
 */

import {
  ActiveApp,
  DEFAULT_BLOCKED_APPS,
  DEFAULT_BLOCKED_URL_PATTERNS,
  CaptureConfig
} from './types'
import { urlMatchesAnyPattern, isPrivateBrowsingUrl } from './url-tracker'
import { getSetting, setSetting } from '../storage/database'

/**
 * Result of a privacy check
 */
export interface PrivacyCheckResult {
  allowed: boolean
  reason?: string
  blockedBy?: 'app' | 'url' | 'private_browsing' | 'password_manager' | 'user_blocklist' | 'sensitive_title'
}

/**
 * Privacy filter configuration
 */
export interface PrivacyFilterConfig {
  blockedApps: string[]
  blockedUrls: string[]
  skipPasswordManagers: boolean
  skipPrivateBrowsing: boolean
  userBlockedApps: string[]
  userBlockedUrls: string[]
}

// Default configuration
let config: PrivacyFilterConfig = {
  blockedApps: [...DEFAULT_BLOCKED_APPS],
  blockedUrls: [...DEFAULT_BLOCKED_URL_PATTERNS],
  skipPasswordManagers: true,
  skipPrivateBrowsing: true,
  userBlockedApps: [],
  userBlockedUrls: []
}

// Statistics
let blockedCounts = {
  app: 0,
  url: 0,
  private_browsing: 0,
  password_manager: 0,
  user_blocklist: 0,
  sensitive_title: 0
}

/**
 * Check if an app is a password manager
 */
function isPasswordManager(bundleId: string | null): boolean {
  if (!bundleId) return false

  const passwordManagerPatterns = [
    '1password',
    'lastpass',
    'bitwarden',
    'dashlane',
    'keeper',
    'keepass',
    'enpass',
    'roboform',
    'nordpass',
    'keychain'
  ]

  const lowerBundleId = bundleId.toLowerCase()
  return passwordManagerPatterns.some((pattern) => lowerBundleId.includes(pattern))
}

/**
 * Check if an app is in the blocked list
 */
function isAppBlocked(bundleId: string | null, blockedApps: string[]): boolean {
  if (!bundleId) return false
  return blockedApps.includes(bundleId)
}

/**
 * Check if a URL matches blocked patterns
 */
function isUrlBlocked(url: string | null, blockedPatterns: string[]): boolean {
  if (!url) return false
  return urlMatchesAnyPattern(url, blockedPatterns)
}

// Pre-compiled at module load — avoids re-creating 16 RegExp objects per capture
const SENSITIVE_TITLE_PATTERNS: readonly RegExp[] = [
  /password/i,
  /login.*bank/i,
  /bank.*login/i,
  /sign.*in.*bank/i,
  /secure.*login/i,
  /two.*factor/i,
  /2fa/i,
  /authenticator/i,
  /verify.*identity/i,
  /security.*code/i,
  /credit.*card/i,
  /social.*security/i,
  /\bssn\b/i,
  /incognito/i,
  /private.*browsing/i,
  /inprivate/i
]

/**
 * Check if the window title suggests sensitive content
 */
function hasSensitiveTitle(title: string | null): boolean {
  if (!title) return false
  return SENSITIVE_TITLE_PATTERNS.some((pattern) => pattern.test(title))
}

/**
 * Perform a privacy check on an app and URL
 */
export function checkPrivacy(
  app: ActiveApp | null,
  url: string | null,
  isPrivateBrowsing: boolean = false
): PrivacyCheckResult {
  // If we couldn't determine the active app, allow the capture.
  // getActiveWindow() commonly returns null due to permission probes,
  // osascript throttling, or timeout races — blocking here would
  // suppress most legitimate captures.
  if (!app || !app.bundle_id) {
    return { allowed: true }
  }

  const bundleId = app.bundle_id

  // Check password managers first
  if (config.skipPasswordManagers && isPasswordManager(bundleId)) {
    blockedCounts.password_manager++
    return {
      allowed: false,
      reason: `Password manager detected: ${app.name}`,
      blockedBy: 'password_manager'
    }
  }

  // Check default blocked apps
  if (isAppBlocked(bundleId, config.blockedApps)) {
    blockedCounts.app++
    return {
      allowed: false,
      reason: `Blocked app: ${app.name}`,
      blockedBy: 'app'
    }
  }

  // Check user blocked apps
  if (isAppBlocked(bundleId, config.userBlockedApps)) {
    blockedCounts.user_blocklist++
    return {
      allowed: false,
      reason: `User blocked app: ${app.name}`,
      blockedBy: 'user_blocklist'
    }
  }

  // Check private browsing
  if (config.skipPrivateBrowsing) {
    if (isPrivateBrowsing || isPrivateBrowsingUrl(url)) {
      blockedCounts.private_browsing++
      return {
        allowed: false,
        reason: 'Private browsing detected',
        blockedBy: 'private_browsing'
      }
    }
  }

  // Check URL patterns
  if (url) {
    // Check default blocked URLs
    if (isUrlBlocked(url, config.blockedUrls)) {
      blockedCounts.url++
      return {
        allowed: false,
        reason: `Blocked URL pattern: ${url}`,
        blockedBy: 'url'
      }
    }

    // Check user blocked URLs
    if (isUrlBlocked(url, config.userBlockedUrls)) {
      blockedCounts.user_blocklist++
      return {
        allowed: false,
        reason: `User blocked URL: ${url}`,
        blockedBy: 'user_blocklist'
      }
    }
  }

  // Check sensitive window title
  if (hasSensitiveTitle(app.window_title)) {
    blockedCounts.sensitive_title++
    console.log('[PrivacyFilter] Capture blocked: sensitive window title detected')
    return {
      allowed: false,
      reason: 'Sensitive content detected',
      blockedBy: 'sensitive_title'
    }
  }

  return { allowed: true }
}

/**
 * Quick check if app is allowed (without URL check)
 */
export function isAppAllowed(app: ActiveApp | null): boolean {
  // Match checkPrivacy() behaviour: when we can't determine the app,
  // allow the capture rather than silently discarding it.
  if (!app || !app.bundle_id) return true

  const bundleId = app.bundle_id

  if (config.skipPasswordManagers && isPasswordManager(bundleId)) {
    return false
  }

  if (isAppBlocked(bundleId, config.blockedApps)) {
    return false
  }

  if (isAppBlocked(bundleId, config.userBlockedApps)) {
    return false
  }

  return true
}

/**
 * Update the privacy filter configuration
 */
export function updatePrivacyConfig(newConfig: Partial<PrivacyFilterConfig>): void {
  config = {
    ...config,
    ...newConfig
  }
  console.log('[PrivacyFilter] Configuration updated')
}

/**
 * Load user blocklists from SQLite settings
 */
export function loadBlocklistsFromStorage(): void {
  try {
    const appsJson = getSetting('user_blocked_apps')
    if (appsJson) {
      const apps = JSON.parse(appsJson)
      if (Array.isArray(apps)) {
        config.userBlockedApps = apps
      }
    }

    const urlsJson = getSetting('user_blocked_urls')
    if (urlsJson) {
      const urls = JSON.parse(urlsJson)
      if (Array.isArray(urls)) {
        config.userBlockedUrls = urls
      }
    }

    console.log(
      `[PrivacyFilter] Loaded blocklists from storage: ${config.userBlockedApps.length} apps, ${config.userBlockedUrls.length} URLs`
    )
  } catch (error) {
    console.error('[PrivacyFilter] Failed to load blocklists from storage:', error)
  }
}

/**
 * Save user blocklists to SQLite settings
 */
function saveBlocklistsToStorage(): void {
  try {
    setSetting('user_blocked_apps', JSON.stringify(config.userBlockedApps))
    setSetting('user_blocked_urls', JSON.stringify(config.userBlockedUrls))
  } catch (error) {
    console.error('[PrivacyFilter] Failed to save blocklists to storage:', error)
  }
}

/**
 * Add an app to the user blocklist
 */
export function addBlockedApp(bundleId: string): void {
  if (!config.userBlockedApps.includes(bundleId)) {
    config.userBlockedApps.push(bundleId)
    saveBlocklistsToStorage()
    console.log(`[PrivacyFilter] Added blocked app: ${bundleId}`)
  }
}

/**
 * Remove an app from the user blocklist
 */
export function removeBlockedApp(bundleId: string): void {
  const index = config.userBlockedApps.indexOf(bundleId)
  if (index > -1) {
    config.userBlockedApps.splice(index, 1)
    saveBlocklistsToStorage()
    console.log(`[PrivacyFilter] Removed blocked app: ${bundleId}`)
  }
}

/**
 * Add a URL pattern to the user blocklist
 */
export function addBlockedUrl(pattern: string): void {
  if (!config.userBlockedUrls.includes(pattern)) {
    config.userBlockedUrls.push(pattern)
    saveBlocklistsToStorage()
    console.log(`[PrivacyFilter] Added blocked URL pattern: ${pattern}`)
  }
}

/**
 * Remove a URL pattern from the user blocklist
 */
export function removeBlockedUrl(pattern: string): void {
  const index = config.userBlockedUrls.indexOf(pattern)
  if (index > -1) {
    config.userBlockedUrls.splice(index, 1)
    saveBlocklistsToStorage()
    console.log(`[PrivacyFilter] Removed blocked URL pattern: ${pattern}`)
  }
}

/**
 * Get the current configuration
 */
export function getPrivacyConfig(): PrivacyFilterConfig {
  return { ...config }
}

/**
 * Get all blocked apps (combined default + user)
 */
export function getAllBlockedApps(): string[] {
  return [...config.blockedApps, ...config.userBlockedApps]
}

/**
 * Get all blocked URL patterns (combined default + user)
 */
export function getAllBlockedUrls(): string[] {
  return [...config.blockedUrls, ...config.userBlockedUrls]
}

/**
 * Get privacy filter statistics
 */
export interface PrivacyFilterStats {
  blockedByApp: number
  blockedByUrl: number
  blockedByPrivateBrowsing: number
  blockedByPasswordManager: number
  blockedByUserList: number
  blockedBySensitiveTitle: number
  totalBlocked: number
  config: PrivacyFilterConfig
}

export function getPrivacyStats(): PrivacyFilterStats {
  return {
    blockedByApp: blockedCounts.app,
    blockedByUrl: blockedCounts.url,
    blockedByPrivateBrowsing: blockedCounts.private_browsing,
    blockedByPasswordManager: blockedCounts.password_manager,
    blockedByUserList: blockedCounts.user_blocklist,
    blockedBySensitiveTitle: blockedCounts.sensitive_title,
    totalBlocked: Object.values(blockedCounts).reduce((a, b) => a + b, 0),
    config: { ...config }
  }
}

/**
 * Reset privacy statistics
 */
export function resetPrivacyStats(): void {
  blockedCounts = {
    app: 0,
    url: 0,
    private_browsing: 0,
    password_manager: 0,
    user_blocklist: 0,
    sensitive_title: 0
  }
}

/**
 * Initialize privacy filter from capture config
 */
export function initFromCaptureConfig(captureConfig: CaptureConfig): void {
  config = {
    ...config,
    blockedApps: [...DEFAULT_BLOCKED_APPS, ...captureConfig.blockedApps],
    blockedUrls: [...DEFAULT_BLOCKED_URL_PATTERNS, ...captureConfig.blockedUrls],
    skipPasswordManagers: captureConfig.skipPasswordManagers,
    skipPrivateBrowsing: captureConfig.skipPrivateBrowsing
  }
  loadBlocklistsFromStorage()
  console.log('[PrivacyFilter] Initialized from capture config')
}
