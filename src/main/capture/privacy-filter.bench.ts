/**
 * Privacy Filter Benchmarks
 *
 * Measures throughput of checkPrivacy() across all filter layers.
 * This is a sync function that runs regex matching on every capture,
 * so its performance directly affects capture throughput.
 */

import { describe, bench, beforeAll } from 'vitest'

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

import { checkPrivacy, updatePrivacyConfig } from './privacy-filter'
import type { ActiveApp } from './types'

function makeApp(bundleId: string | null, name: string, windowTitle = ''): ActiveApp {
  return { bundle_id: bundleId, name, window_title: windowTitle }
}

describe('Privacy Filter Benchmarks', () => {
  beforeAll(() => {
    updatePrivacyConfig({
      blockedApps: ['com.apple.systempreferences'],
      blockedUrls: ['*.bank.*', '*.banking.*', '*online*banking*', '*.chase.com'],
      skipPasswordManagers: true,
      skipPrivateBrowsing: true,
      userBlockedApps: [],
      userBlockedUrls: [],
    })
  })

  bench('allowed app, no URL', () => {
    const app = makeApp('com.apple.finder', 'Finder', 'Documents')
    checkPrivacy(app, null)
  })

  bench('allowed app with URL', () => {
    const app = makeApp('com.google.Chrome', 'Chrome', 'GitHub - Home')
    checkPrivacy(app, 'https://github.com/pulls')
  })

  bench('blocked app (password manager)', () => {
    const app = makeApp('com.1password.1password', '1Password', 'Vault')
    checkPrivacy(app, null)
  })

  bench('blocked URL pattern (banking)', () => {
    const app = makeApp('com.google.Chrome', 'Chrome', 'Chase')
    checkPrivacy(app, 'https://www.chase.com/login')
  })

  bench('sensitive window title (password)', () => {
    const app = makeApp('com.google.Chrome', 'Chrome', 'Change Password - Settings')
    checkPrivacy(app, null)
  })

  bench('null app (edge case)', () => {
    checkPrivacy(null, null)
  })
})
