/**
 * Quota Cache Tests
 *
 * Tests the in-memory quota status cache with synchronous getters/setters
 * and async refresh from the backend API.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest'

// ============================================================================
// Mocks
// ============================================================================

const mocks = vi.hoisted(() => ({
  getCurrentUserMock: vi.fn(),
  getSyncApiClientMock: vi.fn(),
  getUsageSummaryMock: vi.fn(),
}))

vi.mock('./auth', () => ({
  getCurrentUser: mocks.getCurrentUserMock,
}))

vi.mock('./sync/api-client', () => ({
  getSyncApiClient: mocks.getSyncApiClientMock,
}))

// ============================================================================
// Tests
// ============================================================================

import {
  isQuotaExceeded,
  getQuotaPeriodEnd,
  setQuotaExceeded,
  refreshQuotaCache,
} from './quota-cache'

describe('quota-cache', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // Reset module-level state between tests
    setQuotaExceeded(false)
    mocks.getSyncApiClientMock.mockReturnValue({
      getUsageSummary: mocks.getUsageSummaryMock,
    })
  })

  describe('synchronous getters/setters', () => {
    it('isQuotaExceeded returns false by default', () => {
      expect(isQuotaExceeded()).toBe(false)
    })

    it('setQuotaExceeded(true) makes isQuotaExceeded return true', () => {
      setQuotaExceeded(true)
      expect(isQuotaExceeded()).toBe(true)
    })

    it('setQuotaExceeded(false) resets to not exceeded', () => {
      setQuotaExceeded(true)
      expect(isQuotaExceeded()).toBe(true)

      setQuotaExceeded(false)
      expect(isQuotaExceeded()).toBe(false)
    })

    it('getQuotaPeriodEnd returns null by default', () => {
      expect(getQuotaPeriodEnd()).toBeNull()
    })

    it('setQuotaExceeded with periodEnd stores it', () => {
      setQuotaExceeded(true, '2026-03-01T00:00:00Z')
      expect(getQuotaPeriodEnd()).toBe('2026-03-01T00:00:00Z')
    })

    it('setQuotaExceeded without periodEnd sets null', () => {
      // First set a periodEnd
      setQuotaExceeded(true, '2026-03-01T00:00:00Z')
      expect(getQuotaPeriodEnd()).toBe('2026-03-01T00:00:00Z')

      // Now set without periodEnd — should reset to null
      setQuotaExceeded(true)
      expect(getQuotaPeriodEnd()).toBeNull()
    })
  })

  describe('refreshQuotaCache', () => {
    it('fetches user and updates cache from API response', async () => {
      mocks.getCurrentUserMock.mockResolvedValue({ id: 'user-1' })
      mocks.getUsageSummaryMock.mockResolvedValue({
        success: true,
        data: {
          quotaExceeded: true,
          periodEnd: '2026-04-01T00:00:00Z',
        },
      })

      await refreshQuotaCache()

      expect(isQuotaExceeded()).toBe(true)
      expect(getQuotaPeriodEnd()).toBe('2026-04-01T00:00:00Z')
      expect(mocks.getCurrentUserMock).toHaveBeenCalledOnce()
      expect(mocks.getSyncApiClientMock).toHaveBeenCalledOnce()
      expect(mocks.getUsageSummaryMock).toHaveBeenCalledOnce()
    })

    it('does nothing when user is not logged in (no user.id)', async () => {
      mocks.getCurrentUserMock.mockResolvedValue(null)

      // Pre-set a value to verify it does not change
      setQuotaExceeded(true, '2026-03-01T00:00:00Z')

      await refreshQuotaCache()

      // Cache should remain unchanged
      expect(isQuotaExceeded()).toBe(true)
      expect(getQuotaPeriodEnd()).toBe('2026-03-01T00:00:00Z')
      expect(mocks.getSyncApiClientMock).not.toHaveBeenCalled()
    })

    it('swallows errors and keeps current cached value', async () => {
      mocks.getCurrentUserMock.mockRejectedValue(new Error('network failure'))

      setQuotaExceeded(true, '2026-05-01T00:00:00Z')

      // Should not throw
      await expect(refreshQuotaCache()).resolves.toBeUndefined()

      // Cached values preserved
      expect(isQuotaExceeded()).toBe(true)
      expect(getQuotaPeriodEnd()).toBe('2026-05-01T00:00:00Z')
    })

    it('updates both quotaExceeded and periodEnd from API', async () => {
      mocks.getCurrentUserMock.mockResolvedValue({ id: 'user-2' })
      mocks.getUsageSummaryMock.mockResolvedValue({
        success: true,
        data: {
          quotaExceeded: false,
          periodEnd: '2026-06-15T12:00:00Z',
        },
      })

      // Start with exceeded state
      setQuotaExceeded(true, '2026-01-01T00:00:00Z')

      await refreshQuotaCache()

      expect(isQuotaExceeded()).toBe(false)
      expect(getQuotaPeriodEnd()).toBe('2026-06-15T12:00:00Z')
    })

    it('sets periodEnd to null when API response omits it', async () => {
      mocks.getCurrentUserMock.mockResolvedValue({ id: 'user-3' })
      mocks.getUsageSummaryMock.mockResolvedValue({
        success: true,
        data: {
          quotaExceeded: false,
          // periodEnd is undefined
        },
      })

      // Pre-set a periodEnd to verify it gets cleared
      setQuotaExceeded(true, '2026-03-01T00:00:00Z')

      await refreshQuotaCache()

      expect(isQuotaExceeded()).toBe(false)
      expect(getQuotaPeriodEnd()).toBeNull()
    })
  })
})
