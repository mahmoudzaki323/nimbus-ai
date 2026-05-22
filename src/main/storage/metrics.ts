/**
 * Storage Metrics Module
 *
 * Calculates and monitors storage usage, enforces limits,
 * and provides cleanup functionality.
 */

import { getDatabase, getCapturesCount, getLocalSettings, deleteCapturesBefore } from './database'
import { calculateStorageUsed, deleteScreenshotsBefore, getScreenshotList } from './filesystem'
import type { StorageMetrics } from './types'
import { getSyncApiClient } from '../sync/api-client'

// ============================================================================
// Storage Metrics
// ============================================================================

/**
 * Get comprehensive storage metrics
 */
export function getStorageMetrics(): StorageMetrics {
  const database = getDatabase()
  const settings = getLocalSettings()

  // Get storage used in bytes
  const totalStorageBytes = calculateStorageUsed()
  const totalStorageGb = totalStorageBytes / (1024 * 1024 * 1024)

  // Get capture counts by status
  const capturesCount = getCapturesCount()
  const pendingStmt = database.prepare(
    "SELECT COUNT(*) as count FROM captures WHERE sync_status = 'pending'"
  )
  const pendingSyncCount = (pendingStmt.get() as { count: number }).count

  const syncingStmt = database.prepare(
    "SELECT COUNT(*) as count FROM captures WHERE sync_status = 'syncing'"
  )
  const syncingCount = (syncingStmt.get() as { count: number }).count

  const failedStmt = database.prepare(
    "SELECT COUNT(*) as count FROM captures WHERE sync_status = 'failed'"
  )
  const failedSyncCount = (failedStmt.get() as { count: number }).count

  const syncedStmt = database.prepare(
    "SELECT COUNT(*) as count FROM captures WHERE sync_status = 'synced'"
  )
  const syncedCount = (syncedStmt.get() as { count: number }).count

  // Calculate percentage used
  const storageUsedPercent =
    settings.storage_limit_gb > 0 ? (totalStorageGb / settings.storage_limit_gb) * 100 : 0

  return {
    total_storage_bytes: totalStorageBytes,
    total_storage_gb: Math.round(totalStorageGb * 100) / 100, // 2 decimal places
    captures_count: capturesCount,
    pending_sync_count: pendingSyncCount,
    syncing_count: syncingCount,
    failed_sync_count: failedSyncCount,
    synced_count: syncedCount,
    storage_limit_gb: settings.storage_limit_gb,
    storage_used_percent: Math.round(storageUsedPercent * 100) / 100
  }
}

/**
 * Get quick storage summary (lighter than full metrics)
 */
export function getStorageSummary(): {
  usedGb: number
  limitGb: number
  percentUsed: number
  captureCount: number
  pendingCount: number
} {
  const settings = getLocalSettings()
  const totalStorageBytes = calculateStorageUsed()
  const usedGb = totalStorageBytes / (1024 * 1024 * 1024)

  const database = getDatabase()
  const captureStmt = database.prepare('SELECT COUNT(*) as count FROM captures')
  const captureCount = (captureStmt.get() as { count: number }).count

  const pendingStmt = database.prepare('SELECT COUNT(*) as count FROM sync_queue')
  const pendingCount = (pendingStmt.get() as { count: number }).count

  return {
    usedGb: Math.round(usedGb * 100) / 100,
    limitGb: settings.storage_limit_gb,
    percentUsed:
      settings.storage_limit_gb > 0
        ? Math.round((usedGb / settings.storage_limit_gb) * 10000) / 100
        : 0,
    captureCount,
    pendingCount
  }
}

// ============================================================================
// Storage Limit Enforcement
// ============================================================================

/**
 * Check if storage limit is exceeded
 */
export function isStorageLimitExceeded(): boolean {
  const settings = getLocalSettings()
  const totalStorageBytes = calculateStorageUsed()
  const totalStorageGb = totalStorageBytes / (1024 * 1024 * 1024)

  return totalStorageGb >= settings.storage_limit_gb
}

/**
 * Get available storage space in GB
 */
export function getAvailableStorageGb(): number {
  const settings = getLocalSettings()
  const totalStorageBytes = calculateStorageUsed()
  const usedGb = totalStorageBytes / (1024 * 1024 * 1024)

  return Math.max(0, settings.storage_limit_gb - usedGb)
}

/**
 * Check if there's enough space for a new capture
 * Uses estimated size for planning
 */
export function hasSpaceForCapture(estimatedBytes: number): boolean {
  const availableBytes = getAvailableStorageGb() * 1024 * 1024 * 1024
  return estimatedBytes < availableBytes
}

// ============================================================================
// Cleanup Operations
// ============================================================================

/**
 * Clean up old synced captures based on settings.
 * Uses MAX(timestamp, retention_renewed_at) as the effective date.
 * Attempts cloud-side deletion before local deletion; skips local delete on backend failure.
 */
export async function cleanupOldCaptures(): Promise<{
  deletedCaptures: number
  deletedScreenshots: number
  freedBytes: number
}> {
  const settings = getLocalSettings()

  if (!settings.auto_cleanup_enabled) {
    return { deletedCaptures: 0, deletedScreenshots: 0, freedBytes: 0 }
  }

  const database = getDatabase()
  const cutoffTime = Date.now() - settings.cleanup_after_days * 24 * 60 * 60 * 1000

  // Find captures that are past the retention cutoff using MAX(timestamp, retention_renewed_at)
  const expiredCaptures = database.prepare(`
    SELECT id, screenshot_path
    FROM captures
    WHERE sync_status = 'synced'
      AND COALESCE(retention_renewed_at, timestamp) < ?
  `).all(cutoffTime) as Array<{ id: string; screenshot_path: string | null }>

  if (expiredCaptures.length === 0) {
    return { deletedCaptures: 0, deletedScreenshots: 0, freedBytes: 0 }
  }

  const captureIds = expiredCaptures.map((c) => c.id)

  // Attempt cloud-side deletion first
  let cloudDeleteSucceeded = false
  try {
    const apiClient = getSyncApiClient()
    const response = await apiClient.apiRequest('DELETE', '/captures/expired', {
      captureIds
    })
    cloudDeleteSucceeded = response.success || response.statusCode === 404
    if (!response.success && response.statusCode !== 404) {
      console.warn(`[Storage] Cloud deletion failed (${response.statusCode}): ${response.error}`)
    }
  } catch (error) {
    console.warn('[Storage] Cloud deletion error, will retry next cycle:', error)
  }

  if (!cloudDeleteSucceeded) {
    // Skip local deletion — retry next cycle when backend is reachable
    console.log('[Storage] Skipping local deletion — cloud deletion did not succeed')
    return { deletedCaptures: 0, deletedScreenshots: 0, freedBytes: 0 }
  }

  // Calculate storage before cleanup
  const beforeBytes = calculateStorageUsed()

  // Delete from local database
  const deleteStmt = database.prepare('DELETE FROM captures WHERE id = ?')
  const deleteQueueStmt = database.prepare('DELETE FROM sync_queue WHERE capture_id = ?')
  let deletedCaptures = 0

  const transaction = database.transaction((ids: string[]) => {
    for (const id of ids) {
      deleteQueueStmt.run(id)
      const result = deleteStmt.run(id)
      deletedCaptures += result.changes
    }
  })
  transaction(captureIds)

  // Delete old screenshots from filesystem
  const deletedScreenshots = await deleteScreenshotsBefore(cutoffTime)

  // Calculate freed space
  const afterBytes = calculateStorageUsed()
  const freedBytes = beforeBytes - afterBytes

  console.log(
    `[Storage] Cleanup complete: ${deletedCaptures} captures, ${deletedScreenshots} files, ${Math.round(freedBytes / 1024 / 1024)}MB freed`
  )

  return {
    deletedCaptures,
    deletedScreenshots,
    freedBytes
  }
}

/**
 * Force cleanup to free up space when limit is exceeded
 * Deletes oldest synced captures first
 */
export async function forceCleanup(targetFreeGb: number = 1): Promise<{
  deletedCaptures: number
  deletedScreenshots: number
  freedBytes: number
}> {
  const targetFreeBytes = targetFreeGb * 1024 * 1024 * 1024
  let freedBytes = 0
  let deletedCaptures = 0
  let deletedScreenshots = 0

  const database = getDatabase()

  // Get oldest synced captures
  const captures = database
    .prepare(
      `
    SELECT id, screenshot_path, timestamp
    FROM captures
    WHERE sync_status = 'synced'
    ORDER BY timestamp ASC
    LIMIT 1000
  `
    )
    .all() as Array<{ id: string; screenshot_path: string | null; timestamp: number }>

  for (const capture of captures) {
    if (freedBytes >= targetFreeBytes) {
      break
    }

    // Get file size before deletion
    if (capture.screenshot_path) {
      const screenshots = getScreenshotList()
      const screenshot = screenshots.find((s) => s.path === capture.screenshot_path)
      if (screenshot) {
        freedBytes += screenshot.size
      }
    }

    // Delete from filesystem
    if (capture.screenshot_path) {
      const { deleteScreenshot } = await import('./filesystem')
      await deleteScreenshot(capture.screenshot_path)
      deletedScreenshots++
    }

    // Delete from database
    const { deleteCapture } = await import('./database')
    deleteCapture(capture.id)
    deletedCaptures++
  }

  console.log(
    `[Storage] Force cleanup complete: ${deletedCaptures} captures, ${deletedScreenshots} files, ${Math.round(freedBytes / 1024 / 1024)}MB freed`
  )

  return {
    deletedCaptures,
    deletedScreenshots,
    freedBytes
  }
}

/**
 * Check and enforce storage limits
 * Returns true if cleanup was performed
 */
export async function enforceStorageLimits(): Promise<boolean> {
  if (!isStorageLimitExceeded()) {
    return false
  }

  console.log('[Storage] Storage limit exceeded, performing cleanup...')

  // First try normal cleanup
  await cleanupOldCaptures()

  // If still over limit, force cleanup
  if (isStorageLimitExceeded()) {
    const availableGb = getAvailableStorageGb()
    const neededGb = Math.abs(availableGb) + 0.5 // Free up extra 500MB
    await forceCleanup(neededGb)
  }

  return true
}

// ============================================================================
// Storage Health
// ============================================================================

export interface StorageHealth {
  status: 'healthy' | 'warning' | 'critical'
  message: string
  usedPercent: number
  recommendations: string[]
}

/**
 * Get storage health status and recommendations
 */
export function getStorageHealth(): StorageHealth {
  const metrics = getStorageMetrics()
  const recommendations: string[] = []

  let status: 'healthy' | 'warning' | 'critical' = 'healthy'
  let message = 'Storage is healthy'

  if (metrics.storage_used_percent >= 95) {
    status = 'critical'
    message = 'Storage is critically full'
    recommendations.push('Enable auto-cleanup for synced captures')
    recommendations.push('Reduce retention period')
    recommendations.push('Increase storage limit')
  } else if (metrics.storage_used_percent >= 80) {
    status = 'warning'
    message = 'Storage is getting full'
    recommendations.push('Consider enabling auto-cleanup')
    recommendations.push('Review old captures')
  }

  if (metrics.failed_sync_count > 10) {
    recommendations.push(`${metrics.failed_sync_count} captures failed to sync - check connection`)
  }

  if (metrics.pending_sync_count > 100) {
    recommendations.push(`${metrics.pending_sync_count} captures pending sync - check connection`)
  }

  return {
    status,
    message,
    usedPercent: metrics.storage_used_percent,
    recommendations
  }
}
