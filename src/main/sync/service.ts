/**
 * Sync Service
 *
 * Background sync engine that uploads captures from the local queue to the cloud.
 * Includes batch uploading, retry logic, offline mode, and sync status reporting.
 */

import { EventEmitter } from 'events'
import { net } from 'electron'
import { readFileSync } from 'fs'
import { createHash } from 'crypto'
import { decryptIfNeeded } from '../storage/encryption'
import { createLogger } from '../lib/logger'

const log = createLogger('sync')

// Sync loop timing constants
const UPLOAD_FAST_MS = 5000
const UPLOAD_IDLE_MS = 30000
const CLOUD_POLL_MS = 10000
const EMPTY_TICKS_TO_IDLE = 3

// Lazy-load p-limit to handle ESM
type UploadLimit = <T>(fn: () => Promise<T>) => Promise<T>
type PLimitFactory = (concurrency: number) => UploadLimit

let pLimitModule: PLimitFactory | null = null

async function getPLimit() {
  if (!pLimitModule) {
    const mod = await import('p-limit')
    // p-limit v4+ is pure ESM - handle both default and named exports
    pLimitModule = (mod.default ?? mod) as unknown as PLimitFactory
    if (!pLimitModule) {
      throw new Error('Failed to load p-limit module')
    }
  }
  return pLimitModule
}

import { getSyncApiClient, SyncApiClient } from './api-client'
import { runWorkflowRecovery } from '../workflow-recovery'
import { trackEvent } from '../lib/analytics'
import {
  SyncConfig,
  SyncStatus,
  SyncState,
  BatchProgress,
  ConnectionType,
  RetryInfo,
  DEFAULT_SYNC_CONFIG,
  CaptureMetadata,
  FailedCapture,
  UploadInfo,
  CaptureForSync,
  AnalysisPayload,
  ApiUsagePayload,
  SessionResultsPayload,
  QuestionPayload,
  QuestionUpdatePayload
} from './types'

import {
  getNextSyncBatch,
  markBatchAsPending,
  markBatchAsSyncing,
  markBatchAsSynced,
  markBatchAsFailed,
  getCapturesCount,
  requeueFailedCaptures,
  requeueInFlightCaptures,
  getWorkflowsForSync,
  markWorkflowSynced,
  getAnalysesForSync,
  markAnalysisSynced,
  getApiUsagesForSync,
  markApiUsagesSynced,
  getSessionResultsForSync,
  markSessionResultsSynced,
  markSessionResultStepsFailed,
  getTaskSessionById,
  getPendingAgentNotes,
  markAgentNoteSynced,
  upsertLocalAgentNote,
  getPendingDeleteAgentNotes,
  hardDeleteAgentNote
} from '../storage/database'
import { isAuthenticated, getAccessToken } from '../auth'
import { ingestCloudQuestion } from '../questions/service'

interface SyncRequestFailureError extends Error {
  captureIds: string[]
  retryable: boolean
}

const WORKFLOW_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

const VALID_TRIGGER_TYPES = new Set([
  'click',
  'keypress',
  'app_switch',
  'url_change',
  'periodic',
  'manual'
])

function isSyncRequestFailureError(error: unknown): error is SyncRequestFailureError {
  return (
    error instanceof Error &&
    Array.isArray((error as Partial<SyncRequestFailureError>).captureIds) &&
    typeof (error as Partial<SyncRequestFailureError>).retryable === 'boolean'
  )
}

// ============================================================================
// Sync Service Class
// ============================================================================

export class SyncService extends EventEmitter {
  private config: SyncConfig
  private apiClient: SyncApiClient
  private isRunning: boolean = false
  private isSyncing: boolean = false
  private isOnline: boolean = true
  private connectionType: ConnectionType = 'unknown'
  private cloudPollInterval: NodeJS.Timeout | null = null
  private activeCloudPollTick: Promise<void> | null = null
  private uploadInterval: NodeJS.Timeout | null = null
  private activeUploadTick: Promise<void> | null = null
  private uploadIntervalMs: number = UPLOAD_FAST_MS
  private consecutiveEmptyUploadTicks: number = 0
  private retryQueue: Map<string, RetryInfo> = new Map()

  // Status tracking
  private syncedCount: number = 0
  private lastSyncTime: number | null = null
  private currentBatch: BatchProgress | null = null
  private lastError: string | null = null
  private lastErrorAt: number | null = null
  private consecutiveFailureCount: number = 0
  private sessionResultsRetryAfter: number = 0
  private sessionResultsBackoffMs: number = 0
  private lastAgentNoteSyncAt: number = 0

  // Upload concurrency limiter (p-limit instance)
  private uploadLimit: UploadLimit | null
  // Network monitoring poll interval (for cleanup)
  private networkPollInterval: ReturnType<typeof setInterval> | null = null

  constructor(config: Partial<SyncConfig> = {}) {
    super()
    this.config = { ...DEFAULT_SYNC_CONFIG, ...config }
    this.apiClient = getSyncApiClient({ apiBaseUrl: this.config.apiBaseUrl })
    // Initialize pLimit later when needed (ESM lazy load)
    this.uploadLimit = null
    this.initUploadLimit()
  }

  private async initUploadLimit() {
    const pLimit = await getPLimit()
    this.uploadLimit = pLimit(this.config.concurrentUploads)

    // Attach default error handler to prevent ERR_UNHANDLED_ERROR crashes
    this.on('error', (err) => {
      // Already logged in processBatch, just suppress the unhandled error
      log.warn({ err: err.message || err }, 'sync error handled')
    })
  }

  // ============================================================================
  // Lifecycle
  // ============================================================================

  /**
   * Start the sync service
   */
  start(): void {
    if (this.isRunning) {
      log.debug('service already running')
      return
    }

    // Check if API base URL is configured
    const apiUrl = this.config.apiBaseUrl
    if (!apiUrl) {
      log.error('API_BASE_URL is not set - sync disabled. Set API_BASE_URL in .env to your backend endpoint')
      return
    }

    log.info('starting sync service')
    this.isRunning = true

    // Start network monitoring
    this.startNetworkMonitoring()

    // Recover any captures stuck in in-flight state from previous runs.
    this.requeueInFlight()

    // Requeue any failed captures from previous sessions
    this.requeueFailed()

    // Recover workflows stuck in 'processing' state from previous sessions
    // This runs asynchronously - we don't block startup on it
    runWorkflowRecovery().catch((error) => {
      log.error({ err: error }, 'workflow recovery failed')
    })

    // Start sync loops
    this.startCloudPollLoop()
    this.startUploadLoop()

    this.emitStatusChange()
    log.info('sync service started')
  }

  /**
   * Stop the sync service and await any in-flight sync tick.
   */
  async stop(): Promise<void> {
    if (!this.isRunning) {
      return
    }

    log.info('stopping sync service')
    this.isRunning = false

    // Stop sync loops (prevents new ticks)
    if (this.cloudPollInterval) {
      clearInterval(this.cloudPollInterval)
      this.cloudPollInterval = null
    }
    if (this.uploadInterval) {
      clearInterval(this.uploadInterval)
      this.uploadInterval = null
    }

    // Stop network monitoring
    this.stopNetworkMonitoring()

    // Wait for any in-flight sync ticks to finish before returning,
    // so the database isn't closed while a sync operation is mid-query.
    const pending = [this.activeCloudPollTick, this.activeUploadTick].filter(Boolean)
    if (pending.length > 0) {
      log.info('waiting for in-flight sync ticks to finish...')
      await Promise.allSettled(pending)
      this.activeCloudPollTick = null
      this.activeUploadTick = null
    }

    this.emitStatusChange()
    log.info('sync service stopped')
  }

  /**
   * Pause syncing (keeps service running but doesn't process)
   */
  pause(): void {
    this.isSyncing = false
    this.emitStatusChange()
  }

  /**
   * Resume syncing
   */
  resume(): void {
    if (!this.isOnline) {
      log.debug('cannot resume - offline')
      return
    }
    this.emitStatusChange()
  }

  // ============================================================================
  // Network Monitoring
  // ============================================================================

  private startNetworkMonitoring(): void {
    // Check initial status
    this.isOnline = net.isOnline()
    this.detectConnectionType()

    log.info({ online: this.isOnline }, 'initial network status')

    // Poll net.isOnline() every 10s to detect connectivity changes.
    // Electron's net module is not an EventEmitter — it only exposes isOnline().
    this.networkPollInterval = setInterval(() => {
      const online = net.isOnline()
      if (online !== this.isOnline) {
        this.handleNetworkChange(online)
      }
    }, 10_000)
  }

  private stopNetworkMonitoring(): void {
    if (this.networkPollInterval) {
      clearInterval(this.networkPollInterval)
      this.networkPollInterval = null
    }
  }

  private handleNetworkChange(online: boolean): void {
    if (this.isOnline === online) return

    this.isOnline = online
    log.info({ online }, 'network status changed')
    this.detectConnectionType()

    this.emit('network-change', {
      isOnline: this.isOnline,
      connectionType: this.connectionType
    })

    this.emitStatusChange()

    if (online) {
      // Trigger immediate sync when coming back online
      this.notifyPendingData()
    }
  }

  private detectConnectionType(): void {
    // On macOS, we can try to detect connection type
    // For now, we'll use 'unknown' as a fallback
    // In a real implementation, you'd use platform-specific APIs
    this.connectionType = 'unknown'

    // Could use networkInterfaces() from 'os' module to detect
    // or use a platform-specific approach
  }

  // ============================================================================
  // Sync Loop
  // ============================================================================

  private startCloudPollLoop(): void {
    this.cloudPollInterval = setInterval(() => {
      const tick = this.cloudPollTick()
      this.activeCloudPollTick = tick
      tick.finally(() => {
        if (this.activeCloudPollTick === tick) this.activeCloudPollTick = null
      })
    }, CLOUD_POLL_MS)

    // Fire one immediate tick
    const initialTick = this.cloudPollTick()
    this.activeCloudPollTick = initialTick
    initialTick.finally(() => {
      if (this.activeCloudPollTick === initialTick) this.activeCloudPollTick = null
    })
  }

  private startUploadLoop(): void {
    this.uploadInterval = setInterval(() => {
      const tick = this.uploadTick()
      this.activeUploadTick = tick
      tick.finally(() => {
        if (this.activeUploadTick === tick) this.activeUploadTick = null
      })
    }, this.uploadIntervalMs)

    // Fire one immediate tick
    const initialTick = this.uploadTick()
    this.activeUploadTick = initialTick
    initialTick.finally(() => {
      if (this.activeUploadTick === initialTick) this.activeUploadTick = null
    })
  }

  private async cloudPollTick(): Promise<void> {
    if (!this.isRunning || !this.isOnline) return
    const authenticated = await isAuthenticated()
    if (!authenticated) return
    try {
      await this.syncCloudQuestions()
      await this.syncAgentNotesDownload()
    } catch (error) {
      log.warn({ err: error }, 'error in cloud poll tick')
    }
  }

  private async uploadTick(): Promise<void> {
    if (!this.isRunning || this.isSyncing || !this.isOnline) return
    const authenticated = await isAuthenticated()
    if (!authenticated) return
    try {
      const hadWork =
        (await this.syncWorkflows()) ||
        (await this.processBatch()) ||
        (await this.syncAnalyses()) ||
        (await this.syncPendingSessionResults()) ||
        (await this.syncApiUsages()) ||
        (await this.syncAgentNotesUpload())

      if (hadWork) {
        this.consecutiveEmptyUploadTicks = 0
        if (this.uploadIntervalMs !== UPLOAD_FAST_MS) {
          this.rescheduleUploadLoop(UPLOAD_FAST_MS)
        }
      } else {
        this.consecutiveEmptyUploadTicks++
        if (this.consecutiveEmptyUploadTicks >= EMPTY_TICKS_TO_IDLE && this.uploadIntervalMs !== UPLOAD_IDLE_MS) {
          this.rescheduleUploadLoop(UPLOAD_IDLE_MS)
        }
      }
    } catch (error) {
      log.error({ err: error }, 'error in upload tick')
      this.recordSyncError(error instanceof Error ? error.message : 'Unknown error')
      this.emitStatusChange()
    }
  }

  private rescheduleUploadLoop(newIntervalMs: number): void {
    if (newIntervalMs === this.uploadIntervalMs) return
    log.info({ from: this.uploadIntervalMs, to: newIntervalMs }, 'upload loop interval changed')
    this.uploadIntervalMs = newIntervalMs
    if (this.uploadInterval) {
      clearInterval(this.uploadInterval)
      this.uploadInterval = setInterval(() => {
        const tick = this.uploadTick()
        this.activeUploadTick = tick
        tick.finally(() => {
          if (this.activeUploadTick === tick) this.activeUploadTick = null
        })
      }, this.uploadIntervalMs)
    }
  }

  notifyPendingData(): void {
    if (!this.isRunning) return
    this.consecutiveEmptyUploadTicks = 0
    if (this.uploadIntervalMs !== UPLOAD_FAST_MS) {
      this.rescheduleUploadLoop(UPLOAD_FAST_MS)
    }
  }

  // ============================================================================
  // Batch Processing
  // ============================================================================

  private async processBatch(): Promise<boolean> {
    if (this.isSyncing || !this.isOnline) {
      return false
    }

    // Check for captures BEFORE marking as syncing to avoid syncing→idle flicker
    const { captures } = getNextSyncBatch(this.config.batchSize)

    if (captures.length === 0) {
      return false
    }

    this.isSyncing = true
    this.emitStatusChange()

    try {
      log.info({ batchSize: captures.length }, 'processing capture batch')

      const captureIds = captures.map((c) => c.id)
      markBatchAsSyncing(captureIds)

      this.currentBatch = {
        total: captures.length,
        uploaded: 0,
        confirmed: 0,
        captureIds
      }
      this.emitProgress()

      const capturesForSync = await this.prepareCapturesForSync(captures)
      if (capturesForSync.length === 0) {
        markBatchAsFailed(captureIds)
        this.recordSyncError('No captures could be prepared for sync (missing screenshots)')
        this.emit('error', {
          message: this.lastError,
          captureIds
        })
        return true
      }

      const prepareRequest = {
        captures: capturesForSync.map((capture) => ({
          id: capture.id,
          hash: capture.screenshot_hash!,
          content_type: 'image/webp',
          timestamp: capture.timestamp
        }))
      }

      const prepareResponse = await this.apiClient.prepareUpload(prepareRequest)
      if (!prepareResponse.success) {
        throw this.createSyncRequestError(
          `Failed to prepare uploads: ${prepareResponse.error ?? 'Unknown error'}`,
          capturesForSync.map((capture) => capture.id),
          this.isRetryableHttpFailure(prepareResponse.statusCode, prepareResponse.errorCode)
        )
      }

      const { uploads, existing = [], duplicates } = prepareResponse.data!
      const supportsExtendedBatchFields = Object.prototype.hasOwnProperty.call(
        prepareResponse.data ?? {},
        'existing'
      )
      log.debug({ uploads: uploads.length, existing: existing.length, duplicates: duplicates.length }, 'prepareUpload response')

      if (duplicates.length > 0) {
        markBatchAsSynced(duplicates)
        this.syncedCount += duplicates.length
        if (this.currentBatch) {
          this.currentBatch.confirmed += duplicates.length
          this.emitProgress()
        }
      }

      if (uploads.length > 0) {
        await this.uploadScreenshots(capturesForSync, uploads)
      }

      let capturesWithUrls = this.buildCaptureMetadata(
        capturesForSync,
        uploads,
        existing,
        supportsExtendedBatchFields
      )
      if (capturesWithUrls.length === 0) {
        this.lastSyncTime = Date.now()
        this.clearSyncErrorState()
        this.emit('batch-complete', {
          synced: duplicates.length,
          failed: 0
        })
        return true
      }

      let batchResponse = await this.apiClient.submitBatch({
        captures: capturesWithUrls
      })

      if (
        !batchResponse.success &&
        supportsExtendedBatchFields &&
        batchResponse.statusCode === 400 &&
        batchResponse.errorCode === 'VALIDATION_ERROR'
      ) {
        log.warn('batch validation failed on extended payload, retrying with legacy-safe metadata')
        const legacyCaptures = this.buildCaptureMetadata(capturesForSync, uploads, existing, false)
        if (legacyCaptures.length > 0) {
          const legacyResponse = await this.apiClient.submitBatch({
            captures: legacyCaptures
          })
          if (legacyResponse.success) {
            capturesWithUrls = legacyCaptures
            batchResponse = legacyResponse
          } else {
            batchResponse = legacyResponse
          }
        }
      }

      if (!batchResponse.success) {
        const validationDetails = this.formatApiValidationDetails(batchResponse.errorDetails)
        throw this.createSyncRequestError(
          `Failed to confirm uploads: ${batchResponse.error ?? 'Unknown error'}${validationDetails ? ` (${validationDetails})` : ''}`,
          capturesWithUrls.map((capture) => capture.id),
          this.isRetryableHttpFailure(batchResponse.statusCode, batchResponse.errorCode)
        )
      }

      const { failed } = batchResponse.data!
      const failedIdSet = new Set(failed.map((failure) => failure.id))
      const syncedIds = capturesWithUrls
        .map((capture) => capture.id)
        .filter((id) => !failedIdSet.has(id))

      if (syncedIds.length > 0) {
        markBatchAsSynced(syncedIds)
        this.syncedCount += syncedIds.length
        if (this.currentBatch) {
          this.currentBatch.confirmed += syncedIds.length
          this.emitProgress()
        }
      }

      const retryableFailures = failed.filter((failure) => failure.retryable)
      const permanentFailures = failed.filter((failure) => !failure.retryable)

      if (retryableFailures.length > 0) {
        const retryableIds = retryableFailures.map((failure) => failure.id)
        markBatchAsPending(retryableIds)
        this.handleBatchFailure(retryableIds, `Retryable batch failures (${retryableFailures.length})`)
      }
      if (permanentFailures.length > 0) {
        markBatchAsFailed(permanentFailures.map((failure) => failure.id))
      }

      const failedCount = failed.length
      if (failedCount > 0) {
        const failureSummary = this.summarizeFailedCaptures(failed)
        this.recordSyncError(`Capture batch partially failed: ${failureSummary}`)
        this.emit('error', {
          message: this.lastError,
          captureIds: failed.map((failure) => failure.id)
        })
      } else {
        this.clearSyncErrorState()
      }

      log.info({ synced: syncedIds.length, failed: failedCount, duplicates: duplicates.length }, 'batch confirmed')

      this.lastSyncTime = Date.now()
      this.emit('batch-complete', {
        synced: syncedIds.length + duplicates.length,
        failed: failedCount
      })
    } catch (error) {
      log.error({ err: error }, 'batch processing failed')
      void trackEvent('sync_batch_failed', {
        error_type: error instanceof Error ? error.constructor.name : 'Unknown',
        retry_count: this.consecutiveFailureCount
      })
      const message = error instanceof Error ? error.message : 'Unknown error'
      this.recordSyncError(message)

      const activeCaptureIds = this.currentBatch?.captureIds ?? []
      const isAuthError = this.isAuthError(message)
      if (isAuthError) {
        if (activeCaptureIds.length > 0) {
          markBatchAsPending(activeCaptureIds)
        }
      } else if (isSyncRequestFailureError(error)) {
        if (error.captureIds.length > 0) {
          if (error.retryable) {
            markBatchAsPending(error.captureIds)
            this.handleBatchFailure(error.captureIds, message)
          } else {
            markBatchAsFailed(error.captureIds)
          }
        }
      } else if (activeCaptureIds.length > 0) {
        markBatchAsPending(activeCaptureIds)
        this.handleBatchFailure(activeCaptureIds, message)
      }

      this.emit('error', {
        message: this.lastError,
        captureIds: this.currentBatch?.captureIds
      })
    } finally {
      this.isSyncing = false
      this.currentBatch = null
      this.emitStatusChange()
    }

    return true
  }

  /**
   * Prepare captures for sync by reading screenshots and calculating hashes
   */
  private async prepareCapturesForSync(
    captures: Array<{
      id: string
      timestamp: number
      screenshot_path: string | null
      active_app: string | null
      active_url: string | null
      trigger_type: string
      mouse_position: string | null
    }>
  ): Promise<CaptureForSync[]> {
    const result: CaptureForSync[] = []

    for (const capture of captures) {
      if (!capture.screenshot_path) {
        log.warn({ captureId: capture.id }, 'capture has no screenshot path, skipping')
        continue
      }

      try {
        // Read screenshot, decrypt if needed, and calculate hash
        const rawBuffer = readFileSync(capture.screenshot_path)
        const screenshotBuffer = decryptIfNeeded(rawBuffer)
        const hash = createHash('sha256').update(screenshotBuffer).digest('hex')

        result.push({
          ...capture,
          screenshot_hash: hash
        })
      } catch (error) {
        log.error({ captureId: capture.id, err: error }, 'failed to read screenshot')
      }
    }

    return result
  }

  /**
   * Upload screenshots to S3 in parallel with concurrency limit
   */
  private async uploadScreenshots(
    captures: CaptureForSync[],
    uploads: UploadInfo[]
  ): Promise<void> {
    // Ensure uploadLimit is initialized
    if (!this.uploadLimit) {
      await this.initUploadLimit()
    }

    const uploadMap = new Map(uploads.map((u) => [u.id, u]))

    const uploadPromises = captures.map((capture) => {
      const uploadInfo = uploadMap.get(capture.id)
      if (!uploadInfo) {
        // This capture is either a duplicate or not in the upload list
        return Promise.resolve()
      }

      return this.uploadLimit!(async () => {
        try {
          if (!capture.screenshot_path) {
            throw new Error('No screenshot path')
          }

          const rawBuffer = readFileSync(capture.screenshot_path)
          // Decrypt if encrypted before uploading to S3
          const screenshotBuffer = decryptIfNeeded(rawBuffer)

          const result = await this.apiClient.uploadToS3(
            uploadInfo.upload_url,
            screenshotBuffer,
            'image/webp'
          )

          if (!result.success) {
            if (result.code === 'UPLOAD_URL_EXPIRED') {
              throw this.createSyncRequestError(
                `Upload URL expired for capture ${capture.id}`,
                captures.map((item) => item.id),
                true
              )
            }
            throw new Error(result.error)
          }

          // Update progress
          if (this.currentBatch) {
            this.currentBatch.uploaded++
            this.emitProgress()
          }
        } catch (error) {
          log.error({ captureId: capture.id, err: error }, 'failed to upload screenshot')
          throw error
        }
      })
    })

    await Promise.all(uploadPromises)
  }

  /**
   * Build capture metadata with screenshot URLs for API submission
   */
  private buildCaptureMetadata(
    captures: CaptureForSync[],
    uploads: UploadInfo[],
    existing: Array<{ id: string; screenshot_url: string }>,
    includeWorkflowLinkage: boolean
  ): CaptureMetadata[] {
    const uploadMap = new Map(uploads.map((u) => [u.id, u]))
    const existingMap = new Map(existing.map((item) => [item.id, item.screenshot_url]))
    const result: CaptureMetadata[] = []

    for (const capture of captures) {
      const uploadInfo = uploadMap.get(capture.id)
      const screenshotUrl = uploadInfo?.screenshot_url ?? existingMap.get(capture.id)
      if (!screenshotUrl || !capture.screenshot_hash) {
        continue
      }

      const activeApp = this.normalizeActiveApp(this.safeParseJson(capture.active_app))
      const mousePosition = this.normalizeMousePosition(this.safeParseJson(capture.mouse_position))
      const activeUrl = this.normalizeActiveUrl(capture.active_url)
      const workflowId = this.normalizeWorkflowId(capture.workflow_id)
      const screenDimensions = this.normalizeScreenDimensions(capture.screen_dimensions)
      const position =
        capture.position !== null &&
        capture.position !== undefined &&
        Number.isInteger(capture.position) &&
        capture.position >= 0
          ? capture.position
          : undefined
      const triggerType = this.normalizeTriggerType(capture.trigger_type)

      result.push({
        id: capture.id,
        timestamp: capture.timestamp,
        screenshot_url: screenshotUrl,
        screenshot_hash: capture.screenshot_hash,
        active_app: activeApp,
        active_url: activeUrl,
        trigger_type: triggerType,
        mouse_position: mousePosition ?? undefined,
        screen_dimensions: screenDimensions,
        workflowId: includeWorkflowLinkage ? workflowId : undefined,
        position: includeWorkflowLinkage ? position : undefined
      })
    }

    return result
  }

  private safeParseJson(value: string | null): unknown | null {
    if (!value) {
      return null
    }

    try {
      return JSON.parse(value)
    } catch {
      return null
    }
  }

  private normalizeActiveApp(value: unknown): CaptureMetadata['active_app'] | undefined {
    if (!value || typeof value !== 'object') {
      return undefined
    }

    const candidate = value as Record<string, unknown>
    if (typeof candidate.name !== 'string' || typeof candidate.window_title !== 'string') {
      return undefined
    }

    const normalizedName = candidate.name.trim()
    if (normalizedName.length === 0) {
      return undefined
    }

    const normalizedWindowTitle = candidate.window_title.length > 500
      ? candidate.window_title.slice(0, 500)
      : candidate.window_title

    let bundleId: string | null = null
    if (typeof candidate.bundle_id === 'string') {
      const trimmed = candidate.bundle_id.trim()
      bundleId = trimmed.length > 0 ? trimmed.slice(0, 255) : null
    } else if (candidate.bundle_id === null) {
      bundleId = null
    }

    return {
      bundle_id: bundleId,
      name: normalizedName.slice(0, 255),
      window_title: normalizedWindowTitle
    }
  }

  private normalizeMousePosition(value: unknown): CaptureMetadata['mouse_position'] | undefined {
    if (!value || typeof value !== 'object') {
      return undefined
    }

    const candidate = value as Record<string, unknown>
    if (typeof candidate.x !== 'number' || typeof candidate.y !== 'number') {
      return undefined
    }

    if (!Number.isFinite(candidate.x) || !Number.isFinite(candidate.y)) {
      return undefined
    }

    return {
      x: Math.max(0, Math.trunc(candidate.x)),
      y: Math.max(0, Math.trunc(candidate.y))
    }
  }

  private normalizeActiveUrl(value: string | null): string | undefined {
    if (!value) {
      return undefined
    }

    const trimmed = value.trim()
    if (trimmed.length === 0 || trimmed.length > 2000) {
      return undefined
    }

    try {
      // Keep only syntactically valid absolute URLs.
      new URL(trimmed)
      return trimmed
    } catch {
      return undefined
    }
  }

  private normalizeWorkflowId(value: string | null | undefined): string | undefined {
    if (!value) {
      return undefined
    }

    const trimmed = value.trim()
    if (!WORKFLOW_ID_PATTERN.test(trimmed)) {
      return undefined
    }

    return trimmed
  }

  private normalizeTriggerType(value: string | null): CaptureMetadata['trigger_type'] | undefined {
    if (!value) {
      return undefined
    }

    return VALID_TRIGGER_TYPES.has(value) ? value : undefined
  }

  private normalizeScreenDimensions(
    value: CaptureForSync['screen_dimensions']
  ): CaptureMetadata['screen_dimensions'] | undefined {
    if (!value) {
      return undefined
    }

    const width = Math.trunc(value.width)
    const height = Math.trunc(value.height)
    const scale = value.scale

    if (!Number.isFinite(width) || !Number.isFinite(height) || !Number.isFinite(scale)) {
      return undefined
    }
    if (width < 1 || width > 10000 || height < 1 || height > 10000 || scale < 0.1 || scale > 10) {
      return undefined
    }

    return { width, height, scale }
  }

  private createSyncRequestError(
    message: string,
    captureIds: string[],
    retryable: boolean
  ): SyncRequestFailureError {
    const error = new Error(message) as SyncRequestFailureError
    error.captureIds = captureIds
    error.retryable = retryable
    return error
  }

  private isRetryableHttpFailure(statusCode: number, errorCode?: string): boolean {
    if (statusCode === 0 || statusCode === 408 || statusCode === 429) {
      return true
    }
    if (statusCode >= 500) {
      return true
    }
    if (statusCode === 401) {
      return true
    }
    if (errorCode === 'SERVICE_UNAVAILABLE' || errorCode === 'RATE_LIMITED') {
      return true
    }
    return false
  }

  private isAuthError(message: string): boolean {
    return (
      message.includes('Token verification failed') ||
      message.includes('Not authenticated') ||
      message.includes('Authentication required')
    )
  }

  private recordSyncError(message: string): void {
    this.lastError = message
    this.lastErrorAt = Date.now()
    this.consecutiveFailureCount += 1
  }

  private clearSyncErrorState(): void {
    this.lastError = null
    this.lastErrorAt = null
    this.consecutiveFailureCount = 0
  }

  private deferSessionResultsSync(reason: string): void {
    const nextBackoff = this.sessionResultsBackoffMs > 0
      ? Math.min(this.sessionResultsBackoffMs * 2, 15 * 60 * 1000)
      : 60 * 1000
    this.sessionResultsBackoffMs = nextBackoff
    this.sessionResultsRetryAfter = Date.now() + nextBackoff
    this.recordSyncError(`Session results sync deferred: ${reason}`)
    this.emitStatusChange()
    log.warn(
      {
        reason,
        retryAfterMs: nextBackoff
      },
      'deferring session results sync'
    )
  }

  private resetSessionResultsBackoff(): void {
    this.sessionResultsBackoffMs = 0
    this.sessionResultsRetryAfter = 0
  }

  private summarizeFailedCaptures(failures: FailedCapture[]): string {
    const codeCounts = new Map<string, number>()
    for (const failure of failures) {
      codeCounts.set(failure.code, (codeCounts.get(failure.code) ?? 0) + 1)
    }
    return [...codeCounts.entries()]
      .map(([code, count]) => `${code}: ${count}`)
      .join(', ')
  }

  private formatApiValidationDetails(
    details: Array<{ field?: string; message?: string; code?: string }> | undefined
  ): string {
    if (!details || details.length === 0) {
      return ''
    }

    return details
      .slice(0, 3)
      .map((detail) => {
        const field = detail.field?.trim() ? detail.field : 'payload'
        const message = detail.message?.trim() ? detail.message : detail.code ?? 'validation error'
        return `${field}: ${message}`
      })
      .join('; ')
  }

  // ============================================================================
  // Retry Logic
  // ============================================================================

  private handleBatchFailure(captureIds: string[], error: string): void {
    const now = Date.now()

    for (const captureId of captureIds) {
      const existingRetry = this.retryQueue.get(captureId)
      const attempts = (existingRetry?.attempts || 0) + 1

      if (attempts >= this.config.maxRetries) {
        // Max retries exceeded, mark as permanently failed
        log.warn({ captureId, attempts, maxRetries: this.config.maxRetries }, 'capture exceeded max retries, marking as failed')
        markBatchAsFailed([captureId])
        this.retryQueue.delete(captureId)
      } else {
        // Calculate next retry with exponential backoff
        const delay = this.calculateBackoff(attempts)
        const nextRetry = now + delay

        this.retryQueue.set(captureId, {
          captureId,
          attempts,
          lastAttempt: now,
          nextRetry,
          error
        })

        log.debug({ captureId, attempt: attempts, maxRetries: this.config.maxRetries, delayMs: delay }, 'capture scheduled for retry')
      }
    }
  }

  /**
   * Calculate exponential backoff delay
   * Formula: min(initialDelay * 2^attempts, maxDelay)
   */
  private calculateBackoff(attempts: number): number {
    const delay = Math.min(
      this.config.initialRetryDelayMs * Math.pow(2, attempts),
      this.config.maxRetryDelayMs
    )
    // Add some jitter (±10%)
    const jitter = delay * 0.1 * (Math.random() * 2 - 1)
    return Math.floor(delay + jitter)
  }

  // ============================================================================
  // Workflow & Analysis Sync
  // ============================================================================

  /**
   * Track workflows currently being synced to prevent concurrent sync attempts
   * for the same workflow (prevents race conditions).
   */
  private workflowsInSync = new Set<string>()

  /**
   * Sync pending workflows to the cloud.
   * Called from the sync loop alongside capture sync.
   * 
   * Includes conflict detection and resolution for race conditions:
   * - 404 recovery with idempotency checks
   * - 409 conflict handling with merge strategy
   * - Counter increment idempotency via server-side versioning
   */
  async syncWorkflows(): Promise<boolean> {
    if (!this.isOnline) return false

    const pendingWorkflows = getWorkflowsForSync()

    for (const workflow of pendingWorkflows) {
      // Skip if already being synced (prevents concurrent sync for same workflow)
      if (this.workflowsInSync.has(workflow.id)) {
        log.debug({ workflowId: workflow.id }, 'skipping workflow - sync already in progress')
        continue
      }

      this.workflowsInSync.add(workflow.id)

      try {
        await this.syncSingleWorkflow(workflow)
      } catch (error) {
        log.error({ workflowId: workflow.id, err: error }, 'failed to sync workflow')
      } finally {
        this.workflowsInSync.delete(workflow.id)
      }
    }

    return pendingWorkflows.length > 0
  }

  /**
   * Sync a single workflow with conflict detection and resolution.
   */
  private async syncSingleWorkflow(workflow: ReturnType<typeof getWorkflowsForSync>[number]): Promise<void> {
    const startedAtIso = new Date(workflow.started_at).toISOString()

    // Look up the session name from task_sessions (shares same ID)
    const taskSession = getTaskSessionById(workflow.id)
    const workflowName = taskSession?.name ?? undefined

    if (workflow.status === 'recording') {
      // Workflow just created — POST to create
      const response = await this.apiClient.createWorkflow({
        id: workflow.id,
        startedAt: startedAtIso,
        name: workflowName,
      })

      if (response.success) {
        log.info({ workflowId: workflow.id }, 'workflow created')
        markWorkflowSynced(workflow.id)
      } else if (response.statusCode === 409) {
        // 409 = already exists (idempotent) - mark as synced
        log.debug({ workflowId: workflow.id }, 'workflow already exists (idempotent)')
        markWorkflowSynced(workflow.id)
      } else {
        log.warn({ workflowId: workflow.id, statusCode: response.statusCode, error: response.error }, 'workflow create not confirmed')
      }

      return
    }

    // Workflow completed/updated — PUT to update with conflict handling
    await this.updateWorkflowWithConflictResolution(workflow, startedAtIso, workflowName)
  }

  /**
   * Update a workflow with conflict detection and resolution.
   * Handles 404 (missing), 409 (conflict), and retry logic.
   */
  private async updateWorkflowWithConflictResolution(
    workflow: ReturnType<typeof getWorkflowsForSync>[number],
    startedAtIso: string,
    workflowName?: string
  ): Promise<void> {
    const updatePayload = {
      status: workflow.status,
      endedAt: workflow.ended_at ? new Date(workflow.ended_at).toISOString() : undefined,
      captureCount: workflow.capture_count,
      analysisCount: workflow.analysis_count,
      totalTokensUsed: workflow.total_tokens_used,
      summary: workflow.summary ?? undefined,
      errorMessage: workflow.error_message ?? undefined,
      name: workflowName,
      // Include the local capture_count as a version hint for idempotency
      // Server uses this to detect duplicate updates
      version: workflow.capture_count
    }
    
    let response = await this.apiClient.updateWorkflow(workflow.id, updatePayload)
    
    // Handle 404: Remote workflow doesn't exist - create it first
    if (!response.success && response.statusCode === 404) {
      log.warn({ workflowId: workflow.id }, 'workflow not found remotely, attempting recovery')
      
      const createResponse = await this.apiClient.createWorkflow({
        id: workflow.id,
        startedAt: startedAtIso,
        name: workflowName,
      })
      
      if (createResponse.success || createResponse.statusCode === 409) {
        // Now retry the update
        response = await this.apiClient.updateWorkflow(workflow.id, updatePayload)
        
        if (!response.success) {
          log.error({ workflowId: workflow.id, statusCode: response.statusCode, error: response.error }, 'workflow update failed after recovery')
        }
      } else {
        log.error({ workflowId: workflow.id, statusCode: createResponse.statusCode, error: createResponse.error }, 'workflow recovery failed')
        return
      }
    }
    
    // Handle 409: Conflict detected - fetch remote state and merge
    if (!response.success && response.statusCode === 409) {
      log.warn({ workflowId: workflow.id }, 'conflict detected for workflow, attempting merge')
      
      const mergeResult = await this.mergeWorkflowConflict(workflow)
      
      if (mergeResult) {
        log.info({ workflowId: workflow.id }, 'workflow conflict resolved')
        markWorkflowSynced(workflow.id)
      } else {
        log.error({ workflowId: workflow.id }, 'workflow conflict resolution failed')
      }
      return
    }
    
    // Success or other error
    if (response.success) {
      markWorkflowSynced(workflow.id)
    } else {
      log.warn({ workflowId: workflow.id, statusCode: response.statusCode, error: response.error }, 'workflow update not confirmed')
    }
  }

  /**
   * Merge conflicting workflow updates using last-write-wins strategy
   * with counter increment idempotency.
   * 
   * @returns true if merge succeeded, false otherwise
   */
  private async mergeWorkflowConflict(
    localWorkflow: ReturnType<typeof getWorkflowsForSync>[number]
  ): Promise<boolean> {
    try {
      // Fetch remote workflow state
      const remoteWorkflow = await this.apiClient.getWorkflow(localWorkflow.id)
      
      if (!remoteWorkflow.success || !remoteWorkflow.data) {
        log.error({ workflowId: localWorkflow.id }, 'failed to fetch remote workflow for merge')
        return false
      }
      
      const remote = remoteWorkflow.data
      
      // Determine which state is more recent
      // Use ended_at timestamp if available, otherwise fall back to status-based logic
      const localEndedAt = localWorkflow.ended_at ?? 0
      const remoteEndedAt = remote.endedAt ? new Date(remote.endedAt).getTime() : 0
      
      // If remote is newer or equal, accept remote state
      if (remoteEndedAt >= localEndedAt) {
        log.debug({ workflowId: localWorkflow.id }, 'remote workflow is newer or equal, accepting remote state')
        markWorkflowSynced(localWorkflow.id)
        return true
      }
      
      // Local is newer - push local terminal state.
      // Do not use Math.max on counters: it can fabricate values that do not
      // correspond to actual persisted captures/analyses after conflict cases.
      const taskSession = getTaskSessionById(localWorkflow.id)
      const mergedPayload = {
        status: localWorkflow.status,
        endedAt: localWorkflow.ended_at ? new Date(localWorkflow.ended_at).toISOString() : undefined,
        captureCount: localWorkflow.capture_count,
        analysisCount: localWorkflow.analysis_count,
        totalTokensUsed: localWorkflow.total_tokens_used,
        summary: localWorkflow.summary ?? remote.summary ?? undefined,
        errorMessage: localWorkflow.error_message ?? remote.errorMessage ?? undefined,
        name: taskSession?.name ?? undefined,
      }
      
      const mergeResponse = await this.apiClient.updateWorkflow(localWorkflow.id, mergedPayload)
      
      if (mergeResponse.success) {
        log.info({ workflowId: localWorkflow.id }, 'workflow merge completed')
        markWorkflowSynced(localWorkflow.id)
        return true
      }
      
      log.error({ workflowId: localWorkflow.id, statusCode: mergeResponse.statusCode }, 'workflow merge failed')
      return false
    } catch (error) {
      log.error({ workflowId: localWorkflow.id, err: error }, 'exception during workflow merge')
      return false
    }
  }

  /**
   * Sync pending analyses to the cloud in batches of up to 20.
   */
  async syncAnalyses(): Promise<boolean> {
    if (!this.isOnline) return false

    const pendingAnalyses = getAnalysesForSync()
    if (pendingAnalyses.length === 0) return false

    // Batch into groups of 20
    const batchSize = 20
    for (let i = 0; i < pendingAnalyses.length; i += batchSize) {
      const batch = pendingAnalyses.slice(i, i + batchSize)
      const payloads: AnalysisPayload[] = batch.map((a) => ({
        id: a.id,
        workflowId: a.workflow_id,
        captureId: a.capture_id,
        position: a.position,
        rawResponse: a.raw_response,
        understanding: a.understanding,
        confidence: a.confidence,
        understandingChanged: a.understanding_changed === 1,
        inputContext: JSON.parse(a.input_context),
        latencyMs: a.latency_ms,
        tokensUsed: JSON.parse(a.tokens_used),
        createdAt: new Date(a.created_at).toISOString()
      }))

      try {
        const response = await this.apiClient.submitAnalysesBatch(payloads)
        if (response.success) {
          for (const analysis of batch) {
            markAnalysisSynced(analysis.id)
          }
          log.info({ count: batch.length }, 'analyses synced')
        }
      } catch (error) {
        log.error({ err: error }, 'failed to sync analyses batch')
      }
    }

    return pendingAnalyses.length > 0
  }

  /**
   * Sync pending API usage records from local SQLite to the cloud.
   * Called automatically by the sync loop for billing/quota tracking.
   */
  async syncApiUsages(): Promise<boolean> {
    if (!this.isOnline) return false

    const pending = getApiUsagesForSync()
    if (pending.length === 0) return false

    // Batch into groups of 50
    const batchSize = 50
    for (let i = 0; i < pending.length; i += batchSize) {
      const batch = pending.slice(i, i + batchSize)
      const payloads: ApiUsagePayload[] = batch.map((u) => ({
        id: u.id,
        service: u.service,
        operation: u.operation,
        model: u.model,
        inputTokens: u.input_tokens,
        outputTokens: u.output_tokens,
        totalTokens: u.total_tokens,
        costCents: u.cost_cents,
        workflowId: u.workflow_id,
        captureCount: u.capture_count,
        success: u.success === 1,
        errorMessage: u.error_message,
        latencyMs: u.latency_ms,
        createdAt: new Date(u.created_at).toISOString(),
      }))

      try {
        const response = await this.apiClient.submitApiUsagesBatch(payloads)
        if (response.success) {
          markApiUsagesSynced(batch.map((u) => u.id))
          log.info({ count: batch.length }, 'API usage records synced')
        }
      } catch (error) {
        log.error({ err: error }, 'failed to sync API usages batch')
      }
    }

    return pending.length > 0
  }

  /**
   * Sync pending session results (tasks, executions, steps, platforms) from local SQLite.
   * Called automatically by the sync loop to upload Prompt B data.
   */
  async syncPendingSessionResults(): Promise<boolean> {
    if (!this.isOnline) return false
    if (this.sessionResultsRetryAfter > Date.now()) {
      return false
    }

    const pending = getSessionResultsForSync()
    if (!pending) return false

    const syncableSteps = pending.steps.filter((s) => s.capture_id != null)
    const invalidStepIds = pending.steps.filter((s) => s.capture_id == null).map((s) => s.id)
    if (invalidStepIds.length > 0) {
      markSessionResultStepsFailed(invalidStepIds)
      log.error(
        { invalidStepCount: invalidStepIds.length },
        'marking task steps as failed because capture_id is missing'
      )
    }

    // Transform all pending data to API format
    const allTasks = pending.tasks.map((t) => ({
      id: t.id,
      name: t.name,
      description: t.description,
      confidence: t.confidence,
      occurrenceCount: t.occurrence_count,
      firstSeenAt: new Date(t.first_seen_at).toISOString(),
      lastSeenAt: new Date(t.last_seen_at).toISOString(),
    }))
    const allExecutions = pending.taskExecutions.map((e) => ({
      id: e.id,
      taskId: e.task_id,
      workflowId: e.workflow_id,
      startPosition: e.start_position,
      endPosition: e.end_position,
      startedAt: new Date(e.started_at).toISOString(),
      endedAt: new Date(e.ended_at).toISOString(),
      context: JSON.parse(e.context || '{}')
    }))
    const allSteps = syncableSteps.map((s) => ({
      id: s.id,
      taskExecutionId: s.task_execution_id,
      captureId: s.capture_id!,
      position: s.position,
      description: s.description
    }))
    const allPlatforms = pending.platforms.map((p) => ({
      id: p.id,
      name: p.name,
      type: (['app', 'website', 'both'].includes(p.type) ? p.type : 'app') as 'app' | 'website' | 'both',
      identifiers: JSON.parse(p.identifiers || '{}'),
      knowledge: p.knowledge,
      firstSeenAt: new Date(p.first_seen_at).toISOString(),
      lastSeenAt: new Date(p.last_seen_at).toISOString(),
      workflowCount: p.workflow_count
    }))
    const allTaskPlatforms = pending.taskPlatforms.map((tp) => ({
      taskId: tp.task_id,
      platformId: tp.platform_id
    }))
    const allExecutionPlatforms = pending.executionPlatforms.map((ep) => ({
      taskExecutionId: ep.task_execution_id,
      platformId: ep.platform_id
    }))

    if (
      allTasks.length === 0 &&
      allExecutions.length === 0 &&
      allSteps.length === 0 &&
      allPlatforms.length === 0
    ) {
      return false
    }

    // Backend limits: tasks 50, platforms 50, executions 100, steps 500
    const BATCH_TASKS = 50
    const BATCH_PLATFORMS = 50
    const BATCH_EXECUTIONS = 100
    const BATCH_STEPS = 500

    // Calculate how many batches we need (driven by the largest overflowing array)
    const batchCount = Math.max(
      1,
      Math.ceil(allTasks.length / BATCH_TASKS),
      Math.ceil(allPlatforms.length / BATCH_PLATFORMS),
      Math.ceil(allExecutions.length / BATCH_EXECUTIONS),
      Math.ceil(allSteps.length / BATCH_STEPS)
    )

    for (let b = 0; b < batchCount; b++) {
      const batchTasks = allTasks.slice(b * BATCH_TASKS, (b + 1) * BATCH_TASKS)
      const batchPlatforms = allPlatforms.slice(b * BATCH_PLATFORMS, (b + 1) * BATCH_PLATFORMS)
      const batchExecutions = allExecutions.slice(b * BATCH_EXECUTIONS, (b + 1) * BATCH_EXECUTIONS)
      const batchSteps = allSteps.slice(b * BATCH_STEPS, (b + 1) * BATCH_STEPS)

      // Filter join tables to only include entries for this batch's IDs
      const batchTaskIds = new Set(batchTasks.map((t) => t.id))
      const batchExecutionIds = new Set(batchExecutions.map((e) => e.id))
      const batchPlatformIds = new Set(batchPlatforms.map((p) => p.id))

      const batchTaskPlatforms = allTaskPlatforms.filter(
        (tp) => batchTaskIds.has(tp.taskId) && batchPlatformIds.has(tp.platformId)
      )
      const batchExecutionPlatforms = allExecutionPlatforms.filter(
        (ep) => batchExecutionIds.has(ep.taskExecutionId) && batchPlatformIds.has(ep.platformId)
      )

      const payload: SessionResultsPayload = {
        tasks: batchTasks,
        taskExecutions: batchExecutions,
        steps: batchSteps,
        platforms: batchPlatforms,
        taskPlatforms: batchTaskPlatforms,
        executionPlatforms: batchExecutionPlatforms,
      }

      // Skip empty batches (can happen when arrays have different lengths)
      if (
        payload.tasks.length === 0 &&
        payload.taskExecutions.length === 0 &&
        payload.steps.length === 0 &&
        payload.platforms.length === 0
      ) {
        continue
      }

      try {
        const response = await this.apiClient.submitSessionResults(payload)
        if (response.success) {
          this.resetSessionResultsBackoff()
          markSessionResultsSynced(
            batchTasks.map((t) => t.id),
            batchExecutions.map((e) => e.id),
            batchSteps.map((s) => s.id),
            batchPlatforms.map((p) => p.id)
          )
          log.info({
            batch: b + 1,
            totalBatches: batchCount,
            tasks: batchTasks.length,
            executions: batchExecutions.length,
            steps: batchSteps.length,
            platforms: batchPlatforms.length,
          }, 'session results batch synced')
        } else {
          log.error({ error: response.error, details: response.errorDetails, batch: b + 1 }, 'failed to sync session results batch')
          if (!this.isRetryableHttpFailure(response.statusCode, response.errorCode)) {
            this.deferSessionResultsSync(
              `non-retryable ${response.statusCode} (${response.errorCode ?? 'unknown'})`
            )
          } else {
            this.deferSessionResultsSync(
              `retryable ${response.statusCode} (${response.errorCode ?? 'unknown'})`
            )
          }
          return true // Stop sending further batches on failure
        }
      } catch (error) {
        log.error({ err: error, batch: b + 1 }, 'failed to sync session results batch')
        this.deferSessionResultsSync(error instanceof Error ? error.message : 'Unknown error')
        return true // Stop sending further batches on failure
      }
    }

    return true
  }

  /**
   * Upload session results (tasks, executions, steps, platforms).
   * Called after Prompt B completes at session end.
   */
  async syncSessionResults(results: SessionResultsPayload): Promise<boolean> {
    try {
      const response = await this.apiClient.submitSessionResults(results)
      if (response.success) {
        log.info('session results synced successfully')
        return true
      }
      log.error({ error: response.error }, 'failed to sync session results')
      return false
    } catch (error) {
      log.error({ err: error }, 'failed to sync session results')
      return false
    }
  }

  /**
   * Poll for pending cloud questions created by MCP agents (nimbus_ask_user).
   * Fetches from GET /questions/pending, inserts new ones into local SQLite,
   * and notifies the renderer so the user can see and answer them.
   */
  async syncCloudQuestions(): Promise<void> {
    if (!this.isOnline) return

    try {
      const response = await this.apiClient.getPendingCloudQuestions()
      if (!response.success || !response.data) return

      const { questions } = response.data
      if (questions.length === 0) return

      // Extract user ID from JWT access token (sub claim)
      const accessToken = await getAccessToken()
      let userId = 'unknown'
      if (accessToken) {
        try {
          const payload = JSON.parse(
            Buffer.from(accessToken.split('.')[1], 'base64').toString()
          )
          userId = payload.sub || 'unknown'
        } catch {
          // If token parse fails, still ingest with fallback userId
        }
      }

      let ingested = 0
      for (const q of questions) {
        const isNew = ingestCloudQuestion({
          id: q.id,
          userId,
          questionText: q.questionText,
          suggestedAnswers: q.suggestedAnswers,
          createdAt: q.createdAt,
          expiresAt: q.expiresAt,
        })
        if (isNew) ingested++
      }

      if (ingested > 0) {
        log.info({ ingested, total: questions.length }, 'cloud questions synced down')
      }
    } catch (error) {
      // Non-critical — just log and continue
      log.warn({ err: error }, 'failed to poll cloud questions')
    }
  }

  /**
   * Upload pending agent notes and propagate local deletes to cloud.
   * Called from uploadTick().
   */
  async syncAgentNotesUpload(): Promise<boolean> {
    if (!this.isOnline) return false

    let hadWork = false

    // Phase 1: Upload pending local notes (concurrent)
    try {
      const pending = getPendingAgentNotes()
      if (pending.length > 0) {
        hadWork = true
        const results = await Promise.allSettled(
          pending.map(async (note) => {
            const response = await this.apiClient.createTaskNote(note.task_id, note.id, note.content)
            if (response.success) {
              markAgentNoteSynced(note.id)
              return true
            } else if (response.statusCode && response.statusCode >= 400 && response.statusCode < 500) {
              // Permanent client error (409 limit, 404 task gone) — stop retrying
              markAgentNoteSynced(note.id)
              log.warn({ statusCode: response.statusCode, noteId: note.id }, 'agent note upload permanently failed')
            }
            return false
          })
        )
        const uploaded = results.filter((r) => r.status === 'fulfilled' && r.value).length
        if (uploaded > 0) {
          log.info({ uploaded, total: pending.length }, 'agent notes synced to cloud')
        }
      }
    } catch (error) {
      log.warn({ err: error }, 'failed to upload agent notes')
    }

    // Phase 2: Propagate local deletes to cloud (concurrent)
    try {
      const pendingDeletes = getPendingDeleteAgentNotes()
      if (pendingDeletes.length > 0) {
        hadWork = true
        await Promise.allSettled(
          pendingDeletes.map(async (note) => {
            const response = await this.apiClient.deleteTaskNote(note.task_id, note.id)
            if (response.success || response.statusCode === 404) {
              hardDeleteAgentNote(note.id)
            } else {
              log.warn({ statusCode: response.statusCode, noteId: note.id }, 'failed to delete agent note from cloud')
            }
          })
        )
      }
    } catch (error) {
      log.warn({ err: error }, 'failed to process agent note deletes')
    }

    return hadWork
  }

  /**
   * Download cloud agent notes (throttled to every 60s).
   * Called from cloudPollTick().
   */
  async syncAgentNotesDownload(): Promise<void> {
    if (!this.isOnline) return

    const now = Date.now()
    if (now - this.lastAgentNoteSyncAt < 60_000) return
    this.lastAgentNoteSyncAt = now

    // Get IDs of notes pending local delete so we skip them during download
    const pendingDeletes = getPendingDeleteAgentNotes()
    const pendingDeleteIds = new Set(pendingDeletes.map((n) => n.id))

    try {
      const response = await this.apiClient.getAgentNotes()
      if (response.success && response.data?.notes) {
        let ingested = 0
        for (const note of response.data.notes) {
          if (pendingDeleteIds.has(note.id)) continue
          upsertLocalAgentNote({
            id: note.id,
            task_id: note.task_id,
            content: note.content,
            source: note.source,
            created_at: new Date(note.created_at).getTime(),
            sync_status: 'synced',
          })
          ingested++
        }
        if (ingested > 0) {
          log.info({ ingested }, 'cloud agent notes synced down')
        }
      }
    } catch (error) {
      log.warn({ err: error }, 'failed to download agent notes')
    }
  }

  /**
   * Upload a question to the cloud (immediate priority).
   */
  async syncQuestion(question: QuestionPayload): Promise<boolean> {
    try {
      const response = await this.apiClient.submitQuestion(question)
      return response.success
    } catch (error) {
      log.error({ err: error }, 'failed to sync question')
      return false
    }
  }

  /**
   * Upload a question update (answer/dismiss) to the cloud (immediate priority).
   */
  async syncQuestionUpdate(id: string, update: QuestionUpdatePayload): Promise<boolean> {
    try {
      const response = await this.apiClient.updateQuestion(id, update)
      return response.success
    } catch (error) {
      log.error({ err: error }, 'failed to sync question update')
      return false
    }
  }

  /**
   * Requeue failed captures from database
   */
  private requeueFailed(): void {
    const requeued = requeueFailedCaptures(this.config.maxRetries)
    if (requeued > 0) {
      log.info({ count: requeued }, 'requeued failed captures for retry')
    }
  }

  private requeueInFlight(): void {
    const requeued = requeueInFlightCaptures()
    if (requeued > 0) {
      log.info({ count: requeued }, 'requeued in-flight captures back to pending')
    }
  }

  // ============================================================================
  // Status
  // ============================================================================

  /**
   * Get current sync status
   */
  getStatus(): SyncStatus {
    const pendingCount = getCapturesCount('pending')
    const syncingCount = getCapturesCount('syncing')
    const failedCount = getCapturesCount('failed')

    let state: SyncState = 'idle'
    if (!this.isOnline) {
      state = 'paused'
    } else if (this.isSyncing) {
      state = 'syncing'
    } else if (syncingCount > 0) {
      state = 'syncing'
    } else if (this.lastError) {
      state = 'error'
    }

    return {
      isOnline: this.isOnline,
      state,
      connectionType: this.connectionType,
      pendingCount,
      syncingCount,
      failedCount,
      syncedCount: this.syncedCount,
      lastSyncTime: this.lastSyncTime,
      currentBatch: this.currentBatch,
      error: this.lastError,
      lastErrorAt: this.lastErrorAt,
      consecutiveFailureCount: this.consecutiveFailureCount
    }
  }

  /**
   * Get time since last sync in a human-readable format
   */
  getTimeSinceSync(): string | null {
    if (!this.lastSyncTime) {
      return null
    }

    const diff = Date.now() - this.lastSyncTime
    const seconds = Math.floor(diff / 1000)
    const minutes = Math.floor(seconds / 60)
    const hours = Math.floor(minutes / 60)

    if (seconds < 60) {
      return 'just now'
    } else if (minutes < 60) {
      return `${minutes} minute${minutes === 1 ? '' : 's'} ago`
    } else if (hours < 24) {
      return `${hours} hour${hours === 1 ? '' : 's'} ago`
    } else {
      return 'more than a day ago'
    }
  }

  // ============================================================================
  // Event Emission
  // ============================================================================

  private emitStatusChange(): void {
    this.emit('status-change', this.getStatus())
  }

  private emitProgress(): void {
    if (this.currentBatch) {
      this.emit('progress', this.currentBatch)
    }
  }

  // ============================================================================
  // Configuration
  // ============================================================================

  /**
   * Update sync configuration
   */
  async updateConfig(config: Partial<SyncConfig>): Promise<void> {
    this.config = { ...this.config, ...config }

    if (config.apiBaseUrl) {
      this.apiClient.setBaseUrl(config.apiBaseUrl)
    }

    if (config.concurrentUploads) {
      const pLimit = await getPLimit()
      this.uploadLimit = pLimit(config.concurrentUploads)
    }

    // Restart upload loop if interval changed
    if (config.syncIntervalMs && this.uploadInterval) {
      this.rescheduleUploadLoop(config.syncIntervalMs)
    }
  }

  /**
   * Get current configuration
   */
  getConfig(): SyncConfig {
    return { ...this.config }
  }

  /**
   * Force an immediate sync attempt
   */
  async forceSync(): Promise<void> {
    if (!this.isOnline) {
      throw new Error('Cannot sync while offline')
    }

    const authenticated = await isAuthenticated()
    if (!authenticated) {
      throw new Error('Not authenticated')
    }

    await this.processBatch()
  }
}

// ============================================================================
// Singleton Instance
// ============================================================================

let syncServiceInstance: SyncService | null = null

export function getSyncService(): SyncService {
  if (!syncServiceInstance) {
    syncServiceInstance = new SyncService()
  }
  return syncServiceInstance
}

export function initSyncService(config?: Partial<SyncConfig>): SyncService {
  if (syncServiceInstance) {
    // Fire-and-forget the async stop — this path is rare (re-init).
    // The critical shutdown path uses shutdownSyncService() which properly awaits.
    void syncServiceInstance.stop()
  }
  syncServiceInstance = new SyncService(config)
  return syncServiceInstance
}

export async function shutdownSyncService(): Promise<void> {
  if (syncServiceInstance) {
    await syncServiceInstance.stop()
    syncServiceInstance = null
  }
}
