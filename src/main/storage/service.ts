/**
 * Storage Service
 *
 * High-level service that coordinates database, filesystem, and compression
 * modules. Provides a unified API for all storage operations.
 */

import { generateUUID } from '../lib/uuid'
import { PerfTimer } from '../lib/perf'
import { randomUUID } from 'node:crypto'
import { BrowserWindow } from 'electron'
import * as database from './database'
import * as filesystem from './filesystem'
import * as compression from './compression'
import { compressInWorker, shutdownPool } from './compression-pool'
import { calculateFrameHash, getScreenDimensions } from '../capture/screen-capture'
import type {
  LocalCapture,
  LocalCaptureInput,
  StorageMetrics,
  QueuePriority,
  CaptureQueryOptions,
  LocalSettings,
  SyncStatus,
  LocalWorkflowSession,
  WorkflowSessionSummary,
  LocalWorkflow,
  LocalWorkflowInput,
  WorkflowUpdate,
  LocalAnalysis,
  LocalAnalysisInput,
  LocalQuestion,
  LocalQuestionInput
} from './types'
import type { TriggerType } from '../../types/database'
import { sessionManager } from '../ai/session'
import { getSessionAIOrchestrator } from '../ai/session-ai-orchestrator'
import type { CaptureReference } from '../../shared/types'

// ============================================================================
// Service State
// ============================================================================

let isInitialized = false
let backupInterval: ReturnType<typeof setInterval> | null = null
let cleanupInterval: ReturnType<typeof setInterval> | null = null

export interface WorkflowDeletionResult {
  deletedCount: number
  deletedWorkflows: number
  deletedTaskSessions: number
  deletedCaptures: number
  deletedAnalyses: number
  deletedQuestions: number
  deletedTaskExecutions: number
  deletedSteps: number
  deletedApiUsages: number
  deletedScreenshotFiles: number
  failedScreenshotPaths: string[]
}

// ============================================================================
// Initialization
// ============================================================================

/**
 * Initialize the storage system
 */
export function initStorage(): void {
  if (isInitialized) {
    console.log('[StorageService] Already initialized')
    return
  }

  // Initialize database
  database.initDatabase()

  // Start background tasks
  startBackgroundTasks()

  isInitialized = true
  console.log('[StorageService] Initialized')
}

/**
 * Shutdown the storage system gracefully
 */
export async function shutdownStorage(): Promise<void> {
  if (!isInitialized) {
    return
  }

  // Stop background tasks
  stopBackgroundTasks()

  // Shut down compression worker pool
  await shutdownPool().catch(() => {})

  // Close database
  database.closeDatabase()

  isInitialized = false
  console.log('[StorageService] Shutdown complete')
}

// ============================================================================
// Background Tasks
// ============================================================================

function startBackgroundTasks(): void {
  // Check for backup every hour
  backupInterval = setInterval(
    () => {
      if (database.shouldBackup()) {
        database.backupDatabase()
      }
    },
    60 * 60 * 1000
  ) // 1 hour

  // Check for cleanup every 6 hours
  cleanupInterval = setInterval(
    () => {
      performAutoCleanup()
      checkExpiringCaptures()
    },
    6 * 60 * 60 * 1000
  ) // 6 hours

  // Initial backup check
  if (database.shouldBackup()) {
    database.backupDatabase()
  }
}

function stopBackgroundTasks(): void {
  if (backupInterval) {
    clearInterval(backupInterval)
    backupInterval = null
  }

  if (cleanupInterval) {
    clearInterval(cleanupInterval)
    cleanupInterval = null
  }
}

/**
 * Check for captures approaching the retention cutoff and notify the renderer.
 * Only sends a notification once per 24h to avoid spamming every 6-hour cycle.
 */
function checkExpiringCaptures(): void {
  try {
    const settings = database.getLocalSettings()
    if (!settings.auto_cleanup_enabled) return

    // Check if we already sent a notification recently (within 24h)
    const lastNotification = database.getSetting('last_retention_notification_at')
    if (lastNotification) {
      const lastMs = parseInt(lastNotification, 10)
      const hoursSince = (Date.now() - lastMs) / (1000 * 60 * 60)
      if (hoursSince < 24) return
    }

    const expiringCaptures = database.getExpiringCaptures(settings.cleanup_after_days, 10)
    if (expiringCaptures.length === 0) return

    // Compute the date range
    const timestamps = expiringCaptures.map((c) => c.retention_renewed_at ?? c.timestamp)
    const oldestDate = Math.min(...timestamps)
    const newestDate = Math.max(...timestamps)

    // Send IPC event to renderer
    const windows = BrowserWindow.getAllWindows()
    for (const win of windows) {
      if (!win.isDestroyed()) {
        win.webContents.send('retention:expiring-soon', {
          count: expiringCaptures.length,
          oldestDate,
          newestDate,
          captureIds: expiringCaptures.map((c) => c.id)
        })
      }
    }

    // Mark notification as sent
    database.setSetting('last_retention_notification_at', String(Date.now()))

    console.log(
      `[StorageService] Sent retention expiry notification: ${expiringCaptures.length} captures expiring soon`
    )
  } catch (error) {
    console.error('[StorageService] Failed to check expiring captures:', error)
  }
}

// ============================================================================
// Capture Operations
// ============================================================================

export interface SaveCaptureInput {
  timestamp: number
  screenshotBuffer: Buffer
  activeApp?: {
    bundle_id: string | null
    name: string
    window_title: string
  }
  activeUrl?: string
  triggerType: TriggerType
  mousePosition?: { x: number; y: number }
  priority?: QueuePriority
  taskSessionId?: string | null
}

/**
 * Save a new capture with compressed screenshot.
 * Position is assigned atomically at the database level to prevent race conditions.
 */
export async function saveCapture(input: SaveCaptureInput): Promise<LocalCapture> {
  const timer = PerfTimer.start('storage.saveCapture')
  const id = await generateUUID()

  // Get the active workflow from session manager for position assignment
  const activeWorkflow = sessionManager.getState()
  let workflowId = activeWorkflow?.id ?? input.taskSessionId ?? null

  // CRITICAL FIX: Verify workflow exists in DB before saving capture
  // Prevents FOREIGN KEY constraint failures
  if (workflowId) {
    const workflow = database.getWorkflow(workflowId)
    if (!workflow) {
      console.error(`[StorageService] Workflow ${workflowId} not found in DB. Cannot link capture to non-existent workflow.`)
      // Save capture without workflow link rather than fail completely
      workflowId = null
    }
  }
  timer.mark('setup')

  // Compress the screenshot (off main thread via worker pool)
  const { buffer: compressedBuffer } = await compressInWorker(
    input.screenshotBuffer
  )
  timer.mark('compression')

  // Save screenshot to filesystem
  const screenshotPath = await filesystem.saveScreenshot(input.timestamp, compressedBuffer)
  timer.mark('fsWrite')

  // Get real screen dimensions and hash for AI processing
  const screenDimensions = getScreenDimensions()
  const screenshotHash = calculateFrameHash(compressedBuffer)

  // Save capture metadata to database with atomic position assignment
  const captureInput: LocalCaptureInput = {
    id,
    timestamp: input.timestamp,
    screenshot_path: screenshotPath,
    active_app: input.activeApp,
    active_url: input.activeUrl,
    trigger_type: input.triggerType,
    mouse_position: input.mousePosition,
    task_session_id: input.taskSessionId ?? null,
    workflow_id: workflowId,
    // Position will be assigned atomically by saveCaptureWithRetry if workflowId is set
    position: undefined
  }

  // Use saveCaptureWithRetry for atomic position assignment with retry logic
  const capture = await database.saveCaptureWithRetry(captureInput, 3)
  timer.mark('dbWrite')

  // Add to sync queue
  database.addToSyncQueue(id, input.priority ?? 'standard')
  timer.mark('syncQueue')

  // Add capture to session manager for AI processing
  // This is critical - it ensures the AI service knows about the capture
  if (activeWorkflow?.status === 'recording') {
    const captureRef: CaptureReference = {
      id: capture.id,
      position: capture.position ?? 0,
      timestamp: capture.timestamp,
      screenshotPath: screenshotPath,
      activeApp: {
        bundleId: input.activeApp?.bundle_id ?? '',
        name: input.activeApp?.name ?? 'Unknown',
        windowTitle: input.activeApp?.window_title ?? ''
      },
      activeUrl: input.activeUrl,
      triggerType: input.triggerType,
      mousePosition: input.mousePosition,
      keyboardModifiers: [],
      screenDimensions: screenDimensions,
      screenshotHash: screenshotHash
    }
    sessionManager.addCapture(captureRef)
    getSessionAIOrchestrator().onCapturePersisted(captureRef)
  }

  timer.end()
  console.log('[StorageService] Capture saved:', id, 'position:', capture.position, 'workflow:', workflowId, 'hash:', screenshotHash, 'dimensions:', screenDimensions)
  return capture
}

/**
 * Save a capture synchronously (for use in event handlers).
 * Position is assigned atomically at the database level to prevent race conditions.
 */
export function saveCaptureSync(input: SaveCaptureInput): LocalCapture {
  const id = randomUUID()

  // Get the active workflow from session manager for position assignment
  const activeWorkflow = sessionManager.getState()
  let workflowId = activeWorkflow?.id ?? input.taskSessionId ?? null

  // CRITICAL FIX: Verify workflow exists in DB before saving capture
  // Prevents FOREIGN KEY constraint failures
  if (workflowId) {
    const workflow = database.getWorkflow(workflowId)
    if (!workflow) {
      console.error(`[StorageService] Workflow ${workflowId} not found in DB. Cannot link capture to non-existent workflow.`)
      // Save capture without workflow link rather than fail completely
      workflowId = null
    }
  }

  // Note: Sharp compression is async, so we'll need to handle this differently
  // For sync operations, we save the original and queue compression
  // For now, we'll save uncompressed and let the sync process handle compression
  const screenshotPath = filesystem.saveScreenshotSync(input.timestamp, input.screenshotBuffer)

  // Get real screen dimensions and hash for AI processing
  const screenDimensions = getScreenDimensions()
  const screenshotHash = calculateFrameHash(input.screenshotBuffer)

  const captureInput: LocalCaptureInput = {
    id,
    timestamp: input.timestamp,
    screenshot_path: screenshotPath,
    active_app: input.activeApp,
    active_url: input.activeUrl,
    trigger_type: input.triggerType,
    mouse_position: input.mousePosition,
    task_session_id: input.taskSessionId ?? null,
    workflow_id: workflowId,
    // Position will be assigned atomically by saveCaptureWithRetry if workflowId is set
    position: undefined
  }

  // Use saveCapture for atomic position assignment (sync version - no retry)
  const capture = database.saveCapture(captureInput)
  database.addToSyncQueue(id, input.priority ?? 'standard')

  // Add capture to session manager for AI processing
  if (activeWorkflow?.status === 'recording') {
    const captureRef: CaptureReference = {
      id: capture.id,
      position: capture.position ?? 0,
      timestamp: capture.timestamp,
      screenshotPath: screenshotPath,
      activeApp: {
        bundleId: input.activeApp?.bundle_id ?? '',
        name: input.activeApp?.name ?? 'Unknown',
        windowTitle: input.activeApp?.window_title ?? ''
      },
      activeUrl: input.activeUrl,
      triggerType: input.triggerType,
      mousePosition: input.mousePosition,
      keyboardModifiers: [],
      screenDimensions: screenDimensions,
      screenshotHash: screenshotHash
    }
    sessionManager.addCapture(captureRef)
    getSessionAIOrchestrator().onCapturePersisted(captureRef)
  }

  console.log('[StorageService] Capture saved (sync):', id, 'position:', capture.position, 'workflow:', workflowId, 'hash:', screenshotHash, 'dimensions:', screenDimensions)
  return capture
}

/**
 * Get captures with optional filters
 */
export function getCaptures(options: CaptureQueryOptions = {}): LocalCapture[] {
  return database.getCaptures(options)
}

export function getCapturesCount(options: CaptureQueryOptions | SyncStatus = {}): number {
  return database.getCapturesCount(options)
}

// ============================================================================
// Task Session Operations
// ============================================================================

export function createWorkflowSession(name: string): LocalWorkflowSession {
  return database.createTaskSession(name)
}

export function createTaskSession(name: string): LocalWorkflowSession {
  return createWorkflowSession(name)
}

export function endWorkflowSession(id: string): LocalWorkflowSession | null {
  return database.endTaskSession(id)
}

export function endTaskSession(id: string): LocalWorkflowSession | null {
  return endWorkflowSession(id)
}

export function renameWorkflowSession(id: string, name: string): WorkflowSessionSummary | null {
  database.updateTaskSessionName(id, name)
  return getWorkflowSessionSummaryById(id)
}

export function deleteWorkflowSession(id: string): boolean {
  const result = deleteWorkflowData(id)
  return result.deletedCount > 0
}

export function deleteTaskSession(id: string): boolean {
  return deleteWorkflowSession(id)
}

export function deleteAllWorkflowSessions(): number {
  const existingSessionCount = listWorkflowSessions().length
  deleteAllWorkflowData()
  return existingSessionCount
}

export function deleteAllTaskSessions(): number {
  return deleteAllWorkflowSessions()
}

export function getActiveWorkflowSession(): LocalWorkflowSession | null {
  return database.getActiveTaskSession()
}

export function getActiveTaskSession(): LocalWorkflowSession | null {
  return getActiveWorkflowSession()
}

export function listWorkflowSessions(): WorkflowSessionSummary[] {
  const taskSessionResults = database.listTaskSessions()
  const workflowResults = database.listAllWorkflows()
  const workflowById = new Map(workflowResults.map((workflow) => [workflow.id, workflow]))

  const seenIds = new Set(taskSessionResults.map((session) => session.id))
  const workflowFallbackRows: WorkflowSessionSummary[] = workflowResults
    .filter((workflow) => !seenIds.has(workflow.id))
    .map((workflow) => ({
      id: workflow.id,
      name: `Workflow ${new Date(workflow.started_at).toLocaleTimeString()}`,
      started_at: workflow.started_at,
      ended_at: workflow.ended_at,
      created_at: workflow.created_at,
      capture_count: workflow.capture_count,
      analysis_count: workflow.analysis_count,
      status: workflow.status,
      ai_summary: workflow.summary
    }))

  const enrichedTaskSessions = taskSessionResults.map((session) => {
    const workflow = workflowById.get(session.id)
    return {
      ...session,
      analysis_count: workflow?.analysis_count ?? 0,
      status: workflow?.status ?? (session.ended_at ? 'completed' : 'recording'),
      ai_summary: workflow?.summary ?? null
    }
  })

  return [...enrichedTaskSessions, ...workflowFallbackRows].sort(
    (a, b) => b.started_at - a.started_at
  )
}

export function listTaskSessions(): WorkflowSessionSummary[] {
  return listWorkflowSessions()
}

export function getWorkflowSessionSummaryById(id: string): WorkflowSessionSummary | null {
  const list = listWorkflowSessions()
  return list.find((session) => session.id === id) ?? null
}

export function getTaskSessionSummaryById(id: string): WorkflowSessionSummary | null {
  return getWorkflowSessionSummaryById(id)
}

// ============================================================================
// Workflow Operations
// ============================================================================

export function createWorkflow(input: LocalWorkflowInput): LocalWorkflow {
  return database.createWorkflow(input)
}

export function getWorkflow(id: string): LocalWorkflow | null {
  return database.getWorkflow(id)
}

export function updateWorkflow(id: string, updates: WorkflowUpdate): LocalWorkflow | null {
  return database.updateWorkflow(id, updates)
}

export function getActiveWorkflow(): LocalWorkflow | null {
  return database.getActiveWorkflow()
}

export function listAllWorkflows(): LocalWorkflow[] {
  return database.listAllWorkflows()
}

export function deleteWorkflow(id: string): boolean {
  const result = deleteWorkflowData(id)
  return result.deletedCount > 0
}

export function deleteAllWorkflows(): number {
  return deleteAllWorkflowData().deletedWorkflows
}

export function deleteWorkflowData(identifier: string): WorkflowDeletionResult {
  const result = database.deleteWorkflowGraphByIdentifier(identifier)
  let deletedScreenshotFiles = 0
  const failedScreenshotPaths: string[] = []

  for (const rawScreenshotPath of result.screenshotPaths) {
    const normalizedScreenshotPath = filesystem.normalizeManagedScreenshotPath(rawScreenshotPath)
    if (!normalizedScreenshotPath) {
      failedScreenshotPaths.push(rawScreenshotPath)
      continue
    }

    try {
      if (filesystem.deleteScreenshotSync(normalizedScreenshotPath)) {
        deletedScreenshotFiles++
      } else {
        failedScreenshotPaths.push(normalizedScreenshotPath)
      }
    } catch (error) {
      console.error(
        `[StorageService] Failed to delete screenshot "${normalizedScreenshotPath}" for workflow identifier ${identifier}:`,
        error
      )
      failedScreenshotPaths.push(normalizedScreenshotPath)
    }
  }

  if (failedScreenshotPaths.length > 0) {
    console.warn(
      `[StorageService] ${failedScreenshotPaths.length} screenshot(s) failed to delete for workflow identifier ${identifier}`
    )
  }

  return {
    deletedCount:
      result.deletedWorkflows +
      result.deletedTaskSessions +
      result.deletedCaptures +
      result.deletedAnalyses +
      result.deletedQuestions +
      result.deletedTaskExecutions +
      result.deletedSteps +
      result.deletedApiUsages,
    deletedWorkflows: result.deletedWorkflows,
    deletedTaskSessions: result.deletedTaskSessions,
    deletedCaptures: result.deletedCaptures,
    deletedAnalyses: result.deletedAnalyses,
    deletedQuestions: result.deletedQuestions,
    deletedTaskExecutions: result.deletedTaskExecutions,
    deletedSteps: result.deletedSteps,
    deletedApiUsages: result.deletedApiUsages,
    deletedScreenshotFiles,
    failedScreenshotPaths
  }
}

export function deleteAllWorkflowData(): WorkflowDeletionResult {
  const result = database.deleteAllWorkflowGraphs()
  let deletedScreenshotFiles = 0
  const failedScreenshotPaths: string[] = []

  for (const rawScreenshotPath of result.screenshotPaths) {
    const normalizedScreenshotPath = filesystem.normalizeManagedScreenshotPath(rawScreenshotPath)
    if (!normalizedScreenshotPath) {
      failedScreenshotPaths.push(rawScreenshotPath)
      continue
    }

    try {
      if (filesystem.deleteScreenshotSync(normalizedScreenshotPath)) {
        deletedScreenshotFiles++
      } else {
        failedScreenshotPaths.push(normalizedScreenshotPath)
      }
    } catch (error) {
      console.error(
        `[StorageService] Failed to delete screenshot "${normalizedScreenshotPath}" during bulk workflow cleanup:`,
        error
      )
      failedScreenshotPaths.push(normalizedScreenshotPath)
    }
  }

  if (failedScreenshotPaths.length > 0) {
    console.warn(
      `[StorageService] ${failedScreenshotPaths.length} screenshot(s) failed to delete during bulk workflow cleanup`
    )
  }

  return {
    deletedCount:
      result.deletedWorkflows +
      result.deletedTaskSessions +
      result.deletedCaptures +
      result.deletedAnalyses +
      result.deletedQuestions +
      result.deletedTaskExecutions +
      result.deletedSteps +
      result.deletedApiUsages,
    deletedWorkflows: result.deletedWorkflows,
    deletedTaskSessions: result.deletedTaskSessions,
    deletedCaptures: result.deletedCaptures,
    deletedAnalyses: result.deletedAnalyses,
    deletedQuestions: result.deletedQuestions,
    deletedTaskExecutions: result.deletedTaskExecutions,
    deletedSteps: result.deletedSteps,
    deletedApiUsages: result.deletedApiUsages,
    deletedScreenshotFiles,
    failedScreenshotPaths
  }
}

export function getWorkflowsForSync(): LocalWorkflow[] {
  return database.getWorkflowsForSync()
}

export function markWorkflowSynced(id: string): void {
  database.markWorkflowSynced(id)
}

// ============================================================================
// Analysis Operations
// ============================================================================

export function createAnalysis(input: LocalAnalysisInput): LocalAnalysis {
  return database.createAnalysis(input)
}

export function getAnalysesForWorkflow(workflowId: string): LocalAnalysis[] {
  return database.getAnalysesForWorkflow(workflowId)
}

export function getAnalysesForSync(): LocalAnalysis[] {
  return database.getAnalysesForSync()
}

export function markAnalysisSynced(id: string): void {
  database.markAnalysisSynced(id)
}

// ============================================================================
// Question Operations
// ============================================================================

export function createQuestion(input: LocalQuestionInput): LocalQuestion {
  return database.createQuestion(input)
}

export function getQuestion(id: string): LocalQuestion | null {
  return database.getQuestion(id)
}

export function getPendingQuestions(): LocalQuestion[] {
  return database.getPendingQuestions()
}

export function getQuestionsForWorkflow(workflowId: string): LocalQuestion[] {
  return database.getQuestionsForWorkflow(workflowId)
}

export function answerQuestion(id: string, answer: string): LocalQuestion | null {
  return database.answerQuestion(id, answer)
}

export function dismissQuestion(id: string): LocalQuestion | null {
  return database.dismissQuestion(id)
}

// ============================================================================
// Capture-Workflow Operations
// ============================================================================

export function getCapturesForWorkflow(workflowId: string): LocalCapture[] {
  return database.getCapturesForWorkflow(workflowId)
}

export function getWorkflowDetail(workflowId: string): ReturnType<typeof database.getWorkflowDetail> {
  return database.getWorkflowDetail(workflowId)
}

/**
 * Get a single capture by ID
 */
export function getCaptureById(id: string): LocalCapture | null {
  return database.getCaptureById(id)
}

/**
 * Delete a capture and its screenshot
 */
export async function deleteCapture(id: string): Promise<boolean> {
  const capture = database.getCaptureById(id)

  if (!capture) {
    return false
  }

  // Delete screenshot file
  if (capture.screenshot_path) {
    await filesystem.deleteScreenshot(capture.screenshot_path)
  }

  // Delete from database (cascade will remove from sync_queue)
  database.deleteCapture(id)

  console.log('[StorageService] Capture deleted:', id)
  return true
}

/**
 * Read screenshot buffer for a capture
 */
export async function readScreenshot(captureId: string): Promise<Buffer | null> {
  const capture = database.getCaptureById(captureId)

  if (!capture?.screenshot_path) {
    return null
  }

  if (!filesystem.screenshotExists(capture.screenshot_path)) {
    return null
  }

  return await filesystem.readScreenshot(capture.screenshot_path)
}

// ============================================================================
// Sync Queue Operations
// ============================================================================

/**
 * Get the next batch of captures to sync
 */
export function getNextSyncBatch(batchSize: number = 10): {
  items: { id: number; capture_id: string; priority: QueuePriority; created_at: number }[]
  captures: LocalCapture[]
} {
  return database.getNextSyncBatch(batchSize)
}

/**
 * Mark captures back as pending (e.g., after auth errors)
 */
export function markBatchAsPending(captureIds: string[]): void {
  database.markBatchAsPending(captureIds)
}

/**
 * Mark captures as currently syncing
 */
export function markBatchAsSyncing(captureIds: string[]): void {
  database.markBatchAsSyncing(captureIds)
}

/**
 * Mark captures as successfully synced
 */
export function markBatchAsSynced(captureIds: string[]): void {
  database.markBatchAsSynced(captureIds)
}

/**
 * Mark captures as failed to sync
 */
export function markBatchAsFailed(captureIds: string[]): void {
  database.markBatchAsFailed(captureIds)
}

/**
 * Requeue failed captures for retry
 */
export function requeueFailedCaptures(maxAttempts: number = 3): number {
  return database.requeueFailedCaptures(maxAttempts)
}

/**
 * Update sync status for a single capture
 */
export function updateCaptureSyncStatus(
  id: string,
  status: SyncStatus,
  incrementAttempts = false
): void {
  database.updateCaptureSyncStatus(id, status, incrementAttempts)
}

// ============================================================================
// Storage Metrics
// ============================================================================

/**
 * Get comprehensive storage metrics
 */
export function getStorageMetrics(): StorageMetrics {
  const settings = database.getLocalSettings()
  const totalStorageBytes = filesystem.calculateStorageUsed()
  const totalStorageGb = totalStorageBytes / (1024 * 1024 * 1024)

  const capturesCount = database.getCapturesCount()
  const pendingSyncCount = database.getCapturesCount('pending')
  const syncingCount = database.getCapturesCount('syncing')
  const failedSyncCount = database.getCapturesCount('failed')
  const syncedCount = database.getCapturesCount('synced')

  return {
    total_storage_bytes: totalStorageBytes,
    total_storage_gb: Math.round(totalStorageGb * 100) / 100,
    captures_count: capturesCount,
    pending_sync_count: pendingSyncCount,
    syncing_count: syncingCount,
    failed_sync_count: failedSyncCount,
    synced_count: syncedCount,
    storage_limit_gb: settings.storage_limit_gb,
    storage_used_percent: Math.round((totalStorageGb / settings.storage_limit_gb) * 100)
  }
}

/**
 * Check if storage limit is approaching or exceeded
 */
export function isStorageLimitApproaching(thresholdPercent: number = 90): boolean {
  const metrics = getStorageMetrics()
  return metrics.storage_used_percent >= thresholdPercent
}

/**
 * Check if storage limit is exceeded
 */
export function isStorageLimitExceeded(): boolean {
  const metrics = getStorageMetrics()
  return metrics.storage_used_percent >= 100
}

// ============================================================================
// Cleanup Operations
// ============================================================================

/**
 * Perform automatic cleanup based on settings
 */
export async function performAutoCleanup(): Promise<{
  capturesDeleted: number
  screenshotsDeleted: number
  bytesFreed: number
}> {
  const settings = database.getLocalSettings()

  if (!settings.auto_cleanup_enabled) {
    return { capturesDeleted: 0, screenshotsDeleted: 0, bytesFreed: 0 }
  }

  const cutoffTimestamp = Date.now() - settings.cleanup_after_days * 24 * 60 * 60 * 1000
  const storageBeforeCleanup = filesystem.calculateStorageUsed()

  // Delete synced captures older than the cutoff
  const capturesDeleted = database.deleteCapturesBefore(cutoffTimestamp)

  // Delete orphaned screenshots
  const screenshotsDeleted = await filesystem.deleteScreenshotsBefore(cutoffTimestamp)

  const storageAfterCleanup = filesystem.calculateStorageUsed()
  const bytesFreed = storageBeforeCleanup - storageAfterCleanup

  console.log(
    `[StorageService] Auto cleanup: ${capturesDeleted} captures, ${screenshotsDeleted} screenshots, ${Math.round(bytesFreed / 1024 / 1024)}MB freed`
  )

  return { capturesDeleted, screenshotsDeleted, bytesFreed }
}

/**
 * Enforce storage limit by deleting oldest synced captures
 */
export async function enforceStorageLimit(): Promise<{
  capturesDeleted: number
  bytesFreed: number
}> {
  const settings = database.getLocalSettings()
  const limitBytes = settings.storage_limit_gb * 1024 * 1024 * 1024

  let currentStorage = filesystem.calculateStorageUsed()
  let capturesDeleted = 0
  let bytesFreed = 0

  // Keep deleting oldest synced captures until under limit
  while (currentStorage > limitBytes) {
    const oldestSynced = database.getCaptures({
      sync_status: 'synced',
      limit: 10,
      order: 'asc'
    })

    if (oldestSynced.length === 0) {
      // No more synced captures to delete
      console.warn('[StorageService] Storage limit exceeded but no synced captures to delete')
      break
    }

    for (const capture of oldestSynced) {
      const deleted = await deleteCapture(capture.id)
      if (deleted) {
        capturesDeleted++
      }
    }

    const newStorage = filesystem.calculateStorageUsed()
    bytesFreed += currentStorage - newStorage
    currentStorage = newStorage
  }

  if (capturesDeleted > 0) {
    console.log(
      `[StorageService] Storage limit enforced: ${capturesDeleted} captures deleted, ${Math.round(bytesFreed / 1024 / 1024)}MB freed`
    )
  }

  return { capturesDeleted, bytesFreed }
}

// ============================================================================
// Settings Operations
// ============================================================================

/**
 * Get local storage settings
 */
export function getLocalSettings(): LocalSettings {
  return database.getLocalSettings()
}

/**
 * Update local storage settings
 */
export function updateLocalSettings(settings: Partial<LocalSettings>): void {
  database.updateLocalSettings(settings)
}

// ============================================================================
// Database Backup
// ============================================================================

/**
 * Manually trigger a database backup
 */
export function backupDatabase(): boolean {
  return database.backupDatabase()
}

/**
 * Check if backup is needed
 */
export function shouldBackup(): boolean {
  return database.shouldBackup()
}

// ============================================================================
// Utility Functions
// ============================================================================

/**
 * Get the app data path
 */
export function getAppDataPath(): string {
  return database.getAppDataPathExport()
}

/**
 * Get the captures base path
 */
export function getCapturesBasePath(): string {
  return filesystem.getCapturesBasePathExport()
}

/**
 * Check if storage is initialized
 */
export function isStorageInitialized(): boolean {
  return isInitialized
}
