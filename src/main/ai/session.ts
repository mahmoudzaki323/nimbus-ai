/**
 * Session State Manager
 *
 * Manages the lifecycle of a recording session and holds all accumulated
 * state in memory. This is a state container — it does NOT make AI calls.
 * The AI orchestrator (session-ai.ts, Task 9) calls addAnalysis() after
 * each AI response.
 *
 * Singleton: Only one session can be active at a time.
 */

import { randomUUID } from 'crypto'
import { BrowserWindow } from 'electron'
import * as database from '../storage/database'
import type { QuestionMode } from '../../types/database'
import type {
  SessionState,
  CaptureReference,
  AnalysisRecord,
  AnsweredQuestion,
  SessionSummary,
  SessionStatus
} from '../../shared/types'

// Re-export types for consumers that import from this module
export type {
  SessionState,
  CaptureReference,
  AnalysisRecord,
  AnsweredQuestion,
  SessionSummary,
  SessionStatus
}

// ============================================================================
// IPC Helper
// ============================================================================

function sendToRenderer(channel: string, data?: unknown): void {
  const windows = BrowserWindow.getAllWindows()
  for (const win of windows) {
    if (!win.isDestroyed()) {
      win.webContents.send(channel, data)
    }
  }
}

const PROCESSING_SESSION_TIMEOUT_MS = 15 * 60 * 1000
const MAX_PROCESSING_SESSIONS = 20
const PROCESSING_SESSION_TIMEOUT_MESSAGE = 'Session processing timed out before finalization.'
const PROCESSING_SESSION_EVICTED_MESSAGE = 'Session processing was superseded before finalization.'

// ============================================================================
// Session Manager
// ============================================================================

class SessionManager {
  private state: SessionState | null = null
  private processingSessions = new Map<string, SessionState>()

  /**
   * Start a new recording session.
   * Throws if a recording session is already active.
   */
  start(questionMode?: QuestionMode, workflowSessionId?: string): SessionState {
    if (this.state?.status === 'recording') {
      throw new Error('A recording session is already active. Stop it before starting a new one.')
    }

    if (this.state?.status === 'processing') {
      this.archiveProcessingSession(this.state)
    }

    if (this.state) {
      console.log(
        `[SessionManager] Starting a new session while previous session is ${this.state.status}: ${this.state.id}`
      )
    }

    // Read question mode from settings if not provided
    const mode = questionMode ?? this.readQuestionMode()

    const id = workflowSessionId ?? randomUUID()
    const startedAt = Date.now()

    this.state = {
      id,
      status: 'recording',
      startedAt,
      captureCount: 0,
      analysisCount: 0,
      totalTokensUsed: 0,
      captures: [],
      analyses: [],
      answeredQuestions: [],
      questionMode: mode,
    }

    // Persist to local SQLite with error handling and verification
    try {
      database.createWorkflow({
        id,
        status: 'recording',
        started_at: startedAt,
      })

      // Verify workflow was actually created
      const verifyWorkflow = database.getWorkflow(id)
      if (!verifyWorkflow) {
        throw new Error(`Workflow ${id} not found after creation`)
      }

      console.log(`[SessionManager] Workflow created and verified in DB: ${id}`)
    } catch (error) {
      console.error(`[SessionManager] Failed to create workflow: ${id}`, error)
      throw new Error(`Cannot start session: workflow creation failed - ${error instanceof Error ? error.message : 'unknown error'}`)
    }

    sendToRenderer('session:started', { sessionId: id })
    console.log(`[SessionManager] Session started: ${id} (questionMode: ${mode})`)

    return { ...this.state }
  }

  /**
   * Add a capture to the current session.
   */
  addCapture(capture: CaptureReference): void {
    if (!this.state || this.state.status !== 'recording') {
      console.warn('[SessionManager] Cannot add capture — no active recording session')
      return
    }

    // Verify workflow exists in DB before adding to memory
    const workflow = database.getWorkflow(this.state.id)
    if (!workflow) {
      console.error(`[SessionManager] Workflow ${this.state.id} not in DB, skipping capture add`)
      return
    }

    this.state.captureCount++
    this.state.captures.push(capture)

    // Update workflow in SQLite
    database.updateWorkflow(this.state.id, {
      capture_count: this.state.captureCount,
    })
  }

  /**
   * Add an analysis result from the AI service.
   */
  addAnalysis(analysis: AnalysisRecord): void {
    if (!this.state) {
      console.warn('[SessionManager] Cannot add analysis — no active session')
      return
    }

    this.state.analysisCount++
    this.state.totalTokensUsed += analysis.tokensUsed.total
    this.state.analyses.push(analysis)

    // Persist to local SQLite
    database.createAnalysis({
      id: analysis.id,
      workflow_id: this.state.id,
      capture_id: analysis.captureId,
      position: analysis.position,
      raw_response: analysis.rawResponse,
      understanding: analysis.understanding,
      confidence: analysis.confidence,
      understanding_changed: analysis.understandingChanged,
      input_context: analysis.inputContext,
      latency_ms: analysis.latencyMs,
      tokens_used: analysis.tokensUsed,
    })

    // Update workflow counts in SQLite
    database.updateWorkflow(this.state.id, {
      analysis_count: this.state.analysisCount,
      total_tokens_used: this.state.totalTokensUsed,
    })

    sendToRenderer('ai:newAnalysis', analysis)
  }

  /**
   * Record an answered question during this session.
   */
  addAnsweredQuestion(question: AnsweredQuestion): void {
    if (!this.state) {
      console.warn('[SessionManager] Cannot add answered question — no active session')
      return
    }

    this.state.answeredQuestions.push(question)
  }

  /**
   * Stop the recording session. Sets status to "processing".
   * The AI service (Task 9) will call complete() or error() after Prompt B.
   */
  stop(): void {
    if (!this.state || this.state.status !== 'recording') {
      console.warn('[SessionManager] Cannot stop — no active recording session')
      return
    }

    this.state.endedAt = Date.now()
    this.state.status = 'processing'

    // Update workflow in SQLite
    database.updateWorkflow(this.state.id, {
      status: 'processing',
      ended_at: this.state.endedAt,
    })

    sendToRenderer('session:processing', { sessionId: this.state.id })
    console.log(`[SessionManager] Session processing: ${this.state.id}`)
  }

  /**
   * Mark the session as completed with a summary.
   * Called by the AI service after Prompt B completes.
   */
  complete(summary: SessionSummary, sessionId?: string): void {
    this.pruneProcessingSessions()
    const targetSessionId = sessionId ?? this.state?.id
    if (!targetSessionId) {
      console.warn('[SessionManager] Cannot complete — no target session')
      return
    }

    if (this.state?.id === targetSessionId) {
      this.state.status = 'completed'
      if (!this.state.endedAt) {
        this.state.endedAt = Date.now()
      }

      database.updateWorkflow(targetSessionId, {
        status: 'completed',
        ended_at: this.state.endedAt,
        summary: summary.summary,
      })
    } else if (this.processingSessions.has(targetSessionId)) {
      const processingSession = this.processingSessions.get(targetSessionId)!
      const endedAt = processingSession.endedAt ?? Date.now()
      this.processingSessions.delete(targetSessionId)

      database.updateWorkflow(targetSessionId, {
        status: 'completed',
        ended_at: endedAt,
        summary: summary.summary,
      })
    } else {
      console.warn(`[SessionManager] Cannot complete — session not found: ${targetSessionId}`)
      return
    }

    sendToRenderer('session:completed', { sessionId: targetSessionId, summary })
    console.log(`[SessionManager] Session completed: ${targetSessionId}`)
  }

  /**
   * Mark the session as errored.
   * Called by the AI service if Prompt B fails.
   */
  error(message: string, sessionId?: string): void {
    this.pruneProcessingSessions()
    const targetSessionId = sessionId ?? this.state?.id
    if (!targetSessionId) {
      console.warn('[SessionManager] Cannot set error — no target session')
      return
    }

    if (this.state?.id === targetSessionId) {
      this.state.status = 'error'
      this.state.errorMessage = message
      if (!this.state.endedAt) {
        this.state.endedAt = Date.now()
      }

      database.updateWorkflow(targetSessionId, {
        status: 'error',
        ended_at: this.state.endedAt,
        error_message: message,
      })
    } else if (this.processingSessions.has(targetSessionId)) {
      const processingSession = this.processingSessions.get(targetSessionId)!
      const endedAt = processingSession.endedAt ?? Date.now()
      this.processingSessions.delete(targetSessionId)

      database.updateWorkflow(targetSessionId, {
        status: 'error',
        ended_at: endedAt,
        error_message: message,
      })
    } else {
      console.warn(`[SessionManager] Cannot set error — session not found: ${targetSessionId}`)
      return
    }

    sendToRenderer('session:error', { sessionId: targetSessionId, error: message })
    console.error(`[SessionManager] Session error: ${targetSessionId} — ${message}`)
  }

  /**
   * Get the current session state.
   * Returns null if no session exists.
   */
  getState(): SessionState | null {
    if (!this.state) return null
    return { ...this.state }
  }

  /**
   * Get session state by ID (active or processing).
   */
  getSessionState(sessionId: string): SessionState | null {
    this.pruneProcessingSessions()
    if (this.state?.id === sessionId) {
      return { ...this.state }
    }
    const processingSession = this.processingSessions.get(sessionId)
    if (processingSession) {
      return { ...processingSession }
    }
    return null
  }

  /**
   * Restore a workflow from the database to active state.
   * Used for recovery of processing workflows after app restart.
   * 
   * @returns The restored session state, or null if restoration failed
   */
  restoreWorkflow(workflow: { 
    id: string
    started_at: number
    ended_at?: number | null
    capture_count?: number
    analysis_count?: number
    total_tokens_used?: number
  }): SessionState | null {
    // If already active, return existing state
    if (this.state?.id === workflow.id) {
      return { ...this.state }
    }

    // If in processing sessions, move to active
    const existingProcessing = this.processingSessions.get(workflow.id)
    if (existingProcessing) {
      this.processingSessions.delete(workflow.id)
      this.state = { ...existingProcessing }
      return { ...this.state }
    }

    // Otherwise, create a restored state
    const restoredState: SessionState = {
      id: workflow.id,
      status: 'recording', // Temporarily set to recording for processing
      startedAt: workflow.started_at,
      endedAt: workflow.ended_at ?? undefined,
      captureCount: workflow.capture_count ?? 0,
      analysisCount: workflow.analysis_count ?? 0,
      totalTokensUsed: workflow.total_tokens_used ?? 0,
      captures: [],
      analyses: [],
      answeredQuestions: [],
      questionMode: this.readQuestionMode()
    }

    // Store as current state
    this.state = restoredState
    
    console.log(`[SessionManager] Restored workflow ${workflow.id} for recovery`)
    return { ...restoredState }
  }

  /**
   * Hydrate runtime session arrays for an existing active/processing session.
   * Used by startup recovery so Prompt B can operate on persisted state.
   */
  setSessionRuntimeData(
    sessionId: string,
    data: {
      captures: CaptureReference[]
      analyses: AnalysisRecord[]
      answeredQuestions?: AnsweredQuestion[]
      questionMode?: QuestionMode
    }
  ): void {
    this.pruneProcessingSessions()

    const apply = (target: SessionState): SessionState => {
      const totalTokensUsed = data.analyses.reduce((sum, analysis) => {
        return sum + (analysis.tokensUsed?.total ?? 0)
      }, 0)

      return {
        ...target,
        captures: data.captures,
        analyses: data.analyses,
        answeredQuestions: data.answeredQuestions ?? target.answeredQuestions,
        captureCount: data.captures.length,
        analysisCount: data.analyses.length,
        totalTokensUsed,
        questionMode: data.questionMode ?? target.questionMode
      }
    }

    if (this.state?.id === sessionId) {
      this.state = apply(this.state)
      return
    }

    const processing = this.processingSessions.get(sessionId)
    if (processing) {
      this.processingSessions.set(sessionId, apply(processing))
      return
    }

    console.warn(`[SessionManager] Cannot hydrate runtime data — session not found: ${sessionId}`)
  }

  /**
   * Check if there is an active recording session.
   */
  isActive(): boolean {
    return this.state?.status === 'recording'
  }

  /**
   * Get the latest analysis from the active session.
   */
  getLatestAnalysis(): AnalysisRecord | null {
    if (!this.state || this.state.analyses.length === 0) return null
    return this.state.analyses[this.state.analyses.length - 1]
  }

  // --------------------------------------------------------------------------
  // Private helpers
  // --------------------------------------------------------------------------

  /**
   * Read question mode from local settings store.
   * Falls back to 'curious' if not set.
   */
  private readQuestionMode(): QuestionMode {
    const stored = database.getSetting('question_mode')
    if (stored && ['curious', 'interactive', 'off'].includes(stored)) {
      return stored as QuestionMode
    }
    return 'curious'
  }

  private archiveProcessingSession(session: SessionState): void {
    this.pruneProcessingSessions()
    this.processingSessions.set(session.id, { ...session })
    this.pruneProcessingSessions()
  }

  private markSessionAsProcessingError(session: SessionState, message: string): void {
    const endedAt = session.endedAt ?? Date.now()
    database.updateWorkflow(session.id, {
      status: 'error',
      ended_at: endedAt,
      error_message: message
    })
  }

  private pruneProcessingSessions(now: number = Date.now()): void {
    for (const [sessionId, processingSession] of this.processingSessions) {
      const processingStartedAt = processingSession.endedAt ?? processingSession.startedAt
      if (now - processingStartedAt > PROCESSING_SESSION_TIMEOUT_MS) {
        this.processingSessions.delete(sessionId)
        this.markSessionAsProcessingError(processingSession, PROCESSING_SESSION_TIMEOUT_MESSAGE)
      }
    }

    if (this.processingSessions.size <= MAX_PROCESSING_SESSIONS) {
      return
    }

    const oldestFirst = Array.from(this.processingSessions.values()).sort((a, b) => {
      const aTime = a.endedAt ?? a.startedAt
      const bTime = b.endedAt ?? b.startedAt
      return aTime - bTime
    })

    const overflowCount = this.processingSessions.size - MAX_PROCESSING_SESSIONS
    for (const session of oldestFirst.slice(0, overflowCount)) {
      this.processingSessions.delete(session.id)
      this.markSessionAsProcessingError(session, PROCESSING_SESSION_EVICTED_MESSAGE)
    }
  }
}

// ============================================================================
// Singleton Export
// ============================================================================

export const sessionManager = new SessionManager()
