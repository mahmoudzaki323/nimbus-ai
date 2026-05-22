/**
 * Question System Types
 *
 * Types for the intelligent questioning system that asks users
 * for clarification when the AI can't determine intent.
 *
 * Per Product_spec.md Section 5.5 - Intelligent Questioning
 * and task20-order4.md requirements
 */

import type { Question } from '../../shared/types'

// Re-export Question type from shared
export type { Question }

// Question with associated capture data for display
export interface QuestionWithCapture extends Question {
  capture_id?: string
  capture?: {
    id: string
    screenshot_path?: string
    active_app?: {
      bundle_id: string | null
      name: string
      window_title: string
    }
    timestamp: number
  }
}

// Question creation parameters
export interface CreateQuestionParams {
  userId: string
  workflowId: string
  analysisId?: string
  captureId?: string
  questionText: string
  suggestedAnswers?: string[]
  expiresIn?: number // hours, default 24
}

// Question answer parameters
export interface AnswerQuestionParams {
  questionId: string
  answer: string
}

// Question mode settings - controls AI behavior via prompts and observation time
export type QuestionMode = 'curious' | 'interactive' | 'off'

// Mode configuration with minimum observation times before asking questions
// 'off' mode has no config entry (it disables the system entirely)
export const QUESTION_MODE_CONFIG: Record<Exclude<QuestionMode, 'off'>, { minObservationMs: number }> = {
  curious: { minObservationMs: 1 * 60 * 1000 },     // 1 minute
  interactive: { minObservationMs: 1 * 60 * 1000 }  // 1 minute
}

// Question handler events
export interface QuestionEvents {
  'new-question': (question: QuestionWithCapture) => void
  'question-answered': (questionId: string, answer: string) => void
  'question-expired': (questionId: string) => void
  'questions-updated': () => void
}

// Question storage in SQLite
export interface LocalQuestion {
  id: string
  user_id: string
  workflow_id: string | null
  analysis_id: string | null
  capture_id: string | null
  question_text: string
  suggested_answers: string | null // JSON string
  status: 'pending' | 'answered' | 'expired' | 'dismissed'
  answer: string | null
  answered_at: number | null
  created_at: number
  expires_at: number
  snoozed_until: number | null
  source: 'local' | 'cloud'
}

// Question query options
export interface QuestionQueryOptions {
  status?: 'pending' | 'answered' | 'expired' | 'dismissed' | 'all'
  limit?: number
  offset?: number
  includeExpired?: boolean
  includeSnoozed?: boolean
}

// Statistics about questions
export interface QuestionStats {
  total: number
  pending: number
  answered: number
  expired: number
  dismissed: number
  answeredToday: number
  askedToday: number
}
