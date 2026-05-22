/**
 * Local Storage Types
 *
 * Types for the local SQLite database and filesystem storage.
 * These are used only in the main process for offline/local operations.
 */

import type { TriggerType, QuestionMode } from '../../types/database'

// ============================================================================
// Sync Status Types
// ============================================================================

export type SyncStatus = 'pending' | 'syncing' | 'synced' | 'failed'

export type QueuePriority = 'immediate' | 'standard' | 'background'

// ============================================================================
// Local Capture Types
// ============================================================================

export interface LocalCapture {
  id: string
  timestamp: number
  screenshot_path: string | null
  active_app: string | null // JSON string
  active_url: string | null
  trigger_type: TriggerType
  mouse_position: string | null // JSON string
  created_at: number
  sync_status: SyncStatus
  sync_attempts: number
  last_sync_attempt: number | null
  task_session_id?: string | null
  task_session_name?: string | null
  workflow_id?: string | null
  position?: number | null
  // Future fields for task/sequence relationships
  task_id?: string | null
  sequence_id?: string | null
  ocr_text?: string | null
}

export interface LocalCaptureInput {
  id: string
  timestamp: number
  screenshot_path?: string
  active_app?: {
    bundle_id: string | null
    name: string
    window_title: string
  }
  active_url?: string
  trigger_type: TriggerType
  mouse_position?: { x: number; y: number }
  task_session_id?: string | null
  workflow_id?: string | null
  position?: number | null
}

// ============================================================================
// Task Session Types
// ============================================================================

export interface LocalWorkflowSession {
  id: string
  name: string
  started_at: number
  ended_at: number | null
  created_at: number
}

// Backward-compatible alias while internals migrate.
export type LocalTaskSession = LocalWorkflowSession

export interface WorkflowSessionSummary extends LocalWorkflowSession {
  capture_count: number
  analysis_count: number
  status: WorkflowStatus
  ai_summary: string | null
}

// Backward-compatible alias while internals migrate.
export type TaskSessionSummary = WorkflowSessionSummary

// ============================================================================
// Workflow Types
// ============================================================================

export type WorkflowStatus = 'recording' | 'processing' | 'completed' | 'error'

export interface LocalWorkflow {
  id: string
  status: WorkflowStatus
  started_at: number
  ended_at: number | null
  capture_count: number
  analysis_count: number
  total_tokens_used: number
  summary: string | null
  error_message: string | null
  sync_status: SyncStatus
  created_at: number
  prompt_b_rerun: number // SQLite boolean (0/1) — whether Prompt B was re-run after Q&A
}

export interface LocalWorkflowInput {
  id: string
  status?: WorkflowStatus
  started_at: number
  ended_at?: number | null
  capture_count?: number
  analysis_count?: number
  total_tokens_used?: number
  summary?: string | null
  error_message?: string | null
}

export interface WorkflowUpdate {
  status?: WorkflowStatus
  ended_at?: number | null
  capture_count?: number
  analysis_count?: number
  total_tokens_used?: number
  summary?: string | null
  error_message?: string | null
  sync_status?: SyncStatus
  prompt_b_rerun?: number
}

// ============================================================================
// Analysis Types
// ============================================================================

export interface LocalAnalysis {
  id: string
  workflow_id: string
  capture_id: string
  position: number
  raw_response: string
  understanding: string
  confidence: number
  understanding_changed: number // SQLite boolean (0/1)
  input_context: string // JSON string
  latency_ms: number
  tokens_used: string // JSON string
  sync_status: SyncStatus
  created_at: number
}

export interface LocalAnalysisInput {
  id: string
  workflow_id: string
  capture_id: string
  position: number
  raw_response: string
  understanding: string
  confidence: number
  understanding_changed: boolean
  input_context: { captureIds: string[]; totalCaptures: number; sessionElapsed: string }
  latency_ms: number
  tokens_used: { input: number; output: number; total: number }
}

// ============================================================================
// Question Types
// ============================================================================

export type QuestionStatus = 'pending' | 'answered' | 'expired' | 'dismissed'

export interface LocalQuestion {
  id: string
  user_id: string
  workflow_id: string
  analysis_id: string | null
  capture_id: string | null
  question_text: string
  suggested_answers: string | null // JSON array string
  status: QuestionStatus
  answer: string | null
  answered_at: number | null
  expires_at: number | null
  created_at: number
}

export interface LocalQuestionInput {
  id: string
  user_id?: string
  workflow_id: string
  analysis_id?: string | null
  capture_id?: string | null
  question_text: string
  suggested_answers?: string[] | null
  status?: QuestionStatus
  expires_at?: number | null
  created_at?: number
}

// ============================================================================
// Sync Queue Types
// ============================================================================

export interface SyncQueueItem {
  id: number
  capture_id: string
  priority: QueuePriority
  created_at: number
}

export interface SyncQueueBatch {
  items: SyncQueueItem[]
  captures: LocalCapture[]
}

// ============================================================================
// Settings Types
// ============================================================================

export interface LocalSettings {
  storage_limit_gb: number
  auto_cleanup_enabled: boolean
  cleanup_after_days: number
  backup_interval_hours: number
  last_backup_at: number | null
  question_mode: QuestionMode
  error_reporting_enabled: boolean
  analytics_enabled: boolean
}

export const DEFAULT_LOCAL_SETTINGS: LocalSettings = {
  storage_limit_gb: 10,
  auto_cleanup_enabled: true,
  cleanup_after_days: 360,
  backup_interval_hours: 24,
  last_backup_at: null,
  question_mode: 'curious',
  error_reporting_enabled: true,
  analytics_enabled: false
}

// ============================================================================
// Storage Metrics Types
// ============================================================================

export interface StorageMetrics {
  total_storage_bytes: number
  total_storage_gb: number
  captures_count: number
  pending_sync_count: number
  syncing_count: number
  failed_sync_count: number
  synced_count: number
  storage_limit_gb: number
  storage_used_percent: number
}

// ============================================================================
// Query Options
// ============================================================================

export interface CaptureQueryOptions {
  limit?: number
  offset?: number
  sync_status?: SyncStatus
  from_timestamp?: number
  to_timestamp?: number
  order?: 'asc' | 'desc'
  task_session_id?: string | null
  workflow_id?: string | null
}

// ============================================================================
// IPC Types (for renderer communication)
// ============================================================================

export interface StorageSaveResult {
  success: boolean
  capture_id: string
  error?: string
}

export interface StorageGetResult {
  captures: LocalCapture[]
  total: number
  has_more: boolean
}
