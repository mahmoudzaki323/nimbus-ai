/**
 * Privacy Filter Tests
 *
 * Tests the multi-layer privacy filter that protects sensitive content
 * from being captured. Security-critical — a bug here could record
 * banking credentials or password manager data.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest'

// Mock dependencies before importing the module under test
vi.mock('../storage/database', () => ({
  getSetting: vi.fn(() => null),
  setSetting: vi.fn(),
}))

vi.mock('./url-tracker', () => ({
  urlMatchesAnyPattern: (url: string, patterns: string[]) => {
    for (const pattern of patterns) {
      const regexPattern = pattern
        .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
        .replace(/\*/g, '.*')
      const regex = new RegExp(`^${regexPattern}$`, 'i')
      if (regex.test(url)) return true
      // Also check against domain
      try {
        const urlObj = new URL(url)
        if (regex.test(urlObj.hostname)) return true
      } catch {
        // not a valid URL
      }
    }
    return false
  },
  isPrivateBrowsingUrl: (url: string | null) => {
    if (!url) return false
    const privatePatterns = [
      /^about:privatebrowsing/i,
      /^chrome:\/\/newtab.*incognito/i,
      /^edge:\/\/newtab.*inprivate/i,
    ]
    return privatePatterns.some((p) => p.test(url))
  },
}))

import {
  checkPrivacy,
  updatePrivacyConfig,
  resetPrivacyStats,
  getPrivacyStats,
  isAppAllowed,
  addBlockedApp,
  removeBlockedApp,
  addBlockedUrl,
  removeBlockedUrl,
  getPrivacyConfig,
} from './privacy-filter'

import type { ActiveApp } from './types'

// Helper to create an ActiveApp object
function makeApp(bundleId: string | null, name: string, windowTitle = ''): ActiveApp {
  return { bundle_id: bundleId, name, window_title: windowTitle }
}

describe('Privacy Filter', () => {
  beforeEach(() => {
    // Reset config to a known state before each test
    updatePrivacyConfig({
      blockedApps: [],
      blockedUrls: [],
      skipPasswordManagers: true,
      skipPrivateBrowsing: true,
      userBlockedApps: [],
      userBlockedUrls: [],
    })
    resetPrivacyStats()
  })

  // =========================================================================
  // Layer 1: Password Managers
  // =========================================================================

  describe('Password Manager Detection', () => {
    it('blocks 1Password by bundle ID', () => {
      const app = makeApp('com.1password.1password', '1Password')
      const result = checkPrivacy(app, null)
      expect(result.allowed).toBe(false)
      expect(result.blockedBy).toBe('password_manager')
    })

    it('blocks Bitwarden by bundle ID', () => {
      const app = makeApp('com.bitwarden.desktop', 'Bitwarden')
      const result = checkPrivacy(app, null)
      expect(result.allowed).toBe(false)
      expect(result.blockedBy).toBe('password_manager')
    })

    it('blocks LastPass by bundle ID', () => {
      const app = makeApp('com.lastpass.LastPass', 'LastPass')
      const result = checkPrivacy(app, null)
      expect(result.allowed).toBe(false)
      expect(result.blockedBy).toBe('password_manager')
    })

    it('blocks Dashlane by bundle ID', () => {
      const app = makeApp('com.dashlane.dashlane', 'Dashlane')
      const result = checkPrivacy(app, null)
      expect(result.allowed).toBe(false)
      expect(result.blockedBy).toBe('password_manager')
    })

    it('blocks KeePass by bundle ID', () => {
      const app = makeApp('com.keepassx.keepassx', 'KeePassX')
      const result = checkPrivacy(app, null)
      expect(result.allowed).toBe(false)
      expect(result.blockedBy).toBe('password_manager')
    })

    it('blocks KeePassXC by bundle ID', () => {
      const app = makeApp('org.keepassxc.keepassxc', 'KeePassXC')
      const result = checkPrivacy(app, null)
      expect(result.allowed).toBe(false)
      expect(result.blockedBy).toBe('password_manager')
    })

    it('blocks Apple Keychain Access', () => {
      const app = makeApp('com.apple.keychainaccess', 'Keychain Access')
      const result = checkPrivacy(app, null)
      expect(result.allowed).toBe(false)
      expect(result.blockedBy).toBe('password_manager')
    })

    it('blocks password managers case-insensitively', () => {
      const app = makeApp('COM.1PASSWORD.1PASSWORD', '1Password')
      const result = checkPrivacy(app, null)
      expect(result.allowed).toBe(false)
      expect(result.blockedBy).toBe('password_manager')
    })

    it('allows when skipPasswordManagers is disabled', () => {
      updatePrivacyConfig({ skipPasswordManagers: false })
      const app = makeApp('com.1password.1password', '1Password')
      const result = checkPrivacy(app, null)
      expect(result.allowed).toBe(true)
    })
  })

  // =========================================================================
  // Layer 2: Default Blocked Apps
  // =========================================================================

  describe('Default Blocked Apps', () => {
    it('blocks apps in the default blocklist', () => {
      updatePrivacyConfig({
        blockedApps: ['com.apple.systempreferences'],
      })
      const app = makeApp('com.apple.systempreferences', 'System Preferences')
      const result = checkPrivacy(app, null)
      expect(result.allowed).toBe(false)
      expect(result.blockedBy).toBe('app')
    })

    it('allows apps NOT in the default blocklist', () => {
      const app = makeApp('com.google.Chrome', 'Google Chrome')
      const result = checkPrivacy(app, null)
      expect(result.allowed).toBe(true)
    })
  })

  // =========================================================================
  // Layer 3: User Blocked Apps
  // =========================================================================

  describe('User Blocked Apps', () => {
    it('blocks user-added apps', () => {
      addBlockedApp('com.custom.secret-app')
      const app = makeApp('com.custom.secret-app', 'Secret App')
      const result = checkPrivacy(app, null)
      expect(result.allowed).toBe(false)
      expect(result.blockedBy).toBe('user_blocklist')
    })

    it('removes user-blocked apps', () => {
      addBlockedApp('com.custom.temp-block')
      removeBlockedApp('com.custom.temp-block')
      const app = makeApp('com.custom.temp-block', 'Temp')
      const result = checkPrivacy(app, null)
      expect(result.allowed).toBe(true)
    })
  })

  // =========================================================================
  // Layer 4: Private Browsing
  // =========================================================================

  describe('Private Browsing Detection', () => {
    it('blocks when isPrivateBrowsing flag is true', () => {
      const app = makeApp('com.google.Chrome', 'Chrome')
      const result = checkPrivacy(app, 'https://example.com', true)
      expect(result.allowed).toBe(false)
      expect(result.blockedBy).toBe('private_browsing')
    })

    it('blocks known private browsing URLs', () => {
      const app = makeApp('com.google.Chrome', 'Chrome')
      const result = checkPrivacy(app, 'chrome://newtab?incognito')
      expect(result.allowed).toBe(false)
      expect(result.blockedBy).toBe('private_browsing')
    })

    it('allows when skipPrivateBrowsing is disabled', () => {
      updatePrivacyConfig({ skipPrivateBrowsing: false })
      const app = makeApp('com.google.Chrome', 'Chrome')
      const result = checkPrivacy(app, 'chrome://newtab?incognito', true)
      expect(result.allowed).toBe(true)
    })
  })

  // =========================================================================
  // Layer 5: Default Blocked URL Patterns
  // =========================================================================

  describe('Default Blocked URL Patterns', () => {
    it('blocks banking URLs', () => {
      updatePrivacyConfig({
        blockedUrls: ['*.bank.*', '*.banking.*', '*online*banking*'],
      })
      const app = makeApp('com.google.Chrome', 'Chrome')
      const result = checkPrivacy(app, 'https://www.chase.bank.com/login')
      expect(result.allowed).toBe(false)
      expect(result.blockedBy).toBe('url')
    })

    it('blocks crypto exchange URLs', () => {
      updatePrivacyConfig({
        blockedUrls: ['*.coinbase.com', '*.binance.com'],
      })
      const app = makeApp('com.google.Chrome', 'Chrome')
      const result = checkPrivacy(app, 'https://www.coinbase.com/accounts')
      expect(result.allowed).toBe(false)
      expect(result.blockedBy).toBe('url')
    })

    it('blocks healthcare URLs', () => {
      updatePrivacyConfig({
        blockedUrls: ['*myhealth*', '*patient*portal*'],
      })
      const app = makeApp('com.google.Chrome', 'Chrome')
      const result = checkPrivacy(app, 'https://myhealth.example.com/portal')
      expect(result.allowed).toBe(false)
      expect(result.blockedBy).toBe('url')
    })

    it('allows normal URLs', () => {
      const app = makeApp('com.google.Chrome', 'Chrome')
      const result = checkPrivacy(app, 'https://www.github.com')
      expect(result.allowed).toBe(true)
    })
  })

  // =========================================================================
  // Layer 6: User Blocked URL Patterns
  // =========================================================================

  describe('User Blocked URL Patterns', () => {
    it('blocks user-added URL patterns', () => {
      addBlockedUrl('*.secret-company.com')
      const app = makeApp('com.google.Chrome', 'Chrome')
      const result = checkPrivacy(app, 'https://portal.secret-company.com')
      expect(result.allowed).toBe(false)
      expect(result.blockedBy).toBe('user_blocklist')
    })

    it('removes user-blocked URL patterns', () => {
      addBlockedUrl('*.temp-block.com')
      removeBlockedUrl('*.temp-block.com')
      const app = makeApp('com.google.Chrome', 'Chrome')
      const result = checkPrivacy(app, 'https://www.temp-block.com')
      expect(result.allowed).toBe(true)
    })
  })

  // =========================================================================
  // Layer 7: Sensitive Window Titles
  // =========================================================================

  describe('Sensitive Window Title Detection', () => {
    it('blocks windows with "password" in title', () => {
      const app = makeApp('com.google.Chrome', 'Chrome', 'Change Password - Settings')
      const result = checkPrivacy(app, null)
      expect(result.allowed).toBe(false)
      expect(result.blockedBy).toBe('sensitive_title')
    })

    it('blocks windows with "2FA" in title', () => {
      const app = makeApp('com.google.Chrome', 'Chrome', 'Set up 2FA')
      const result = checkPrivacy(app, null)
      expect(result.allowed).toBe(false)
      expect(result.blockedBy).toBe('sensitive_title')
    })

    it('blocks windows with "authenticator" in title', () => {
      const app = makeApp('com.google.Chrome', 'Chrome', 'Google Authenticator Setup')
      const result = checkPrivacy(app, null)
      expect(result.allowed).toBe(false)
      expect(result.blockedBy).toBe('sensitive_title')
    })

    it('blocks windows with "credit card" in title', () => {
      const app = makeApp('com.google.Chrome', 'Chrome', 'Enter Credit Card Details')
      const result = checkPrivacy(app, null)
      expect(result.allowed).toBe(false)
      expect(result.blockedBy).toBe('sensitive_title')
    })

    it('blocks windows with "SSN" in title', () => {
      const app = makeApp('com.google.Chrome', 'Chrome', 'Enter your SSN')
      const result = checkPrivacy(app, null)
      expect(result.allowed).toBe(false)
      expect(result.blockedBy).toBe('sensitive_title')
    })

    it('blocks incognito window titles', () => {
      const app = makeApp('com.google.Chrome', 'Chrome', 'Incognito Tab')
      const result = checkPrivacy(app, null)
      expect(result.allowed).toBe(false)
      expect(result.blockedBy).toBe('sensitive_title')
    })

    it('allows normal window titles', () => {
      const app = makeApp('com.google.Chrome', 'Chrome', 'GitHub - Pull Requests')
      const result = checkPrivacy(app, null)
      expect(result.allowed).toBe(true)
    })
  })

  // =========================================================================
  // Filter Ordering: Short-circuit behavior
  // =========================================================================

  describe('Filter Layer Ordering', () => {
    it('password manager check runs before URL check', () => {
      updatePrivacyConfig({ blockedUrls: ['*.example.com'] })
      // App is a password manager AND URL is blocked — should block as password_manager
      const app = makeApp('com.1password.1password', '1Password')
      const result = checkPrivacy(app, 'https://www.example.com')
      expect(result.allowed).toBe(false)
      expect(result.blockedBy).toBe('password_manager')
    })

    it('default app block runs before user app block', () => {
      updatePrivacyConfig({
        blockedApps: ['com.test.app'],
      })
      addBlockedApp('com.test.app')
      const app = makeApp('com.test.app', 'Test App')
      const result = checkPrivacy(app, null)
      expect(result.allowed).toBe(false)
      expect(result.blockedBy).toBe('app') // Not 'user_blocklist'
    })

    it('private browsing check runs before URL pattern check', () => {
      updatePrivacyConfig({ blockedUrls: ['*.example.com'] })
      const app = makeApp('com.google.Chrome', 'Chrome')
      // Private browsing + blocked URL — should block as private_browsing
      const result = checkPrivacy(app, 'https://www.example.com', true)
      expect(result.allowed).toBe(false)
      expect(result.blockedBy).toBe('private_browsing')
    })

    it('URL block runs before sensitive title check', () => {
      updatePrivacyConfig({ blockedUrls: ['*.blocked.com'] })
      const app = makeApp('com.google.Chrome', 'Chrome', 'Password Reset')
      const result = checkPrivacy(app, 'https://www.blocked.com')
      expect(result.allowed).toBe(false)
      expect(result.blockedBy).toBe('url') // Not 'sensitive_title'
    })
  })

  // =========================================================================
  // Normal Apps Pass Through
  // =========================================================================

  describe('Normal Apps Pass Through All Layers', () => {
    it('allows normal app with normal URL and normal title', () => {
      const app = makeApp('com.apple.Safari', 'Safari', 'GitHub - Home')
      const result = checkPrivacy(app, 'https://github.com')
      expect(result.allowed).toBe(true)
      expect(result.blockedBy).toBeUndefined()
    })

    it('allows when app is null (detection was slow, not a security risk)', () => {
      const result = checkPrivacy(null, null)
      expect(result.allowed).toBe(true)
      expect(result.blockedBy).toBeUndefined()
    })

    it('allows non-browser app with no URL', () => {
      const app = makeApp('com.apple.finder', 'Finder', 'Documents')
      const result = checkPrivacy(app, null)
      expect(result.allowed).toBe(true)
    })
  })

  // =========================================================================
  // isAppAllowed Quick Check
  // =========================================================================

  describe('isAppAllowed (Quick Check)', () => {
    it('returns false for password managers', () => {
      expect(isAppAllowed(makeApp('com.1password.1password', '1Password'))).toBe(false)
    })

    it('returns true for null app (matches checkPrivacy behaviour)', () => {
      expect(isAppAllowed(null)).toBe(true)
    })

    it('returns true for normal app', () => {
      expect(isAppAllowed(makeApp('com.apple.Safari', 'Safari'))).toBe(true)
    })
  })

  // =========================================================================
  // Statistics
  // =========================================================================

  describe('Privacy Statistics', () => {
    it('tracks blocked counts by category', () => {
      const pwApp = makeApp('com.1password.1password', '1Password')
      checkPrivacy(pwApp, null)
      checkPrivacy(pwApp, null)

      const sensitiveApp = makeApp('com.google.Chrome', 'Chrome', 'Enter Password')
      checkPrivacy(sensitiveApp, null)

      const stats = getPrivacyStats()
      expect(stats.blockedByPasswordManager).toBe(2)
      expect(stats.blockedBySensitiveTitle).toBe(1)
      expect(stats.totalBlocked).toBe(3)
    })

    it('resets statistics', () => {
      checkPrivacy(makeApp('com.1password.1password', '1Password'), null)
      resetPrivacyStats()
      const stats = getPrivacyStats()
      expect(stats.totalBlocked).toBe(0)
    })
  })

  // =========================================================================
  // Configuration
  // =========================================================================

  describe('Configuration', () => {
    it('returns current config', () => {
      const config = getPrivacyConfig()
      expect(config.skipPasswordManagers).toBe(true)
      expect(config.skipPrivateBrowsing).toBe(true)
    })

    it('updates config partially', () => {
      updatePrivacyConfig({ skipPasswordManagers: false })
      const config = getPrivacyConfig()
      expect(config.skipPasswordManagers).toBe(false)
      expect(config.skipPrivateBrowsing).toBe(true) // unchanged
    })
  })
})
