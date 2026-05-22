/**
 * Database Backup Module
 *
 * Handles automatic periodic database backups and recovery.
 */

import { backupDatabase, shouldBackup, getLocalSettings, updateLocalSettings } from './database'

// ============================================================================
// Backup Scheduler
// ============================================================================

let backupInterval: NodeJS.Timeout | null = null
let isBackupInProgress = false

/**
 * Start the automatic backup scheduler
 * Checks every hour if a backup is needed based on settings
 */
export function startBackupScheduler(): void {
  if (backupInterval) {
    console.log('[Backup] Scheduler already running')
    return
  }

  console.log('[Backup] Starting backup scheduler')

  // Check immediately on startup
  checkAndBackup()

  // Then check every hour
  const CHECK_INTERVAL = 60 * 60 * 1000 // 1 hour
  backupInterval = setInterval(() => {
    checkAndBackup()
  }, CHECK_INTERVAL)
}

/**
 * Stop the automatic backup scheduler
 */
export function stopBackupScheduler(): void {
  if (backupInterval) {
    clearInterval(backupInterval)
    backupInterval = null
    console.log('[Backup] Scheduler stopped')
  }
}

/**
 * Check if backup is needed and perform it
 */
export async function checkAndBackup(): Promise<boolean> {
  if (isBackupInProgress) {
    console.log('[Backup] Backup already in progress, skipping')
    return false
  }

  if (!shouldBackup()) {
    return false
  }

  return await performBackup()
}

/**
 * Perform a database backup
 */
export async function performBackup(): Promise<boolean> {
  if (isBackupInProgress) {
    console.log('[Backup] Backup already in progress')
    return false
  }

  isBackupInProgress = true

  try {
    console.log('[Backup] Starting database backup...')

    const success = backupDatabase()

    if (success) {
      updateLocalSettings({ last_backup_at: Date.now() })
      console.log('[Backup] Backup completed successfully')
    } else {
      console.error('[Backup] Backup failed')
    }

    return success
  } catch (error) {
    console.error('[Backup] Backup error:', error)
    return false
  } finally {
    isBackupInProgress = false
  }
}

/**
 * Get backup status
 */
export function getBackupStatus(): {
  lastBackupAt: number | null
  nextBackupAt: number | null
  intervalHours: number
  isInProgress: boolean
} {
  const settings = getLocalSettings()
  const lastBackupAt = settings.last_backup_at

  let nextBackupAt: number | null = null
  if (lastBackupAt) {
    nextBackupAt = lastBackupAt + settings.backup_interval_hours * 60 * 60 * 1000
  }

  return {
    lastBackupAt,
    nextBackupAt,
    intervalHours: settings.backup_interval_hours,
    isInProgress: isBackupInProgress
  }
}

/**
 * Set backup interval (in hours)
 */
export function setBackupInterval(hours: number): void {
  updateLocalSettings({ backup_interval_hours: hours })
  console.log(`[Backup] Backup interval set to ${hours} hours`)
}

/**
 * Force an immediate backup
 */
export async function forceBackup(): Promise<boolean> {
  console.log('[Backup] Forcing immediate backup')
  return await performBackup()
}

/**
 * Check if scheduler is running
 */
export function isSchedulerRunning(): boolean {
  return backupInterval !== null
}
