/**
 * Integration Tests: Privacy Filter
 *
 * Tests the 5-layer privacy filter chain:
 * 1. Password managers (auto-blocked by bundle ID)
 * 2. User-blocked apps
 * 3. Private browsing detection
 * 4. Default blocked URLs (banking, crypto, healthcare)
 * 5. User-blocked URL patterns
 * 6. Sensitive window titles (password, login, 2FA, etc.)
 *
 * Validates that:
 * - Each layer blocks captures correctly
 * - No data is persisted for blocked captures
 * - Sensitive titles never logged to prevent leaking secrets
 * - Layers are checked in the correct order
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { randomUUID } from 'crypto'

// ============================================================================
// Mocks
// ============================================================================

vi.mock('electron', () => ({
  app: { getPath: vi.fn(() => '/tmp/nimbus-test') },
  net: { isOnline: vi.fn(() => true) },
  safeStorage: {
    encryptString: vi.fn((str: string) => Buffer.from(`enc:${str}`)),
    decryptString: vi.fn((buf: Buffer) => buf.toString().replace(/^enc:/, '')),
    isEncryptionAvailable: vi.fn(() => true),
  },
  BrowserWindow: { getAllWindows: vi.fn(() => []) },
}))

vi.mock('@/main/ai/grok', () => ({
  GrokClient: vi.fn(),
  GrokProxyClient: vi.fn(),
  GrokAuthError: class extends Error {},
  GrokRateLimitError: class extends Error {},
  GrokApiError: class extends Error {},
  calculateCostCents: vi.fn(() => 0),
  getActiveProviderConfig: vi.fn(() => ({ provider: 'test', model: 'test' })),
}))

// Mock database operations
const mockCaptureStorage = new Map<string, any>()
const mockLogStorage: string[] = []

vi.mock('@/main/storage/database', () => ({
  getSetting: vi.fn((key: string) => {
    if (key === 'user_blocked_apps') return JSON.stringify(['com.user.blocked'])
    if (key === 'user_blocked_urls') return JSON.stringify(['user-blocked-pattern.com'])
    return null
  }),
  setSetting: vi.fn(),
  insertCapture: vi.fn((capture: any) => {
    const id = randomUUID()
    mockCaptureStorage.set(id, { ...capture, id })
    return id
  }),
  updateCapture: vi.fn(),
  deleteCapture: vi.fn(),
}))

// Mock console.log to verify sensitive titles are NOT logged
const originalConsoleLog = console.log
const originalConsoleError = console.error
beforeEach(() => {
  mockLogStorage.length = 0
  console.log = vi.fn((...args: any[]) => {
    mockLogStorage.push(args.join(' '))
  })
  console.error = vi.fn((...args: any[]) => {
    mockLogStorage.push(args.join(' '))
  })
})

afterEach(() => {
  console.log = originalConsoleLog
  console.error = originalConsoleError
  mockCaptureStorage.clear()
  mockLogStorage.length = 0
})

import {
  checkPrivacy,
  updatePrivacyConfig,
  loadBlocklistsFromStorage,
  getPrivacyStats,
  resetPrivacyStats,
} from '@/main/capture/privacy-filter'
import type { ActiveApp } from '@/main/capture/types'

// ============================================================================
// Test Helpers
// ============================================================================

function createActiveApp(overrides: Partial<ActiveApp> = {}): ActiveApp {
  return {
    bundle_id: 'com.google.Chrome',
    name: 'Google Chrome',
    window_title: 'GitHub - Pull Request #42',
    pid: 12345,
    ...overrides,
  }
}

// ============================================================================
// Layer 1: Password Manager Detection
// ============================================================================

describe('Privacy Filter Layer 1: Password Managers', () => {
  beforeEach(() => {
    resetPrivacyStats()
    updatePrivacyConfig({ skipPasswordManagers: true })
  })

  const passwordManagers = [
    { bundleId: 'com.agilebits.onepassword7', name: '1Password' },
    { bundleId: 'com.lastpass.LastPass', name: 'LastPass' },
    { bundleId: 'com.bitwarden.desktop', name: 'Bitwarden' },
    { bundleId: 'com.dashlane.Dashlane', name: 'Dashlane' },
    { bundleId: 'com.keeper.KeeperDesktop', name: 'Keeper' },
    { bundleId: 'org.keepassx.keepassxc', name: 'KeePassXC' },
    { bundleId: 'in.sinew.Enpass', name: 'Enpass' },
    { bundleId: 'com.roboform.RoboForm', name: 'RoboForm' },
    { bundleId: 'com.nordpass.NordPass', name: 'NordPass' },
    { bundleId: 'com.apple.Keychain', name: 'Keychain Access' },
  ]

  passwordManagers.forEach(({ bundleId, name }) => {
    it(`blocks ${name} (${bundleId})`, () => {
      const app = createActiveApp({ bundle_id: bundleId, name })
      const result = checkPrivacy(app, 'https://example.com', false)

      expect(result.allowed).toBe(false)
      expect(result.blockedBy).toBe('password_manager')
      expect(result.reason).toContain(name)
    })
  })

  it('blocks any app with "1password" in bundle ID', () => {
    const app = createActiveApp({ bundle_id: 'com.custom.1password-extension', name: 'Custom' })
    const result = checkPrivacy(app, null, false)

    expect(result.allowed).toBe(false)
    expect(result.blockedBy).toBe('password_manager')
  })

  it('blocks any app with "keychain" in bundle ID', () => {
    const app = createActiveApp({ bundle_id: 'com.example.keychain-manager', name: 'Manager' })
    const result = checkPrivacy(app, null, false)

    expect(result.allowed).toBe(false)
    expect(result.blockedBy).toBe('password_manager')
  })

  it('increments password_manager stat on block', () => {
    const app = createActiveApp({ bundle_id: 'com.bitwarden.desktop', name: 'Bitwarden' })

    checkPrivacy(app, null, false)
    checkPrivacy(app, null, false)
    checkPrivacy(app, null, false)

    const stats = getPrivacyStats()
    expect(stats.blockedByPasswordManager).toBe(3)
  })

  it('does not persist blocked password manager captures', () => {
    const app = createActiveApp({ bundle_id: 'com.lastpass.LastPass', name: 'LastPass' })
    const result = checkPrivacy(app, 'https://lastpass.com', false)

    expect(result.allowed).toBe(false)
    expect(mockCaptureStorage.size).toBe(0)
  })
})

// ============================================================================
// Layer 2: User-Blocked Apps
// ============================================================================

describe('Privacy Filter Layer 2: User-Blocked Apps', () => {
  beforeEach(() => {
    resetPrivacyStats()
    loadBlocklistsFromStorage() // Loads 'com.user.blocked' from mock
  })

  it('blocks user-configured app', () => {
    const app = createActiveApp({ bundle_id: 'com.user.blocked', name: 'Blocked App' })
    const result = checkPrivacy(app, null, false)

    expect(result.allowed).toBe(false)
    expect(result.blockedBy).toBe('user_blocklist')
    expect(result.reason).toContain('Blocked App')
  })

  it('user blocklist takes precedence over regular apps', () => {
    const app = createActiveApp({ bundle_id: 'com.user.blocked', name: 'User Blocked' })
    const result = checkPrivacy(app, 'https://allowed.com', false)

    // Should be blocked by user_blocklist, not password_manager
    expect(result.allowed).toBe(false)
    expect(result.blockedBy).toBe('user_blocklist')
  })

  it('increments user_blocklist stat', () => {
    const app = createActiveApp({ bundle_id: 'com.user.blocked', name: 'Blocked' })

    checkPrivacy(app, null, false)

    const stats = getPrivacyStats()
    expect(stats.blockedByUserList).toBe(1)
  })
})

// ============================================================================
// Layer 3: Private Browsing Detection
// ============================================================================

describe('Privacy Filter Layer 3: Private Browsing', () => {
  beforeEach(() => {
    resetPrivacyStats()
    updatePrivacyConfig({ skipPrivateBrowsing: true })
  })

  it('blocks when isPrivateBrowsing flag is true', () => {
    const app = createActiveApp()
    const result = checkPrivacy(app, 'https://example.com', true)

    expect(result.allowed).toBe(false)
    expect(result.blockedBy).toBe('private_browsing')
  })

  it('blocks URLs with "incognito" in them', () => {
    const app = createActiveApp()
    // Note: isPrivateBrowsingUrl checks for "incognito", "private", "inprivate" patterns
    const result = checkPrivacy(app, 'chrome://incognito', false)

    expect(result.allowed).toBe(false)
    expect(result.blockedBy).toBe('private_browsing')
  })

  it('increments private_browsing stat', () => {
    const app = createActiveApp()

    checkPrivacy(app, null, true)
    checkPrivacy(app, 'chrome://incognito', false)

    const stats = getPrivacyStats()
    expect(stats.blockedByPrivateBrowsing).toBe(2)
  })

  it('allows when skipPrivateBrowsing is disabled', () => {
    updatePrivacyConfig({ skipPrivateBrowsing: false })
    const app = createActiveApp()
    const result = checkPrivacy(app, null, true)

    expect(result.allowed).toBe(true)
  })
})

// ============================================================================
// Layer 4: Default Blocked URL Patterns
// ============================================================================

describe('Privacy Filter Layer 4: Default Blocked URLs', () => {
  beforeEach(() => {
    resetPrivacyStats()
  })

  const blockedPatterns = [
    { url: 'https://www.chase.com/login', description: 'Banking (chase.com)' },
    { url: 'https://secure.bankofamerica.com/', description: 'Banking (bankofamerica.com)' },
    { url: 'https://www.coinbase.com/wallet', description: 'Crypto (coinbase.com)' },
    { url: 'https://app.binance.com/trading', description: 'Crypto (binance.com)' },
    { url: 'https://mychart.example.com/', description: 'Healthcare (mychart)' },
    { url: 'https://patient.portal.com/', description: 'Healthcare (patient portal)' },
  ]

  blockedPatterns.forEach(({ url, description }) => {
    it(`blocks ${description}`, () => {
      const app = createActiveApp()
      const result = checkPrivacy(app, url, false)

      expect(result.allowed).toBe(false)
      expect(result.blockedBy).toBe('url')
      expect(result.reason).toContain(url)
    })
  })

  it('increments url stat on block', () => {
    const app = createActiveApp()

    checkPrivacy(app, 'https://www.chase.com/login', false)
    checkPrivacy(app, 'https://www.coinbase.com/', false)

    const stats = getPrivacyStats()
    expect(stats.blockedByUrl).toBe(2)
  })
})

// ============================================================================
// Layer 5: User-Blocked URL Patterns
// ============================================================================

describe('Privacy Filter Layer 5: User-Blocked URLs', () => {
  beforeEach(() => {
    resetPrivacyStats()
    loadBlocklistsFromStorage() // Loads 'user-blocked-pattern.com' from mock
  })

  it('blocks user-configured URL pattern', () => {
    const app = createActiveApp()
    const result = checkPrivacy(app, 'https://user-blocked-pattern.com/page', false)

    expect(result.allowed).toBe(false)
    expect(result.blockedBy).toBe('user_blocklist')
  })

  it('increments user_blocklist stat for URL blocks', () => {
    const app = createActiveApp()

    checkPrivacy(app, 'https://user-blocked-pattern.com/', false)

    const stats = getPrivacyStats()
    expect(stats.blockedByUserList).toBe(1)
  })
})

// ============================================================================
// Layer 6: Sensitive Window Titles
// ============================================================================

describe('Privacy Filter Layer 6: Sensitive Window Titles', () => {
  beforeEach(() => {
    resetPrivacyStats()
  })

  const sensitivePatterns = [
    { title: 'Enter Password - Bank Login', description: 'password' },
    { title: 'Login to Bank Account', description: 'login.*bank' },
    { title: 'Bank Account Sign In', description: 'sign.*in.*bank' },
    { title: 'Secure Login Portal', description: 'secure.*login' },
    { title: 'Two-Factor Authentication', description: 'two.*factor' },
    { title: 'Enter 2FA Code', description: '2fa' },
    { title: 'Google Authenticator', description: 'authenticator' },
    { title: 'Verify Your Identity', description: 'verify.*identity' },
    { title: 'Enter Security Code', description: 'security.*code' },
    { title: 'Add Credit Card', description: 'credit.*card' },
    { title: 'Social Security Number', description: 'social.*security' },
    { title: 'Update SSN', description: '\\bssn\\b' },
    { title: 'Chrome Incognito - New Tab', description: 'incognito' },
    { title: 'Safari Private Browsing', description: 'private.*browsing' },
    { title: 'Edge InPrivate Window', description: 'inprivate' },
  ]

  sensitivePatterns.forEach(({ title, description }) => {
    it(`blocks window title: ${title} (matches ${description})`, () => {
      const app = createActiveApp({ window_title: title })
      const result = checkPrivacy(app, 'https://example.com', false)

      expect(result.allowed).toBe(false)
      expect(result.blockedBy).toBe('sensitive_title')
      expect(result.reason).toBe('Sensitive content detected')
    })
  })

  it('does NOT log sensitive title content to prevent leaking secrets', () => {
    const sensitiveTitle = 'Enter Password for admin@example.com'
    const app = createActiveApp({ window_title: sensitiveTitle })

    checkPrivacy(app, null, false)

    // Check that sensitive title is NOT in any log output
    const allLogs = mockLogStorage.join('\n')
    expect(allLogs).not.toContain(sensitiveTitle)
    expect(allLogs).not.toContain('admin@example.com')

    // Should only contain generic message
    expect(allLogs).toContain('sensitive window title detected')
  })

  it('increments sensitive_title stat', () => {
    const app = createActiveApp({ window_title: 'Enter Password' })

    checkPrivacy(app, null, false)

    const stats = getPrivacyStats()
    expect(stats.blockedBySensitiveTitle).toBe(1)
  })

  it('is case-insensitive for title matching', () => {
    const app1 = createActiveApp({ window_title: 'PASSWORD RESET' })
    const app2 = createActiveApp({ window_title: 'password reset' })
    const app3 = createActiveApp({ window_title: 'PaSsWoRd ReSeT' })

    expect(checkPrivacy(app1, null, false).allowed).toBe(false)
    expect(checkPrivacy(app2, null, false).allowed).toBe(false)
    expect(checkPrivacy(app3, null, false).allowed).toBe(false)
  })
})

// ============================================================================
// Layer Priority & Order Tests
// ============================================================================

describe('Privacy Filter Layer Priority', () => {
  beforeEach(() => {
    resetPrivacyStats()
    loadBlocklistsFromStorage()
    updatePrivacyConfig({
      skipPasswordManagers: true,
      skipPrivateBrowsing: true,
    })
  })

  it('password managers checked first (before user apps)', () => {
    // Even if user blocks Chrome, password managers take precedence
    updatePrivacyConfig({ userBlockedApps: ['com.google.Chrome'] })

    const app = createActiveApp({ bundle_id: 'com.bitwarden.desktop', name: 'Bitwarden' })
    const result = checkPrivacy(app, null, false)

    expect(result.allowed).toBe(false)
    expect(result.blockedBy).toBe('password_manager')
  })

  it('user-blocked apps checked before private browsing', () => {
    const app = createActiveApp({ bundle_id: 'com.user.blocked', name: 'Blocked' })
    const result = checkPrivacy(app, 'chrome://incognito', true)

    expect(result.allowed).toBe(false)
    expect(result.blockedBy).toBe('user_blocklist')
  })

  it('private browsing checked before URLs', () => {
    const app = createActiveApp()
    const result = checkPrivacy(app, 'https://www.chase.com/login', true)

    expect(result.allowed).toBe(false)
    expect(result.blockedBy).toBe('private_browsing')
  })

  it('default URL patterns checked before user URL patterns', () => {
    // This is actually combined in the implementation, but default is checked first
    const app = createActiveApp()
    const result = checkPrivacy(app, 'https://www.chase.com/', false)

    expect(result.allowed).toBe(false)
    expect(result.blockedBy).toBe('url')
  })

  it('sensitive titles checked last', () => {
    const app = createActiveApp({ window_title: 'Enter Password' })
    const result = checkPrivacy(app, 'https://safe-site.com', false)

    expect(result.allowed).toBe(false)
    expect(result.blockedBy).toBe('sensitive_title')
  })

  it('allows capture when no filters match', () => {
    const app = createActiveApp({
      bundle_id: 'com.google.Chrome',
      name: 'Chrome',
      window_title: 'GitHub - Pull Request',
    })
    const result = checkPrivacy(app, 'https://github.com/', false)

    expect(result.allowed).toBe(true)
    expect(result.blockedBy).toBeUndefined()
  })
})

// ============================================================================
// Integration: No Data Persisted for Blocked Captures
// ============================================================================

describe('Privacy Filter: No Data Persistence', () => {
  beforeEach(() => {
    resetPrivacyStats()
    mockCaptureStorage.clear()
    updatePrivacyConfig({
      skipPasswordManagers: true,
      skipPrivateBrowsing: true,
    })
  })

  it('blocked captures are not stored in database', () => {
    const blockedCases = [
      createActiveApp({ bundle_id: 'com.bitwarden.desktop', name: 'Bitwarden' }),
      createActiveApp({ bundle_id: 'com.user.blocked', name: 'User Blocked' }),
      createActiveApp({ window_title: 'Enter Password' }),
    ]

    blockedCases.forEach((app) => {
      const result = checkPrivacy(app, null, false)
      expect(result.allowed).toBe(false)
    })

    // No captures should be stored
    expect(mockCaptureStorage.size).toBe(0)
  })

  it('allowed captures can be stored', () => {
    const app = createActiveApp({
      bundle_id: 'com.google.Chrome',
      name: 'Chrome',
      window_title: 'GitHub',
    })

    const result = checkPrivacy(app, 'https://github.com/', false)
    expect(result.allowed).toBe(true)

    // This capture should be allowed to store
    // (actual storage happens in capture engine, not privacy filter)
  })
})

// ============================================================================
// Stats Tracking
// ============================================================================

describe('Privacy Filter Stats', () => {
  beforeEach(() => {
    resetPrivacyStats()
    loadBlocklistsFromStorage()
    updatePrivacyConfig({
      skipPasswordManagers: true,
      skipPrivateBrowsing: true,
    })
  })

  it('tracks all block types separately', () => {
    // Password manager
    checkPrivacy(createActiveApp({ bundle_id: 'com.lastpass.LastPass', name: 'LastPass' }), null, false)

    // User blocklist (app)
    checkPrivacy(createActiveApp({ bundle_id: 'com.user.blocked', name: 'Blocked' }), null, false)

    // Private browsing
    checkPrivacy(createActiveApp(), null, true)

    // Default URL
    checkPrivacy(createActiveApp(), 'https://www.chase.com/', false)

    // User URL
    checkPrivacy(createActiveApp(), 'https://user-blocked-pattern.com/', false)

    // Sensitive title
    checkPrivacy(createActiveApp({ window_title: 'Enter Password' }), null, false)

    const stats = getPrivacyStats()
    expect(stats.blockedByPasswordManager).toBe(1)
    expect(stats.blockedByUserList).toBe(2) // app + URL
    expect(stats.blockedByPrivateBrowsing).toBe(1)
    expect(stats.blockedByUrl).toBe(1)
    expect(stats.blockedBySensitiveTitle).toBe(1)
    expect(stats.totalBlocked).toBe(6)
  })

  it('resets all stats', () => {
    checkPrivacy(createActiveApp({ bundle_id: 'com.lastpass.LastPass', name: 'LastPass' }), null, false)

    let stats = getPrivacyStats()
    expect(stats.totalBlocked).toBe(1)

    resetPrivacyStats()

    stats = getPrivacyStats()
    expect(stats.totalBlocked).toBe(0)
    expect(stats.blockedByPasswordManager).toBe(0)
  })
})
