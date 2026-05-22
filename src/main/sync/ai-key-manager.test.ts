/**
 * AiKeyManager Tests
 *
 * Tests the AI API key lifecycle: proxy mode, direct mode key fetch,
 * disk persistence with safeStorage, 24h auto-refresh, quota handling,
 * and env var fallbacks.
 */

import { describe, it, expect, beforeEach, afterEach, vi, type Mock } from 'vitest'

// ============================================================================
// Mocks
// ============================================================================

const mockStoreData: Record<string, any> = {}

vi.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: vi.fn(() => true),
    encryptString: vi.fn((value: string) => Buffer.from(`encrypted:${value}`)),
    decryptString: vi.fn((buffer: Buffer) => {
      const str = buffer.toString()
      if (str.startsWith('encrypted:')) return str.slice('encrypted:'.length)
      throw new Error('Decryption failed')
    }),
  },
  BrowserWindow: {
    getAllWindows: vi.fn(() => []),
  },
}))

vi.mock('electron-store', () => {
  return {
    default: class MockStore {
      get(key: string) {
        return mockStoreData[key]
      }
      set(key: string, value: any) {
        mockStoreData[key] = value
      }
      delete(key: string) {
        delete mockStoreData[key]
      }
    },
  }
})

const mockGetAiKey = vi.fn(async () => ({
  success: true,
  data: {
    key: 'test-api-key-from-backend',
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
  },
  statusCode: 200,
}))

vi.mock('./api-client', () => ({
  getSyncApiClient: vi.fn(() => ({
    getAiKey: mockGetAiKey,
    proxyAiRequest: vi.fn(),
  })),
}))

vi.mock('../ai/ai-client', () => ({
  getActiveProvider: vi.fn(() => 'grok'),
}))

// Import after mocks
import { AiKeyManager, QuotaExceededError, getAiKeyManager } from './ai-key-manager'
import { safeStorage, BrowserWindow } from 'electron'
import { getSyncApiClient } from './api-client'
import { getActiveProvider } from '../ai/ai-client'

// ============================================================================
// Tests
// ============================================================================

describe('AiKeyManager', () => {
  let manager: AiKeyManager

  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()
    manager = new AiKeyManager()
    // Clear mock store data
    for (const key of Object.keys(mockStoreData)) {
      delete mockStoreData[key]
    }
    ;(getActiveProvider as Mock).mockReturnValue('grok')
    mockGetAiKey.mockResolvedValue({
      success: true,
      data: {
        key: 'test-api-key-from-backend',
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      },
      statusCode: 200,
    })
    // Reset env vars
    delete process.env.GROK_API_KEY
    delete process.env.GEMINI_API_KEY
  })

  afterEach(() => {
    manager.stopAutoRefresh()
    vi.useRealTimers()
    delete process.env.GROK_API_KEY
    delete process.env.GEMINI_API_KEY
  })

  // =========================================================================
  // Proxy Mode (default)
  // =========================================================================

  describe('Proxy Mode', () => {
    it('defaults to proxy mode enabled', () => {
      expect(manager.useProxy).toBe(true)
    })

    it('returns "proxy-mode" sentinel in proxy mode', async () => {
      const key = await manager.getKey()
      expect(key).toBe('proxy-mode')
    })

    it('refreshKey returns "proxy-mode" sentinel in proxy mode', async () => {
      const key = await manager.refreshKey()
      expect(key).toBe('proxy-mode')
    })

    it('does not call backend in proxy mode', async () => {
      await manager.getKey()
      expect(mockGetAiKey).not.toHaveBeenCalled()
    })

    it('setProxyMode toggles the mode', () => {
      manager.setProxyMode(false)
      expect(manager.useProxy).toBe(false)

      manager.setProxyMode(true)
      expect(manager.useProxy).toBe(true)
    })

    it('getProxyApiClient returns the sync API client singleton', () => {
      const client = manager.getProxyApiClient()
      expect(getSyncApiClient).toHaveBeenCalled()
      expect(client).toBeDefined()
    })
  })

  // =========================================================================
  // Direct Mode — Key Fetch from Backend
  // =========================================================================

  describe('Direct Mode — Backend Key Fetch', () => {
    beforeEach(() => {
      manager.setProxyMode(false)
    })

    it('fetches key from backend when cache is empty', async () => {
      const key = await manager.getKey()

      expect(key).toBe('test-api-key-from-backend')
      expect(mockGetAiKey).toHaveBeenCalled()
    })

    it('returns cached key when not expired', async () => {
      // First fetch populates cache
      await manager.getKey()

      // Second fetch uses cache
      const key = await manager.getKey()
      expect(key).toBe('test-api-key-from-backend')

      // getAiKey should only have been called once (first fetch)
      expect(mockGetAiKey).toHaveBeenCalledTimes(1)
    })

    it('persists key to disk after fetch', async () => {
      await manager.getKey()

      expect(mockStoreData['ai.grokKey']).toBeDefined()
      expect(mockStoreData['ai.grokKeyExpiresAt']).toBeDefined()
    })

    it('loads key from disk when memory cache is empty', async () => {
      // Simulate disk has a stored key
      const futureDate = new Date(Date.now() + 24 * 60 * 60 * 1000)
      const encryptedKey = Buffer.from(`encrypted:stored-disk-key`).toString('base64')
      mockStoreData['ai.grokKey'] = encryptedKey
      mockStoreData['ai.grokKeyExpiresAt'] = futureDate.toISOString()

      // Create a fresh manager that will load from disk
      const freshManager = new AiKeyManager()
      freshManager.setProxyMode(false)

      const key = await freshManager.getKey()

      expect(key).toBe('stored-disk-key')
      // Should not fetch from backend since disk had valid key
      expect(mockGetAiKey).not.toHaveBeenCalled()
    })

    it('fetches from backend when disk key is expired', async () => {
      // Simulate disk has an expired key
      const pastDate = new Date(Date.now() - 1000)
      const encryptedKey = Buffer.from(`encrypted:expired-key`).toString('base64')
      mockStoreData['ai.grokKey'] = encryptedKey
      mockStoreData['ai.grokKeyExpiresAt'] = pastDate.toISOString()

      const freshManager = new AiKeyManager()
      freshManager.setProxyMode(false)

      const key = await freshManager.getKey()

      expect(key).toBe('test-api-key-from-backend')
      expect(mockGetAiKey).toHaveBeenCalled()
    })
  })

  // =========================================================================
  // Direct Mode — Env Var Fallback
  // =========================================================================

  describe('Direct Mode — Env Var Fallback', () => {
    beforeEach(() => {
      manager.setProxyMode(false)
    })

    it('falls back to GROK_API_KEY env var when backend fails', async () => {
      process.env.GROK_API_KEY = 'env-grok-key'

      mockGetAiKey.mockResolvedValue({
        success: false,
        error: 'Service unavailable',
        statusCode: 503,
      })

      const key = await manager.getKey()

      expect(key).toBe('env-grok-key')
    })

    it('falls back to GROK_API_KEY when backend returns no key', async () => {
      process.env.GROK_API_KEY = 'env-grok-key'

      mockGetAiKey.mockResolvedValue({
        success: true,
        data: { key: null, expiresAt: null },
        statusCode: 200,
      })

      const key = await manager.getKey()

      expect(key).toBe('env-grok-key')
    })

    it('falls back to GROK_API_KEY on network error', async () => {
      process.env.GROK_API_KEY = 'env-grok-key'

      mockGetAiKey.mockRejectedValue(new Error('ECONNREFUSED'))

      const key = await manager.getKey()

      expect(key).toBe('env-grok-key')
    })

    it('throws when backend fails and no env var is set', async () => {
      mockGetAiKey.mockResolvedValue({
        success: false,
        error: 'Service unavailable',
        statusCode: 503,
      })

      await expect(manager.getKey()).rejects.toThrow('Failed to fetch AI key')
    })
  })

  // =========================================================================
  // Gemini Provider
  // =========================================================================

  describe('Gemini Provider', () => {
    beforeEach(() => {
      manager.setProxyMode(false)
      ;(getActiveProvider as Mock).mockReturnValue('gemini')
    })

    it('uses GEMINI_API_KEY env var directly', async () => {
      process.env.GEMINI_API_KEY = 'gemini-env-key'

      const key = await manager.getKey()

      expect(key).toBe('gemini-env-key')
      // Should NOT call backend
      expect(mockGetAiKey).not.toHaveBeenCalled()
    })

    it('throws when GEMINI_API_KEY is not set', async () => {
      await expect(manager.getKey()).rejects.toThrow('GEMINI_API_KEY not set')
    })

    it('caches Gemini key in memory after first fetch', async () => {
      process.env.GEMINI_API_KEY = 'gemini-env-key'

      await manager.getKey()
      const key2 = await manager.getKey()

      expect(key2).toBe('gemini-env-key')
    })
  })

  // =========================================================================
  // Quota Exceeded
  // =========================================================================

  describe('Quota Exceeded', () => {
    beforeEach(() => {
      manager.setProxyMode(false)
    })

    it('throws QuotaExceededError when backend says quota exceeded', async () => {
      mockGetAiKey.mockResolvedValue({
        success: true,
        data: {
          key: null,
          expiresAt: null,
          quotaExceeded: true,
          periodEnd: '2024-02-01T00:00:00Z',
        },
        statusCode: 200,
      })

      await expect(manager.getKey()).rejects.toThrow(QuotaExceededError)
    })

    it('QuotaExceededError has periodEnd property', async () => {
      mockGetAiKey.mockResolvedValue({
        success: true,
        data: {
          key: null,
          expiresAt: null,
          quotaExceeded: true,
          periodEnd: '2024-02-01T00:00:00Z',
        },
        statusCode: 200,
      })

      try {
        await manager.getKey()
        expect.fail('Should have thrown')
      } catch (error) {
        expect(error).toBeInstanceOf(QuotaExceededError)
        expect((error as QuotaExceededError).periodEnd).toBe('2024-02-01T00:00:00Z')
      }
    })

    it('sends quota-exceeded event to all BrowserWindows', async () => {
      const mockWebContents = { send: vi.fn() }
      ;(BrowserWindow.getAllWindows as Mock).mockReturnValue([
        { webContents: mockWebContents },
      ])

      mockGetAiKey.mockResolvedValue({
        success: true,
        data: {
          key: null,
          expiresAt: null,
          quotaExceeded: true,
          periodEnd: '2024-02-01T00:00:00Z',
        },
        statusCode: 200,
      })

      try {
        await manager.getKey()
      } catch {
        // expected
      }

      expect(mockWebContents.send).toHaveBeenCalledWith('usage:quota-exceeded', {
        periodEnd: '2024-02-01T00:00:00Z',
      })
    })

    it('does NOT fall back to env key on quota exceeded', async () => {
      process.env.GROK_API_KEY = 'env-grok-key'

      mockGetAiKey.mockResolvedValue({
        success: true,
        data: {
          key: null,
          expiresAt: null,
          quotaExceeded: true,
          periodEnd: '2024-02-01T00:00:00Z',
        },
        statusCode: 200,
      })

      await expect(manager.getKey()).rejects.toThrow(QuotaExceededError)
    })
  })

  // =========================================================================
  // Auto-Refresh
  // =========================================================================

  describe('Auto-Refresh', () => {
    it('starts 24h refresh timer', () => {
      manager.startAutoRefresh()

      expect(vi.getTimerCount()).toBeGreaterThan(0)

      manager.stopAutoRefresh()
    })

    it('does not start duplicate timer', () => {
      manager.startAutoRefresh()
      const timerCount1 = vi.getTimerCount()

      manager.startAutoRefresh()
      const timerCount2 = vi.getTimerCount()

      expect(timerCount2).toBe(timerCount1)

      manager.stopAutoRefresh()
    })

    it('stops the refresh timer cleanly', () => {
      manager.startAutoRefresh()
      manager.stopAutoRefresh()
      // Should not throw — no-op if already stopped
      manager.stopAutoRefresh()
    })

    it('calls refreshKey every 24 hours', async () => {
      manager.setProxyMode(false)
      manager.startAutoRefresh()

      // Advance 24 hours
      await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000)

      expect(mockGetAiKey).toHaveBeenCalled()

      manager.stopAutoRefresh()
    })

    it('does not throw on auto-refresh failure', async () => {
      manager.setProxyMode(false)
      mockGetAiKey.mockRejectedValue(new Error('Network error'))

      // Need a fallback env key to avoid unhandled rejection from refreshKey
      process.env.GROK_API_KEY = 'fallback'

      manager.startAutoRefresh()

      // Should not throw
      await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000)

      manager.stopAutoRefresh()
    })
  })

  // =========================================================================
  // clearKey
  // =========================================================================

  describe('clearKey', () => {
    it('clears in-memory key and disk storage', async () => {
      manager.setProxyMode(false)

      // Populate cache
      await manager.getKey()

      // Verify disk has data
      expect(mockStoreData['ai.grokKey']).toBeDefined()

      // Clear
      await manager.clearKey()

      expect(mockStoreData['ai.grokKey']).toBeUndefined()
      expect(mockStoreData['ai.grokKeyExpiresAt']).toBeUndefined()
    })

    it('after clearKey, next getKey fetches from backend again', async () => {
      manager.setProxyMode(false)

      await manager.getKey()
      expect(mockGetAiKey).toHaveBeenCalledTimes(1)

      await manager.clearKey()

      await manager.getKey()
      expect(mockGetAiKey).toHaveBeenCalledTimes(2)
    })
  })

  // =========================================================================
  // Disk Persistence Edge Cases
  // =========================================================================

  describe('Disk Persistence', () => {
    beforeEach(() => {
      manager.setProxyMode(false)
    })

    it('handles safeStorage encryption unavailable (logs warning, still works in memory)', async () => {
      ;(safeStorage.isEncryptionAvailable as Mock).mockReturnValue(false)

      // encryptValue will throw, but saveToDisk catches it
      const key = await manager.getKey()

      // Key still works from memory even if disk save failed
      expect(key).toBe('test-api-key-from-backend')
    })

    it('returns key from backend when disk has no stored key', async () => {
      // mockStoreData is empty
      const freshManager = new AiKeyManager()
      freshManager.setProxyMode(false)

      const key = await freshManager.getKey()
      expect(key).toBe('test-api-key-from-backend')
      expect(mockGetAiKey).toHaveBeenCalled()
    })
  })
})

// ============================================================================
// QuotaExceededError
// ============================================================================

describe('QuotaExceededError', () => {
  it('has correct name and message', () => {
    const error = new QuotaExceededError('2024-02-01T00:00:00Z')
    expect(error.name).toBe('QuotaExceededError')
    expect(error.message).toBe('Monthly AI usage limit reached')
    expect(error.periodEnd).toBe('2024-02-01T00:00:00Z')
  })

  it('is an instance of Error', () => {
    const error = new QuotaExceededError('2024-02-01T00:00:00Z')
    expect(error).toBeInstanceOf(Error)
  })
})

// ============================================================================
// getAiKeyManager Singleton
// ============================================================================

describe('getAiKeyManager', () => {
  it('returns the same instance on repeated calls', () => {
    const manager1 = getAiKeyManager()
    const manager2 = getAiKeyManager()
    expect(manager1).toBe(manager2)
  })
})
