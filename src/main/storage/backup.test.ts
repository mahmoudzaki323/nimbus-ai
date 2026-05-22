/**
 * Backup Module Tests
 *
 * Tests automatic backup scheduling, check-and-backup logic,
 * backup status reporting, and concurrency guards.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// ============================================================================
// Mocks
// ============================================================================

const mockBackupDatabase = vi.fn(() => true)
const mockShouldBackup = vi.fn(() => true)
const mockGetLocalSettings = vi.fn(() => ({
  storage_limit_gb: 10,
  auto_cleanup_enabled: true,
  cleanup_after_days: 30,
  backup_interval_hours: 24,
  last_backup_at: null,
  question_mode: 'curious',
  error_reporting_enabled: true,
  analytics_enabled: false,
}))
const mockUpdateLocalSettings = vi.fn()

vi.mock('./database', () => ({
  backupDatabase: (...args: any[]) => mockBackupDatabase(...args),
  shouldBackup: (...args: any[]) => mockShouldBackup(...args),
  getLocalSettings: (...args: any[]) => mockGetLocalSettings(...args),
  updateLocalSettings: (...args: any[]) => mockUpdateLocalSettings(...args),
}))

import {
  startBackupScheduler,
  stopBackupScheduler,
  checkAndBackup,
  performBackup,
  getBackupStatus,
  setBackupInterval,
  forceBackup,
  isSchedulerRunning,
} from './backup'

describe('Backup Module', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()
    // Ensure scheduler is stopped between tests
    stopBackupScheduler()
  })

  afterEach(() => {
    stopBackupScheduler()
    vi.useRealTimers()
  })

  // =========================================================================
  // startBackupScheduler / stopBackupScheduler
  // =========================================================================

  describe('startBackupScheduler', () => {
    it('starts the scheduler', () => {
      startBackupScheduler()
      expect(isSchedulerRunning()).toBe(true)
    })

    it('does not start duplicate scheduler', () => {
      startBackupScheduler()
      startBackupScheduler() // second call should be a no-op
      expect(isSchedulerRunning()).toBe(true)
    })

    it('checks backup immediately on start', () => {
      startBackupScheduler()
      // checkAndBackup calls shouldBackup
      expect(mockShouldBackup).toHaveBeenCalled()
    })
  })

  describe('stopBackupScheduler', () => {
    it('stops the scheduler', () => {
      startBackupScheduler()
      stopBackupScheduler()
      expect(isSchedulerRunning()).toBe(false)
    })

    it('is safe to call when not running', () => {
      expect(() => stopBackupScheduler()).not.toThrow()
      expect(isSchedulerRunning()).toBe(false)
    })
  })

  // =========================================================================
  // checkAndBackup
  // =========================================================================

  describe('checkAndBackup', () => {
    it('performs backup when shouldBackup returns true', async () => {
      mockShouldBackup.mockReturnValue(true)
      mockBackupDatabase.mockReturnValue(true)

      const result = await checkAndBackup()

      expect(result).toBe(true)
      expect(mockBackupDatabase).toHaveBeenCalled()
    })

    it('skips backup when shouldBackup returns false', async () => {
      mockShouldBackup.mockReturnValue(false)

      const result = await checkAndBackup()

      expect(result).toBe(false)
      expect(mockBackupDatabase).not.toHaveBeenCalled()
    })
  })

  // =========================================================================
  // performBackup
  // =========================================================================

  describe('performBackup', () => {
    it('calls backupDatabase and returns true on success', async () => {
      mockBackupDatabase.mockReturnValue(true)

      const result = await performBackup()

      expect(result).toBe(true)
      expect(mockBackupDatabase).toHaveBeenCalled()
    })

    it('updates last_backup_at on success', async () => {
      mockBackupDatabase.mockReturnValue(true)

      await performBackup()

      expect(mockUpdateLocalSettings).toHaveBeenCalledWith(
        expect.objectContaining({ last_backup_at: expect.any(Number) })
      )
    })

    it('returns false when backupDatabase fails', async () => {
      mockBackupDatabase.mockReturnValue(false)

      const result = await performBackup()

      expect(result).toBe(false)
      expect(mockUpdateLocalSettings).not.toHaveBeenCalled()
    })

    it('returns false on exception', async () => {
      mockBackupDatabase.mockImplementation(() => {
        throw new Error('disk full')
      })

      const result = await performBackup()

      expect(result).toBe(false)
    })
  })

  // =========================================================================
  // getBackupStatus
  // =========================================================================

  describe('getBackupStatus', () => {
    it('returns status with null lastBackupAt when never backed up', () => {
      mockGetLocalSettings.mockReturnValue({
        backup_interval_hours: 24,
        last_backup_at: null,
      })

      const status = getBackupStatus()

      expect(status.lastBackupAt).toBeNull()
      expect(status.nextBackupAt).toBeNull()
      expect(status.intervalHours).toBe(24)
      expect(status.isInProgress).toBe(false)
    })

    it('calculates nextBackupAt from lastBackupAt + interval', () => {
      const lastBackup = Date.now() - 12 * 60 * 60 * 1000 // 12 hours ago
      mockGetLocalSettings.mockReturnValue({
        backup_interval_hours: 24,
        last_backup_at: lastBackup,
      })

      const status = getBackupStatus()

      expect(status.lastBackupAt).toBe(lastBackup)
      expect(status.nextBackupAt).toBe(lastBackup + 24 * 60 * 60 * 1000)
    })
  })

  // =========================================================================
  // setBackupInterval
  // =========================================================================

  describe('setBackupInterval', () => {
    it('updates the backup interval setting', () => {
      setBackupInterval(12)
      expect(mockUpdateLocalSettings).toHaveBeenCalledWith({ backup_interval_hours: 12 })
    })
  })

  // =========================================================================
  // forceBackup
  // =========================================================================

  describe('forceBackup', () => {
    it('performs backup regardless of shouldBackup', async () => {
      mockShouldBackup.mockReturnValue(false)
      mockBackupDatabase.mockReturnValue(true)

      const result = await forceBackup()

      expect(result).toBe(true)
      expect(mockBackupDatabase).toHaveBeenCalled()
    })
  })

  // =========================================================================
  // isSchedulerRunning
  // =========================================================================

  describe('isSchedulerRunning', () => {
    it('returns false initially', () => {
      expect(isSchedulerRunning()).toBe(false)
    })

    it('returns true after start', () => {
      startBackupScheduler()
      expect(isSchedulerRunning()).toBe(true)
    })

    it('returns false after stop', () => {
      startBackupScheduler()
      stopBackupScheduler()
      expect(isSchedulerRunning()).toBe(false)
    })
  })
})
