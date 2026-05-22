/**
 * Storage Metrics Module Tests
 *
 * Tests storage metrics calculation, limit enforcement, cleanup operations,
 * and storage health assessment.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

// ============================================================================
// Mocks
// ============================================================================

const mockGetResult = vi.fn(() => ({ count: 0 }))
const mockGetAll = vi.fn(() => [])
const mockRun = vi.fn(() => ({ changes: 0 }))
const mockPrepare = vi.fn(() => ({
  get: mockGetResult,
  all: mockGetAll,
  run: mockRun,
}))
const mockTransaction = vi.fn((fn: Function) => (...args: any[]) => fn(...args))

const mockDatabase = {
  prepare: mockPrepare,
  transaction: mockTransaction,
}

const mockGetLocalSettings = vi.fn(() => ({
  storage_limit_gb: 10,
  auto_cleanup_enabled: true,
  cleanup_after_days: 30,
  backup_interval_hours: 24,
  last_backup_at: null,
}))

vi.mock('./database', () => ({
  getDatabase: () => mockDatabase,
  getCapturesCount: vi.fn(() => 100),
  getLocalSettings: (...args: any[]) => mockGetLocalSettings(...args),
  deleteCapturesBefore: vi.fn(() => 5),
}))

const mockCalculateStorageUsed = vi.fn(() => 5 * 1024 * 1024 * 1024) // 5GB
const mockDeleteScreenshotsBefore = vi.fn(async () => 10)
const mockGetScreenshotList = vi.fn(() => [])

vi.mock('./filesystem', () => ({
  calculateStorageUsed: (...args: any[]) => mockCalculateStorageUsed(...args),
  deleteScreenshotsBefore: (...args: any[]) => mockDeleteScreenshotsBefore(...args),
  getScreenshotList: (...args: any[]) => mockGetScreenshotList(...args),
}))

vi.mock('../sync/api-client', () => ({
  getSyncApiClient: vi.fn(() => ({
    apiRequest: vi.fn(async () => ({ success: true })),
  })),
}))

import {
  getStorageMetrics,
  getStorageSummary,
  isStorageLimitExceeded,
  getAvailableStorageGb,
  hasSpaceForCapture,
  getStorageHealth,
} from './metrics'

describe('Metrics Module', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockCalculateStorageUsed.mockReturnValue(5 * 1024 * 1024 * 1024) // 5GB
    mockGetLocalSettings.mockReturnValue({
      storage_limit_gb: 10,
      auto_cleanup_enabled: true,
      cleanup_after_days: 30,
      backup_interval_hours: 24,
      last_backup_at: null,
    })
    mockGetResult.mockReturnValue({ count: 0 })
  })

  // =========================================================================
  // getStorageMetrics
  // =========================================================================

  describe('getStorageMetrics', () => {
    it('returns comprehensive metrics', () => {
      // Set up different counts for each sync status
      let callCount = 0
      mockGetResult.mockImplementation(() => {
        callCount++
        switch (callCount) {
          case 1: return { count: 20 }  // pending
          case 2: return { count: 5 }   // syncing
          case 3: return { count: 3 }   // failed
          case 4: return { count: 72 }  // synced
          default: return { count: 0 }
        }
      })

      const metrics = getStorageMetrics()

      expect(metrics.total_storage_bytes).toBe(5 * 1024 * 1024 * 1024)
      expect(metrics.total_storage_gb).toBe(5)
      expect(metrics.captures_count).toBe(100) // from mocked getCapturesCount
      expect(metrics.storage_limit_gb).toBe(10)
      expect(metrics.pending_sync_count).toBe(20)
      expect(metrics.syncing_count).toBe(5)
      expect(metrics.failed_sync_count).toBe(3)
      expect(metrics.synced_count).toBe(72)
    })

    it('rounds storage GB to 2 decimal places', () => {
      mockCalculateStorageUsed.mockReturnValue(3.14159 * 1024 * 1024 * 1024)
      const metrics = getStorageMetrics()

      expect(metrics.total_storage_gb).toBe(3.14)
    })

    it('calculates storage used percent', () => {
      // 5GB out of 10GB = 50%
      const metrics = getStorageMetrics()
      expect(metrics.storage_used_percent).toBe(50)
    })

    it('handles zero storage limit', () => {
      mockGetLocalSettings.mockReturnValue({
        storage_limit_gb: 0,
        auto_cleanup_enabled: true,
        cleanup_after_days: 30,
      })

      const metrics = getStorageMetrics()
      expect(metrics.storage_used_percent).toBe(0)
    })
  })

  // =========================================================================
  // getStorageSummary
  // =========================================================================

  describe('getStorageSummary', () => {
    it('returns a lighter summary', () => {
      mockGetResult.mockReturnValueOnce({ count: 50 }) // captures
        .mockReturnValueOnce({ count: 10 }) // pending

      const summary = getStorageSummary()

      expect(summary.usedGb).toBe(5)
      expect(summary.limitGb).toBe(10)
      expect(summary.captureCount).toBe(50)
      expect(summary.pendingCount).toBe(10)
    })

    it('calculates percentUsed correctly', () => {
      mockGetResult.mockReturnValueOnce({ count: 0 }).mockReturnValueOnce({ count: 0 })

      const summary = getStorageSummary()
      expect(summary.percentUsed).toBe(50) // 5GB / 10GB
    })
  })

  // =========================================================================
  // isStorageLimitExceeded
  // =========================================================================

  describe('isStorageLimitExceeded', () => {
    it('returns false when under limit', () => {
      mockCalculateStorageUsed.mockReturnValue(5 * 1024 * 1024 * 1024) // 5GB
      expect(isStorageLimitExceeded()).toBe(false)
    })

    it('returns true when at limit', () => {
      mockCalculateStorageUsed.mockReturnValue(10 * 1024 * 1024 * 1024) // 10GB
      expect(isStorageLimitExceeded()).toBe(true)
    })

    it('returns true when over limit', () => {
      mockCalculateStorageUsed.mockReturnValue(12 * 1024 * 1024 * 1024) // 12GB
      expect(isStorageLimitExceeded()).toBe(true)
    })
  })

  // =========================================================================
  // getAvailableStorageGb
  // =========================================================================

  describe('getAvailableStorageGb', () => {
    it('returns remaining storage', () => {
      mockCalculateStorageUsed.mockReturnValue(7 * 1024 * 1024 * 1024) // 7GB
      const available = getAvailableStorageGb()

      expect(available).toBeCloseTo(3, 0) // 10 - 7 = 3GB
    })

    it('returns 0 when over limit', () => {
      mockCalculateStorageUsed.mockReturnValue(12 * 1024 * 1024 * 1024) // 12GB
      const available = getAvailableStorageGb()

      expect(available).toBe(0) // Math.max(0, ...)
    })
  })

  // =========================================================================
  // hasSpaceForCapture
  // =========================================================================

  describe('hasSpaceForCapture', () => {
    it('returns true when enough space', () => {
      mockCalculateStorageUsed.mockReturnValue(5 * 1024 * 1024 * 1024) // 5GB used
      const captureSize = 500 * 1024 // 500KB

      expect(hasSpaceForCapture(captureSize)).toBe(true)
    })

    it('returns false when not enough space', () => {
      mockCalculateStorageUsed.mockReturnValue(10 * 1024 * 1024 * 1024) // 10GB = at limit
      const captureSize = 500 * 1024

      expect(hasSpaceForCapture(captureSize)).toBe(false)
    })
  })

  // =========================================================================
  // getStorageHealth
  // =========================================================================

  describe('getStorageHealth', () => {
    it('returns healthy when under 80%', () => {
      // 5GB / 10GB = 50%
      const health = getStorageHealth()

      expect(health.status).toBe('healthy')
      expect(health.message).toBe('Storage is healthy')
    })

    it('returns warning when between 80-95%', () => {
      mockCalculateStorageUsed.mockReturnValue(8.5 * 1024 * 1024 * 1024) // 85%
      const health = getStorageHealth()

      expect(health.status).toBe('warning')
      expect(health.message).toBe('Storage is getting full')
      expect(health.recommendations.length).toBeGreaterThan(0)
    })

    it('returns critical when >= 95%', () => {
      mockCalculateStorageUsed.mockReturnValue(9.6 * 1024 * 1024 * 1024) // 96%
      const health = getStorageHealth()

      expect(health.status).toBe('critical')
      expect(health.message).toBe('Storage is critically full')
      expect(health.recommendations.length).toBeGreaterThanOrEqual(3)
    })

    it('recommends checking connection when many failed syncs', () => {
      // Need to set up so that the failed count > 10
      let callCount = 0
      mockGetResult.mockImplementation(() => {
        callCount++
        switch (callCount) {
          case 1: return { count: 0 }   // pending
          case 2: return { count: 0 }   // syncing
          case 3: return { count: 15 }  // failed (>10)
          case 4: return { count: 85 }  // synced
          default: return { count: 0 }
        }
      })

      const health = getStorageHealth()
      expect(health.recommendations.some(r => r.includes('failed to sync'))).toBe(true)
    })

    it('recommends checking connection when many pending syncs', () => {
      let callCount = 0
      mockGetResult.mockImplementation(() => {
        callCount++
        switch (callCount) {
          case 1: return { count: 150 } // pending (>100)
          case 2: return { count: 0 }   // syncing
          case 3: return { count: 0 }   // failed
          case 4: return { count: 0 }   // synced
          default: return { count: 0 }
        }
      })

      const health = getStorageHealth()
      expect(health.recommendations.some(r => r.includes('pending sync'))).toBe(true)
    })
  })
})
