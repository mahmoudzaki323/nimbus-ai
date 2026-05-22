/**
 * Database Types for Nimbus
 *
 * This file contains TypeScript type definitions for JSONB column structures
 * in the database schema. These types define the shape of nested JSON data.
 *
 * Type Architecture:
 * - src/shared/types.ts: Core entity types for IPC and frontend (User, Capture, Task, etc.)
 * - This file (database.ts): Detailed JSONB column types for database operations
 * - src/generated/prisma/: Auto-generated Prisma types for ORM operations
 *
 * The types here complement the Prisma-generated types with additional
 * application-specific types for JSON fields and common patterns.
 */

// ============================================================================
// User Settings Types (JSONB column in users table)
// ============================================================================

export type QuestionMode = 'curious' | 'interactive' | 'off'

export interface UserSettings {
  capture_enabled: boolean
  question_mode: QuestionMode
  blocked_apps: string[] // Bundle IDs of apps to not capture
  blocked_urls: string[] // URL patterns to not capture
  sensitive_detection: boolean // Auto-detect sensitive content
  retention_days: number // How long to keep data
}

export interface SubscriptionInfo {
  plan: 'free' | 'pro'
  status: 'active' | 'canceled' | 'past_due'
  currentPeriodEnd?: string
}

// ============================================================================
// Capture Types (JSONB columns in captures table)
// ============================================================================

export interface ActiveApp {
  bundle_id: string
  name: string
  window_title: string
}

export interface MousePosition {
  x: number
  y: number
}

export interface ScreenDimensions {
  width: number
  height: number
  scale: number
}

export interface UIElement {
  type: 'button' | 'link' | 'input' | 'text' | 'image' | 'menu' | 'other'
  text?: string
  position?: { x: number; y: number }
  size?: { width: number; height: number }
  attributes?: Record<string, string>
}

export type TriggerType = 'click' | 'keypress' | 'app_switch' | 'url_change' | 'periodic' | 'manual'
export type ScreenState = 'form' | 'list' | 'loading' | 'confirmation' | 'error' | 'other'

// ============================================================================
// Task Types (JSONB columns in tasks table)
// ============================================================================

export interface TaskPrerequisite {
  description: string
  check_type: 'visual' | 'url' | 'app' | 'custom'
  check_value?: string
}

export interface TaskOutcome {
  description: string
  verification_type: 'visual' | 'url' | 'text' | 'custom'
  verification_value?: string
}

// ============================================================================
// Step Action Types (JSONB columns in steps table)
// ============================================================================

export type ActionType = 'click' | 'type' | 'navigate' | 'scroll' | 'select' | 'wait' | 'hover'

export interface StepAction {
  type: ActionType
  target?: string // Description of the UI element
  value?: string // For type/select actions, the value entered
  coordinates?: { x: number; y: number } // Optional click coordinates
}

export interface AlternativeTarget {
  description: string
  selector?: string
  visual_hint?: string
}

export interface SkipCondition {
  description: string
  check_type: 'visual' | 'url' | 'text' | 'state'
  check_value?: string
}

// ============================================================================
// Question Types
// ============================================================================

export type QuestionType = 'task_id' | 'intent' | 'context'
export type QuestionStatus = 'pending' | 'answered' | 'expired' | 'dismissed'

// ============================================================================
// API Response Types (for MCP API)
// ============================================================================

export interface WorkflowSearchResult {
  task_id: string
  name: string
  description?: string
  relevance_score: number
  step_count: number
  last_performed: string
  apps_involved: string[]
  preview_url?: string
}

export interface WorkflowStep {
  position: number
  screenshot_url?: string
  action: StepAction
  intent?: string
  reasoning?: string
  expected_screen?: string
  ui_hints?: {
    look_for?: string[]
    avoid?: string[]
    alternative_paths?: string[]
  }
}

export interface WorkflowDetails {
  task: {
    id: string
    name: string
    intent?: string
  }
  steps: WorkflowStep[]
}

// ============================================================================
// Helper Types
// ============================================================================

/**
 * Type for database ID fields (UUID)
 */
export type UUID = string

/**
 * Type for Unix timestamp in milliseconds
 */
export type UnixTimestampMs = bigint

/**
 * Type for ISO date strings
 */
export type ISODateString = string
