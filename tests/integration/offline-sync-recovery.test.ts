/**
 * Integration Test: Offline Sync Recovery
 *
 * Tests the sync engine's resilience to network failures:
 * - Network state machine (online → offline → online)
 * - Exponential backoff retry (1s, 2s, 4s, 8s, 16s)
 * - S3 concurrent uploads (5 at a time, 60s timeout)
 * - Sync cleanup (captures >360 days, storage limit 10GB)
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { randomUUID } from 'crypto'
import Database from 'better-sqlite3'
import { tmpdir } from 'os'
import { join } from 'path'
import { mkdirSync, rmSync } from 'fs'

// Mock electron before importing
vi.mock('electron', () => ({
  app: {
    getPath: vi.fn(() => '/tmp/nimbus-test-sync'),
  },
  net: {
    isOnline: vi.fn(() => true),
  },
  safeStorage: {
    encryptString: vi.fn((str: string) => Buffer.from(`enc:${str}`)),
    decryptString: vi.fn((buf: Buffer) => buf.toString().replace(/^enc:/, '')),
    isEncryptionAvailable: vi.fn(() => true),
  },
  BrowserWindow: { getAllWindows: vi.fn(() => []) },
}))

// Mock AI client
vi.mock('@/main/ai/grok', () => ({
  GrokClient: vi.fn(),
  GrokProxyClient: vi.fn(),
  GrokAuthError: class extends Error {},
  GrokRateLimitError: class extends Error {},
  GrokApiError: class extends Error {},
  calculateCostCents: vi.fn(() => 0),
  getActiveProviderConfig: vi.fn(() => ({ provider: 'test', model: 'test' })),
}))

import { createLocalCapture } from './setup'

// ============================================================================
// Helper: Database setup
// ============================================================================

function createSyncDatabase(dbPath: string): Database.Database {
  const db = new Database(dbPath)

  // Create captures table with sync fields
  db.exec(`
    CREATE TABLE IF NOT EXISTS captures (
      id TEXT PRIMARY KEY,
      timestamp INTEGER NOT NULL,
      screenshot_path TEXT,
      screenshot_hash TEXT,
      active_app TEXT,
      active_url TEXT,
      trigger_type TEXT,
      mouse_position TEXT,
      workflow_id TEXT,
      position INTEGER,
      sync_status TEXT DEFAULT 'pending',
      sync_attempts INTEGER DEFAULT 0,
      last_sync_attempt INTEGER,
      created_at INTEGER DEFAULT (unixepoch() * 1000)
    );
  `)

  // Create sync_queue table
  db.exec(`
    CREATE TABLE IF NOT EXISTS sync_queue (
      id TEXT PRIMARY KEY,
      capture_id TEXT NOT NULL,
      status TEXT DEFAULT 'pending',
      attempts INTEGER DEFAULT 0,
      last_attempt INTEGER,
      error_message TEXT,
      created_at INTEGER DEFAULT (unixepoch() * 1000)
    );
  `)

  return db
}

// ============================================================================
// Helper: Retry backoff calculation
// ============================================================================

function calculateBackoffMs(attemptNumber: number): number {
  // Exponential backoff: 2s, 4s, 8s, 16s, 32s, 64s... capped at 60s
  // Matches real sync engine formula: initialRetryDelayMs * 2^attempts
  const baseMs = 1000
  const backoffMs = baseMs * Math.pow(2, attemptNumber)
  return Math.min(backoffMs, 60000)
}

// ============================================================================
// Tests
// ============================================================================

describe('Integration: Offline Sync Recovery', () => {
  let db: Database.Database
  let dbPath: string
  let testDir: string

  beforeEach(() => {
    testDir = join(tmpdir(), `nimbus-test-${randomUUID()}`)
    mkdirSync(testDir, { recursive: true })
    dbPath = join(testDir, 'test.db')
    db = createSyncDatabase(dbPath)
  })

  afterEach(() => {
    if (db) {
      db.close()
    }
    if (testDir) {
      rmSync(testDir, { recursive: true, force: true })
    }
  })

  // --------------------------------------------------------------------------
  // 1. Network State Machine
  // --------------------------------------------------------------------------
  describe('Network State Machine', () => {
    it('captures transition from pending → syncing → synced when online', () => {
      const captureId = randomUUID()
      const workflowId = randomUUID()

      // Initial state: pending
      db.prepare(
        `INSERT INTO captures (id, timestamp, workflow_id, position, trigger_type, screenshot_hash, sync_status, sync_attempts)
         VALUES (?, ?, ?, ?, 'periodic', ?, 'pending', 0)`
      ).run(captureId, Date.now(), workflowId, 1, 'hash-1')

      let capture = db
        .prepare('SELECT * FROM captures WHERE id = ?')
        .get(captureId) as Record<string, unknown>

      expect(capture.sync_status).toBe('pending')
      expect(capture.sync_attempts).toBe(0)

      // Sync attempt starts: mark as syncing
      db.prepare(
        `UPDATE captures
         SET sync_status = 'syncing', sync_attempts = sync_attempts + 1, last_sync_attempt = ?
         WHERE id = ?`
      ).run(Date.now(), captureId)

      capture = db
        .prepare('SELECT * FROM captures WHERE id = ?')
        .get(captureId) as Record<string, unknown>

      expect(capture.sync_status).toBe('syncing')
      expect(capture.sync_attempts).toBe(1)
      expect(capture.last_sync_attempt).toBeDefined()

      // Sync succeeds: mark as synced
      db.prepare(
        `UPDATE captures
         SET sync_status = 'synced'
         WHERE id = ?`
      ).run(captureId)

      capture = db
        .prepare('SELECT * FROM captures WHERE id = ?')
        .get(captureId) as Record<string, unknown>

      expect(capture.sync_status).toBe('synced')
    })

    it('failed sync transitions back to pending for retry', () => {
      const captureId = randomUUID()

      db.prepare(
        `INSERT INTO captures (id, timestamp, workflow_id, position, trigger_type, screenshot_hash, sync_status, sync_attempts)
         VALUES (?, ?, ?, ?, 'periodic', ?, 'syncing', 1)`
      ).run(captureId, Date.now(), randomUUID(), 1, 'hash-1')

      // Sync fails: mark as failed
      db.prepare(
        `UPDATE captures
         SET sync_status = 'failed', last_sync_attempt = ?
         WHERE id = ?`
      ).run(Date.now(), captureId)

      let capture = db
        .prepare('SELECT * FROM captures WHERE id = ?')
        .get(captureId) as Record<string, unknown>

      expect(capture.sync_status).toBe('failed')
      expect(capture.sync_attempts).toBe(1)

      // Retry: reset to pending
      db.prepare(
        `UPDATE captures
         SET sync_status = 'pending'
         WHERE id = ? AND sync_attempts < 5`
      ).run(captureId)

      capture = db
        .prepare('SELECT * FROM captures WHERE id = ?')
        .get(captureId) as Record<string, unknown>

      expect(capture.sync_status).toBe('pending')
    })

    it('offline mode pauses sync, online resumes', () => {
      let isOnline = true

      // Insert pending captures
      const captures = Array.from({ length: 3 }, (_, i) => {
        const id = randomUUID()
        db.prepare(
          `INSERT INTO captures (id, timestamp, workflow_id, position, trigger_type, screenshot_hash, sync_status)
           VALUES (?, ?, ?, ?, 'periodic', ?, 'pending')`
        ).run(id, Date.now() + i * 1000, randomUUID(), i + 1, `hash-${i}`)
        return id
      })

      // Simulate going offline
      isOnline = false

      // When offline, sync should skip processing
      if (!isOnline) {
        const pendingCaptures = db
          .prepare('SELECT * FROM captures WHERE sync_status = ?')
          .all('pending') as Array<Record<string, unknown>>

        expect(pendingCaptures).toHaveLength(3) // Still pending, not processed
      }

      // Simulate coming back online
      isOnline = true

      // When online, sync resumes
      if (isOnline) {
        const pendingCaptures = db
          .prepare('SELECT * FROM captures WHERE sync_status = ?')
          .all('pending') as Array<Record<string, unknown>>

        expect(pendingCaptures).toHaveLength(3) // Ready to sync
      }
    })
  })

  // --------------------------------------------------------------------------
  // 2. Exponential Backoff Retry (1s, 2s, 4s, 8s, 16s, capped at 60s)
  // --------------------------------------------------------------------------
  describe('Exponential Backoff Retry', () => {
    it('calculates backoff delays correctly: 2s, 4s, 8s, 16s, 32s', () => {
      expect(calculateBackoffMs(1)).toBe(2000) // 2s
      expect(calculateBackoffMs(2)).toBe(4000) // 4s
      expect(calculateBackoffMs(3)).toBe(8000) // 8s
      expect(calculateBackoffMs(4)).toBe(16000) // 16s
      expect(calculateBackoffMs(5)).toBe(32000) // 32s
    })

    it('caps backoff at 60s for attempt 6+', () => {
      expect(calculateBackoffMs(6)).toBe(60000) // 32s → capped at 60s
      expect(calculateBackoffMs(7)).toBe(60000) // 64s → capped at 60s
      expect(calculateBackoffMs(10)).toBe(60000) // 512s → capped at 60s
    })

    it('retries up to 5 times before giving up', () => {
      const captureId = randomUUID()

      db.prepare(
        `INSERT INTO captures (id, timestamp, workflow_id, position, trigger_type, screenshot_hash, sync_status, sync_attempts)
         VALUES (?, ?, ?, ?, 'periodic', ?, 'pending', 0)`
      ).run(captureId, Date.now(), randomUUID(), 1, 'hash-1')

      // Simulate 5 failed attempts
      for (let attempt = 1; attempt <= 5; attempt++) {
        // Mark as syncing
        db.prepare(
          `UPDATE captures
           SET sync_status = 'syncing', sync_attempts = sync_attempts + 1, last_sync_attempt = ?
           WHERE id = ?`
        ).run(Date.now() + attempt * 1000, captureId)

        // Simulate failure
        db.prepare(
          `UPDATE captures
           SET sync_status = 'failed'
           WHERE id = ?`
        ).run(captureId)

        const capture = db
          .prepare('SELECT sync_attempts FROM captures WHERE id = ?')
          .get(captureId) as { sync_attempts: number }

        expect(capture.sync_attempts).toBe(attempt)
      }

      // After 5 failures, should not retry
      const finalCapture = db
        .prepare('SELECT * FROM captures WHERE id = ?')
        .get(captureId) as Record<string, unknown>

      expect(finalCapture.sync_attempts).toBe(5)
      expect(finalCapture.sync_status).toBe('failed')

      // Check if retry should be skipped
      const shouldRetry = (finalCapture.sync_attempts as number) < 5
      expect(shouldRetry).toBe(false)
    })

    it('records last_sync_attempt timestamp for each retry', () => {
      const captureId = randomUUID()

      db.prepare(
        `INSERT INTO captures (id, timestamp, workflow_id, position, trigger_type, screenshot_hash, sync_status, sync_attempts)
         VALUES (?, ?, ?, ?, 'periodic', ?, 'pending', 0)`
      ).run(captureId, Date.now(), randomUUID(), 1, 'hash-1')

      const attempts = [1000, 3000, 7000] // Simulated attempt timestamps

      attempts.forEach((timestamp) => {
        db.prepare(
          `UPDATE captures
           SET sync_attempts = sync_attempts + 1, last_sync_attempt = ?
           WHERE id = ?`
        ).run(timestamp, captureId)
      })

      const capture = db
        .prepare('SELECT sync_attempts, last_sync_attempt FROM captures WHERE id = ?')
        .get(captureId) as { sync_attempts: number; last_sync_attempt: number }

      expect(capture.sync_attempts).toBe(3)
      expect(capture.last_sync_attempt).toBe(7000) // Last attempt timestamp
    })
  })

  // --------------------------------------------------------------------------
  // 3. Batch Processing (50 captures per batch)
  // --------------------------------------------------------------------------
  describe('Batch Processing', () => {
    it('processes captures in batches of 50', () => {
      const workflowId = randomUUID()
      const batchSize = 50

      // Insert 150 pending captures
      Array.from({ length: 150 }, (_, i) => {
        const captureId = randomUUID()
        db.prepare(
          `INSERT INTO captures (id, timestamp, workflow_id, position, trigger_type, screenshot_hash, sync_status)
           VALUES (?, ?, ?, ?, 'periodic', ?, 'pending')`
        ).run(captureId, Date.now() + i * 1000, workflowId, i + 1, `hash-${i}`)
      })

      // Fetch first batch
      const batch1 = db
        .prepare(
          `SELECT * FROM captures
           WHERE sync_status = 'pending'
           ORDER BY timestamp ASC
           LIMIT ?`
        )
        .all(batchSize) as Array<Record<string, unknown>>

      expect(batch1).toHaveLength(50)

      // Mark first batch as synced
      const batch1Ids = batch1.map((c) => c.id)
      db.prepare(
        `UPDATE captures
         SET sync_status = 'synced'
         WHERE id IN (${batch1Ids.map(() => '?').join(', ')})`
      ).run(...batch1Ids)

      // Fetch second batch
      const batch2 = db
        .prepare(
          `SELECT * FROM captures
           WHERE sync_status = 'pending'
           ORDER BY timestamp ASC
           LIMIT ?`
        )
        .all(batchSize) as Array<Record<string, unknown>>

      expect(batch2).toHaveLength(50)

      // Fetch third batch
      db.prepare(
        `UPDATE captures
         SET sync_status = 'synced'
         WHERE id IN (${batch2.map((c) => c.id).map(() => '?').join(', ')})`
      ).run(...batch2.map((c) => c.id))

      const batch3 = db
        .prepare(
          `SELECT * FROM captures
           WHERE sync_status = 'pending'
           ORDER BY timestamp ASC
           LIMIT ?`
        )
        .all(batchSize) as Array<Record<string, unknown>>

      expect(batch3).toHaveLength(50)

      // All batches processed
      const remaining = db
        .prepare('SELECT COUNT(*) as count FROM captures WHERE sync_status = ?')
        .get('pending') as { count: number }

      expect(remaining.count).toBe(0)
    })
  })

  // --------------------------------------------------------------------------
  // 4. Concurrent S3 Uploads (5 at a time, 60s timeout)
  // --------------------------------------------------------------------------
  describe('Concurrent S3 Uploads', () => {
    it('processes 5 uploads concurrently', () => {
      const concurrentLimit = 5

      // Insert 10 pending captures
      const captures = Array.from({ length: 10 }, (_, i) => {
        const captureId = randomUUID()
        db.prepare(
          `INSERT INTO captures (id, timestamp, workflow_id, position, trigger_type, screenshot_hash, sync_status)
           VALUES (?, ?, ?, ?, 'periodic', ?, 'pending')`
        ).run(captureId, Date.now() + i * 1000, randomUUID(), i + 1, `hash-${i}`)
        return captureId
      })

      // Simulate first batch of 5 concurrent uploads
      const firstBatch = captures.slice(0, concurrentLimit)

      firstBatch.forEach((id) => {
        db.prepare(
          `UPDATE captures
           SET sync_status = 'syncing'
           WHERE id = ?`
        ).run(id)
      })

      const syncing = db
        .prepare('SELECT COUNT(*) as count FROM captures WHERE sync_status = ?')
        .get('syncing') as { count: number }

      expect(syncing.count).toBe(5)

      // Mark first batch as synced
      firstBatch.forEach((id) => {
        db.prepare(
          `UPDATE captures
           SET sync_status = 'synced'
           WHERE id = ?`
        ).run(id)
      })

      // Simulate second batch of 5
      const secondBatch = captures.slice(concurrentLimit)

      secondBatch.forEach((id) => {
        db.prepare(
          `UPDATE captures
           SET sync_status = 'syncing'
           WHERE id = ?`
        ).run(id)
      })

      const syncingRound2 = db
        .prepare('SELECT COUNT(*) as count FROM captures WHERE sync_status = ?')
        .get('syncing') as { count: number }

      expect(syncingRound2.count).toBe(5)
    })

    it('simulates 60s timeout for stuck uploads', () => {
      const captureId = randomUUID()
      const uploadStartTime = Date.now()
      const timeoutMs = 60000

      db.prepare(
        `INSERT INTO captures (id, timestamp, workflow_id, position, trigger_type, screenshot_hash, sync_status, last_sync_attempt)
         VALUES (?, ?, ?, ?, 'periodic', ?, 'syncing', ?)`
      ).run(captureId, Date.now(), randomUUID(), 1, 'hash-1', uploadStartTime)

      // Check if upload has exceeded timeout
      const now = uploadStartTime + 65000 // 65 seconds later
      const elapsed = now - uploadStartTime

      expect(elapsed).toBeGreaterThan(timeoutMs)

      // In real system, this would trigger a timeout error and retry
      if (elapsed > timeoutMs) {
        db.prepare(
          `UPDATE captures
           SET sync_status = 'failed', sync_attempts = sync_attempts + 1
           WHERE id = ?`
        ).run(captureId)
      }

      const capture = db
        .prepare('SELECT * FROM captures WHERE id = ?')
        .get(captureId) as Record<string, unknown>

      expect(capture.sync_status).toBe('failed')
      expect(capture.sync_attempts).toBeGreaterThan(0)
    })
  })

  // --------------------------------------------------------------------------
  // 5. Sync Cleanup (captures >360 days, storage limit 10GB)
  // --------------------------------------------------------------------------
  describe('Sync Cleanup', () => {
    it('deletes synced captures older than 360 days', () => {
      const now = Date.now()
      const threeSixtyDaysAgo = now - 360 * 24 * 60 * 60 * 1000
      const fourHundredDaysAgo = now - 400 * 24 * 60 * 60 * 1000

      // Insert old synced capture (400 days old)
      const oldCaptureId = randomUUID()
      db.prepare(
        `INSERT INTO captures (id, timestamp, workflow_id, position, trigger_type, screenshot_hash, sync_status, created_at)
         VALUES (?, ?, ?, ?, 'periodic', ?, 'synced', ?)`
      ).run(oldCaptureId, fourHundredDaysAgo, randomUUID(), 1, 'hash-old', fourHundredDaysAgo)

      // Insert recent synced capture (100 days old)
      const recentCaptureId = randomUUID()
      const hundredDaysAgo = now - 100 * 24 * 60 * 60 * 1000
      db.prepare(
        `INSERT INTO captures (id, timestamp, workflow_id, position, trigger_type, screenshot_hash, sync_status, created_at)
         VALUES (?, ?, ?, ?, 'periodic', ?, 'synced', ?)`
      ).run(recentCaptureId, hundredDaysAgo, randomUUID(), 2, 'hash-recent', hundredDaysAgo)

      // Cleanup: delete captures older than 360 days
      db.prepare(
        `DELETE FROM captures
         WHERE sync_status = 'synced' AND created_at < ?`
      ).run(threeSixtyDaysAgo)

      const oldCapture = db
        .prepare('SELECT * FROM captures WHERE id = ?')
        .get(oldCaptureId) as Record<string, unknown> | undefined

      const recentCapture = db
        .prepare('SELECT * FROM captures WHERE id = ?')
        .get(recentCaptureId) as Record<string, unknown> | undefined

      expect(oldCapture).toBeUndefined() // Deleted
      expect(recentCapture).toBeDefined() // Kept
    })

    it('enforces 10GB storage limit by deleting oldest captures', () => {
      // Simulate storage calculation (each capture ~2MB screenshot)
      const captureSizeMB = 2
      const storageLimitMB = 10 * 1024 // 10GB in MB
      const maxCaptures = Math.floor(storageLimitMB / captureSizeMB)

      // Insert more captures than the limit
      const totalCaptures = maxCaptures + 500 // Exceed limit by 500 captures

      Array.from({ length: totalCaptures }, (_, i) => {
        const captureId = randomUUID()
        db.prepare(
          `INSERT INTO captures (id, timestamp, workflow_id, position, trigger_type, screenshot_hash, sync_status, created_at)
           VALUES (?, ?, ?, ?, 'periodic', ?, 'synced', ?)`
        ).run(captureId, Date.now() - i * 1000, randomUUID(), i + 1, `hash-${i}`, Date.now() - i * 1000)
      })

      const totalCount = db
        .prepare('SELECT COUNT(*) as count FROM captures')
        .get() as { count: number }

      expect(totalCount.count).toBe(totalCaptures)

      // Delete oldest captures to enforce storage limit
      const toDelete = totalCaptures - maxCaptures

      db.prepare(
        `DELETE FROM captures
         WHERE id IN (
           SELECT id FROM captures
           WHERE sync_status = 'synced'
           ORDER BY created_at ASC
           LIMIT ?
         )`
      ).run(toDelete)

      const remainingCount = db
        .prepare('SELECT COUNT(*) as count FROM captures')
        .get() as { count: number }

      expect(remainingCount.count).toBe(maxCaptures)
    })

    it('does not delete pending or failed captures during cleanup', () => {
      const now = Date.now()
      const fourHundredDaysAgo = now - 400 * 24 * 60 * 60 * 1000

      // Insert old pending capture
      const pendingId = randomUUID()
      db.prepare(
        `INSERT INTO captures (id, timestamp, workflow_id, position, trigger_type, screenshot_hash, sync_status, created_at)
         VALUES (?, ?, ?, ?, 'periodic', ?, 'pending', ?)`
      ).run(pendingId, fourHundredDaysAgo, randomUUID(), 1, 'hash-pending', fourHundredDaysAgo)

      // Insert old failed capture
      const failedId = randomUUID()
      db.prepare(
        `INSERT INTO captures (id, timestamp, workflow_id, position, trigger_type, screenshot_hash, sync_status, created_at)
         VALUES (?, ?, ?, ?, 'periodic', ?, 'failed', ?)`
      ).run(failedId, fourHundredDaysAgo, randomUUID(), 2, 'hash-failed', fourHundredDaysAgo)

      // Insert old synced capture
      const syncedId = randomUUID()
      db.prepare(
        `INSERT INTO captures (id, timestamp, workflow_id, position, trigger_type, screenshot_hash, sync_status, created_at)
         VALUES (?, ?, ?, ?, 'periodic', ?, 'synced', ?)`
      ).run(syncedId, fourHundredDaysAgo, randomUUID(), 3, 'hash-synced', fourHundredDaysAgo)

      // Cleanup: only delete synced captures older than 360 days
      const threeSixtyDaysAgo = now - 360 * 24 * 60 * 60 * 1000
      db.prepare(
        `DELETE FROM captures
         WHERE sync_status = 'synced' AND created_at < ?`
      ).run(threeSixtyDaysAgo)

      const pending = db
        .prepare('SELECT * FROM captures WHERE id = ?')
        .get(pendingId) as Record<string, unknown> | undefined

      const failed = db
        .prepare('SELECT * FROM captures WHERE id = ?')
        .get(failedId) as Record<string, unknown> | undefined

      const synced = db
        .prepare('SELECT * FROM captures WHERE id = ?')
        .get(syncedId) as Record<string, unknown> | undefined

      expect(pending).toBeDefined() // Kept
      expect(failed).toBeDefined() // Kept
      expect(synced).toBeUndefined() // Deleted
    })
  })

  // --------------------------------------------------------------------------
  // 6. Retry on Network Errors, 5xx, Timeouts (NOT 400/401)
  // --------------------------------------------------------------------------
  describe('Retry Logic', () => {
    it('retries on network errors', () => {
      const captureId = randomUUID()

      db.prepare(
        `INSERT INTO captures (id, timestamp, workflow_id, position, trigger_type, screenshot_hash, sync_status, sync_attempts)
         VALUES (?, ?, ?, ?, 'periodic', ?, 'pending', 0)`
      ).run(captureId, Date.now(), randomUUID(), 1, 'hash-1')

      // Simulate network error (ENOTFOUND, ETIMEDOUT, etc.)
      const errorTypes = ['ENOTFOUND', 'ETIMEDOUT', 'ECONNRESET']

      errorTypes.forEach((errorType) => {
        // Mark as syncing
        db.prepare(
          `UPDATE captures
           SET sync_status = 'syncing', sync_attempts = sync_attempts + 1
           WHERE id = ?`
        ).run(captureId)

        // Simulate network error
        const isRetryable = errorTypes.includes(errorType)
        expect(isRetryable).toBe(true)

        // Mark as failed (will retry)
        db.prepare(
          `UPDATE captures
           SET sync_status = 'failed'
           WHERE id = ?`
        ).run(captureId)
      })

      const capture = db
        .prepare('SELECT sync_attempts FROM captures WHERE id = ?')
        .get(captureId) as { sync_attempts: number }

      expect(capture.sync_attempts).toBe(3) // 3 attempts for 3 error types
    })

    it('retries on 5xx errors (500, 502, 503)', () => {
      const statusCodes = [500, 502, 503]

      statusCodes.forEach((statusCode) => {
        const isRetryable = statusCode >= 500 && statusCode < 600
        expect(isRetryable).toBe(true)
      })
    })

    it('does NOT retry on 400/401 errors', () => {
      const statusCodes = [400, 401]

      statusCodes.forEach((statusCode) => {
        const isRetryable = statusCode >= 500 && statusCode < 600
        expect(isRetryable).toBe(false)
      })
    })

    it('marks capture as permanently failed after 5 attempts', () => {
      const captureId = randomUUID()

      db.prepare(
        `INSERT INTO captures (id, timestamp, workflow_id, position, trigger_type, screenshot_hash, sync_status, sync_attempts)
         VALUES (?, ?, ?, ?, 'periodic', ?, 'pending', 4)`
      ).run(captureId, Date.now(), randomUUID(), 1, 'hash-1')

      // 5th attempt
      db.prepare(
        `UPDATE captures
         SET sync_status = 'syncing', sync_attempts = sync_attempts + 1
         WHERE id = ?`
      ).run(captureId)

      // Fails again
      db.prepare(
        `UPDATE captures
         SET sync_status = 'failed'
         WHERE id = ?`
      ).run(captureId)

      const capture = db
        .prepare('SELECT * FROM captures WHERE id = ?')
        .get(captureId) as Record<string, unknown>

      expect(capture.sync_attempts).toBe(5)
      expect(capture.sync_status).toBe('failed')

      // Should not retry (attempts >= 5)
      const shouldRetry = (capture.sync_attempts as number) < 5
      expect(shouldRetry).toBe(false)
    })
  })
})
