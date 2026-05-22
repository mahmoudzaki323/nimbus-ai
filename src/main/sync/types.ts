/**
 * Sync Engine Types
 *
 * Type definitions for the background sync engine that uploads captures
 * from the local queue to the cloud.
 */

// ============================================================================
// Sync Status Types
// ============================================================================

export type NetworkStatus = 'online' | 'offline'

export type ConnectionType = 'wifi' | 'cellular' | 'ethernet' | 'unknown'

export type SyncState = 'idle' | 'syncing' | 'paused' | 'error'

// ============================================================================
// Sync Configuration
// ============================================================================

export interface SyncConfig {
  /** Maximum captures per batch (default: 50) */
  batchSize: number

  /** Maximum concurrent uploads (default: 5) */
  concurrentUploads: number

  /** Sync check interval in milliseconds (default: 5000) */
  syncIntervalMs: number

  /** Maximum retry attempts before marking as failed (default: 5) */
  maxRetries: number

  /** Initial retry delay in milliseconds (default: 1000) */
  initialRetryDelayMs: number

  /** Maximum retry delay in milliseconds (default: 60000) */
  maxRetryDelayMs: number

  /** Maximum age for offline captures in hours (default: 24) */
  maxOfflineAgeHours: number

  /** Only sync background priority on WiFi (default: true) */
  wifiOnlyForBackground: boolean

  /** API base URL for backend */
  apiBaseUrl: string
}

export const DEFAULT_SYNC_CONFIG: SyncConfig = {
  batchSize: 50,
  concurrentUploads: 5,
  syncIntervalMs: 5000,
  maxRetries: 5,
  initialRetryDelayMs: 1000,
  maxRetryDelayMs: 60000,
  maxOfflineAgeHours: 24,
  wifiOnlyForBackground: true,
  apiBaseUrl: process.env.API_BASE_URL || ''
}

// ============================================================================
// Sync Status
// ============================================================================

export interface SyncStatus {
  /** Current network status */
  isOnline: boolean

  /** Current sync state */
  state: SyncState

  /** Connection type (wifi, cellular, etc.) */
  connectionType: ConnectionType

  /** Total captures pending sync */
  pendingCount: number

  /** Total captures currently marked in-flight */
  syncingCount: number

  /** Total captures that failed to sync */
  failedCount: number

  /** Total captures synced in this session */
  syncedCount: number

  /** Last successful sync timestamp */
  lastSyncTime: number | null

  /** Current batch progress (if syncing) */
  currentBatch: BatchProgress | null

  /** Error message (if state is 'error') */
  error: string | null

  /** Timestamp of the latest sync error */
  lastErrorAt: number | null

  /** Consecutive sync failures since last successful batch */
  consecutiveFailureCount: number
}

export interface BatchProgress {
  /** Total captures in current batch */
  total: number

  /** Number of captures uploaded */
  uploaded: number

  /** Number of captures confirmed */
  confirmed: number

  /** IDs of captures in progress */
  captureIds: string[]
}

// ============================================================================
// API Request/Response Types
// ============================================================================

export interface PrepareUploadCapture {
  id: string
  hash: string
  content_type: string
  timestamp?: number
}

export interface PrepareUploadRequest {
  captures: PrepareUploadCapture[]
}

export interface UploadInfo {
  id: string
  upload_url: string
  screenshot_url: string
}

export interface PrepareUploadResponse {
  uploads: UploadInfo[]
  existing: Array<{
    id: string
    screenshot_url: string
  }>
  duplicates: string[]
}

export interface CaptureMetadata {
  id: string
  timestamp: number
  screenshot_url: string
  screenshot_hash: string
  active_app?: {
    bundle_id: string | null
    name: string
    window_title: string
  } | null
  active_url?: string | null
  trigger_type?: string | null
  mouse_position?: { x: number; y: number } | null
  keyboard_modifiers?: string[] | null
  screen_dimensions?: {
    width: number
    height: number
    scale: number
  } | null
  workflowId?: string
  position?: number
}

export interface CapturesBatchRequest {
  captures: CaptureMetadata[]
}

export interface FailedCapture {
  id: string
  reason: string
  code:
    | 'VALIDATION_ERROR'
    | 'WORKFLOW_NOT_FOUND'
    | 'UNAUTHORIZED_WORKFLOW'
    | 'UNAUTHORIZED_CAPTURE'
    | 'UPLOAD_URL_EXPIRED'
    | 'S3_UPLOAD_MISSING'
    | 'INTERNAL_ERROR'
  retryable: boolean
  retryStrategy?: 'REGENERATE_URL' | 'RETRY_LATER'
}

export interface CapturesBatchResponse {
  synced: number
  failed: FailedCapture[]
  cursor: number | null
}

// ============================================================================
// Retry Types
// ============================================================================

export interface RetryInfo {
  captureId: string
  attempts: number
  lastAttempt: number
  nextRetry: number
  error: string
}

// ============================================================================
// Event Types
// ============================================================================

export type SyncEventType =
  | 'status-change'
  | 'progress'
  | 'error'
  | 'batch-complete'
  | 'network-change'
  | 'offline-warning'

export interface SyncEvent {
  type: SyncEventType
  data: unknown
  timestamp: number
}

export interface SyncStatusChangeEvent {
  type: 'status-change'
  data: SyncStatus
}

export interface SyncProgressEvent {
  type: 'progress'
  data: BatchProgress
}

export interface SyncErrorEvent {
  type: 'error'
  data: { message: string; captureIds?: string[] }
}

export interface SyncBatchCompleteEvent {
  type: 'batch-complete'
  data: { synced: number; failed: number }
}

export interface NetworkChangeEvent {
  type: 'network-change'
  data: { isOnline: boolean; connectionType: ConnectionType }
}

export interface OfflineWarningEvent {
  type: 'offline-warning'
  data: { pendingCount: number; oldestCaptureAge: number }
}

// ============================================================================
// Local Capture with Screenshot Data
// ============================================================================

export interface CaptureForSync {
  id: string
  timestamp: number
  screenshot_path: string | null
  screenshot_hash?: string
  active_app: string | null // JSON string
  active_url: string | null
  trigger_type: string
  mouse_position: string | null // JSON string
  screen_dimensions?: {
    width: number
    height: number
    scale: number
  }
  workflow_id?: string | null
  position?: number | null
}

// ============================================================================
// Workflow Sync Payload Types
// ============================================================================

export interface WorkflowPayload {
  id: string
  startedAt: string
  name?: string
}

export interface WorkflowUpdatePayload {
  status: string
  endedAt?: string
  captureCount?: number
  analysisCount?: number
  totalTokensUsed?: number
  summary?: string
  errorMessage?: string
  name?: string
}

export interface ApiUsagePayload {
  id: string
  service: string
  operation: string
  model: string
  inputTokens: number
  outputTokens: number
  totalTokens: number
  costCents: number
  workflowId?: string | null
  captureCount?: number | null
  success: boolean
  errorMessage?: string | null
  latencyMs?: number | null
  createdAt: string
}

export interface AnalysisPayload {
  id: string
  workflowId: string
  captureId: string
  position: number
  rawResponse: string
  understanding: string
  confidence: number
  understandingChanged: boolean
  inputContext: object
  latencyMs: number
  tokensUsed: object
  createdAt: string
}

export interface TaskPayload {
  id: string
  name: string
  description: string
  confidence: number
  occurrenceCount: number
  firstSeenAt: string
  lastSeenAt: string
}

export interface TaskExecutionPayload {
  id: string
  taskId: string
  workflowId: string
  startPosition: number
  endPosition: number
  startedAt: string
  endedAt: string
  context: object
}

export interface StepPayload {
  id: string
  taskExecutionId: string
  captureId: string
  position: number
  description: string
}

export interface PlatformPayload {
  id: string
  name: string
  type: string
  identifiers: object
  knowledge: string
  firstSeenAt: string
  lastSeenAt: string
  workflowCount: number
}

export interface SessionResultsPayload {
  tasks: TaskPayload[]
  taskExecutions: TaskExecutionPayload[]
  steps: StepPayload[]
  platforms: PlatformPayload[]
  taskPlatforms: { taskId: string; platformId: string }[]
  executionPlatforms: { taskExecutionId: string; platformId: string }[]
}

export interface QuestionPayload {
  id: string
  workflowId: string
  analysisId?: string
  questionText: string
  suggestedAnswers?: string[]
  status: string
  answer?: string
  answeredAt?: string
  expiresAt?: string
}

export interface QuestionUpdatePayload {
  status: string
  answer?: string
  answeredAt?: string
}
