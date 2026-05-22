// Shared types between main and renderer processes
// Based on the data model from Product_spec.md Section 7
//
// Type Architecture:
// - This file (shared/types.ts): Core entity types for IPC and frontend
// - src/types/database.ts: Detailed JSONB column types for database operations
// - src/generated/prisma/: Auto-generated Prisma types for ORM operations

export interface User {
  id: string
  email: string
  created_at: number
  settings: UserSettings
}

export interface UserSettings {
  capture_enabled: boolean
  question_mode: 'curious' | 'interactive' | 'off'
  blocked_apps: string[]
  blocked_urls: string[]
  sensitive_detection: boolean
  retention_days: number
}

export interface Capture {
  id: string
  user_id: string
  timestamp: number

  // Visual
  screenshot_url: string
  screenshot_hash: string

  // Context
  active_app: {
    bundle_id: string
    name: string
    window_title: string
  }
  active_url?: string
  screen_dimensions: {
    width: number
    height: number
    scale: number
  }

  // Event
  trigger_type: 'click' | 'keypress' | 'app_switch' | 'url_change' | 'periodic'
  mouse_position?: { x: number; y: number }
  keyboard_modifiers?: string[]

  // Relationships
  workflow_id?: string
  position?: number
}

export interface Task {
  id: string
  user_id: string

  // Identity
  name: string
  description: string // Free-form AI-generated description

  // Timing
  first_seen_at: number
  last_seen_at: number
  occurrence_count: number

  // Platforms (names of linked platforms)
  platforms: string[]

  // Flags
  confidence: number
  user_verified: boolean
}

export interface Platform {
  id: string
  user_id: string
  name: string
  type: 'app' | 'website' | 'both'
  identifiers: { bundleIds?: string[]; domains?: string[] }
  knowledge: string
  first_seen_at: number
  last_seen_at: number
  workflow_count: number
}

export interface Question {
  id: string
  user_id: string
  workflow_id?: string | null
  analysis_id?: string
  capture_id?: string

  question_text: string
  suggested_answers?: string[]

  status: 'pending' | 'answered' | 'expired' | 'dismissed'
  answer?: string
  answered_at?: number

  created_at: number
  expires_at: number
  source?: 'local' | 'cloud'
}

// Recording status
export type RecordingStatus = 'recording' | 'paused' | 'stopped' | 'error'

// Sync status
export interface SyncStatus {
  synced: number
  pending: number
  lastSync: string | null
  status: 'idle' | 'syncing' | 'error'
}

// ============================================================================
// Session / Workflow Types (for IPC between main and renderer)
// ============================================================================

export type SessionStatus = 'recording' | 'processing' | 'completed' | 'error'

export interface SessionState {
  id: string
  status: SessionStatus
  startedAt: number
  endedAt?: number
  captureCount: number
  analysisCount: number
  totalTokensUsed: number
  captures: CaptureReference[]
  analyses: AnalysisRecord[]
  answeredQuestions: AnsweredQuestion[]
  questionMode: 'curious' | 'interactive' | 'off'
  errorMessage?: string
}

export interface CaptureReference {
  id: string
  position: number
  timestamp: number
  screenshotPath: string
  activeApp: { bundleId: string; name: string; windowTitle: string }
  activeUrl?: string
  triggerType: string
  mousePosition?: { x: number; y: number }
  keyboardModifiers?: string[]
  screenDimensions: { width: number; height: number; scale: number }
  screenshotHash: string
}

export interface AnalysisRecord {
  id: string
  captureId: string
  position: number
  rawResponse: string
  understanding: string
  confidence: number
  understandingChanged: boolean
  question?: { text: string; suggestedAnswers: string[] } | null
  inputContext: { captureIds: string[]; totalCaptures: number; sessionElapsed: string }
  latencyMs: number
  tokensUsed: { input: number; output: number; total: number }
  createdAt: number
}

export interface AnsweredQuestion {
  questionId: string
  questionText: string
  answer: string
  answeredAt: number
  analysisId?: string | null
}

export interface SessionSummary {
  summary: string
  taskCount: number
  platformCount: number
}

// AI service status
export type AIServiceStatus = 'idle' | 'analyzing' | 'processing_session'

// Workflow summary for renderer display
export interface WorkflowSummary {
  id: string
  name: string
  status: SessionStatus
  startedAt: number
  endedAt?: number
  captureCount: number
  analysisCount: number
  aiSummary?: string | null
}

// Workflow state for renderer
export interface WorkflowState {
  id: string
  name?: string
  status: SessionStatus
  startedAt: number
  endedAt?: number
  captureCount: number
  analysisCount: number
  totalTokensUsed: number
  aiSummary?: string | null
  errorMessage?: string
}
