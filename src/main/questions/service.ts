/**
 * Question Service
 *
 * Manages the intelligent questioning system that asks users for clarification
 * when the AI can't determine intent. Handles question creation, storage,
 * and native notifications.
 *
 * Note: Mode-based behavior (observation time, prompts) is handled by the
 * analyzer. This service focuses on question storage and delivery.
 *
 * Per Product_spec.md Section 5.5 - Intelligent Questioning
 */

import { createLogger } from '../lib/logger'
import { generateUUID } from '../lib/uuid'
import { Notification, BrowserWindow } from 'electron'
import { showFloatingWindow, getFloatingWindow } from '../floating-window'
import { EventEmitter } from 'events'
import type {
  LocalQuestion,
  QuestionWithCapture,
  CreateQuestionParams,
  AnswerQuestionParams,
  QuestionQueryOptions,
  QuestionStats,
  QuestionMode
} from './types'
import * as database from './database'
import * as storageDatabase from '../storage/database'
import { getSessionAIOrchestrator } from '../ai/session-ai-orchestrator'
import type { AnsweredQuestion } from '../ai/prompts'

// ============================================================================
// Service State
// ============================================================================

let isInitialized = false
let expirationInterval: ReturnType<typeof setInterval> | null = null
let mainWindow: BrowserWindow | null = null

const log = createLogger('questions')

// Event emitter for question events
const questionEmitter = new EventEmitter()

// Expiration check interval (1 hour)
const EXPIRATION_CHECK_INTERVAL_MS = 60 * 60 * 1000

// ============================================================================
// Initialization
// ============================================================================

/**
 * Initialize the question service
 */
export function initQuestionService(window?: BrowserWindow): void {
  if (isInitialized) {
    log.debug('already initialized')
    return
  }

  if (window) {
    mainWindow = window
  }

  // Initialize database tables
  database.initQuestionDatabase()

  // Start background tasks
  startBackgroundTasks()

  isInitialized = true
  log.info('initialized')
}

/**
 * Set the main window reference for IPC events
 */
export function setMainWindow(window: BrowserWindow): void {
  mainWindow = window
}

/**
 * Shutdown the question service gracefully
 */
export function shutdownQuestionService(): void {
  if (!isInitialized) {
    return
  }

  // Stop background tasks
  stopBackgroundTasks()

  // Remove all event listeners
  questionEmitter.removeAllListeners()

  isInitialized = false
  log.info('shutdown complete')
}

// ============================================================================
// Background Tasks
// ============================================================================

function startBackgroundTasks(): void {
  // Check for expired questions
  expirationInterval = setInterval(() => {
    expireOldQuestions()
  }, EXPIRATION_CHECK_INTERVAL_MS)

  // Initial expiration check
  expireOldQuestions()
}

function stopBackgroundTasks(): void {
  if (expirationInterval) {
    clearInterval(expirationInterval)
    expirationInterval = null
  }
}

// ============================================================================
// Question Operations
// ============================================================================

/**
 * Create a new question
 */
export async function createQuestion(params: CreateQuestionParams): Promise<QuestionWithCapture | null> {
  log.info('creating question')

  // Check if questions are enabled (mode is not 'off')
  if (!shouldAskQuestion(params.userId)) {
    log.debug('skipping question - questions disabled')
    return null
  }

  const now = Date.now()
  const expiresIn = params.expiresIn || 24 // Default 24 hours
  const expiresAt = now + expiresIn * 60 * 60 * 1000

  const question: LocalQuestion = {
    id: await generateUUID(),
    user_id: params.userId,
    workflow_id: params.workflowId,
    analysis_id: params.analysisId || null,
    capture_id: params.captureId || null,
    question_text: params.questionText,
    suggested_answers: params.suggestedAnswers ? JSON.stringify(params.suggestedAnswers) : null,
    status: 'pending',
    answer: null,
    answered_at: null,
    created_at: now,
    expires_at: expiresAt,
    snoozed_until: null,
    source: 'local'
  }

  // Save to database
  database.insertQuestion(question)

  // Get capture data for the question
  const questionWithCapture = getQuestionWithCapture(question)

  // Emit event for new question
  questionEmitter.emit('new-question', questionWithCapture)

  // Send to renderer
  notifyRenderer('questions:new', questionWithCapture)

  // Show native notification
  showQuestionNotification(questionWithCapture)

  log.info({ questionId: question.id }, 'created question')
  return questionWithCapture
}

/**
 * Get pending questions for a user
 */
export function getPendingQuestions(
  userId: string,
  options: QuestionQueryOptions = {}
): QuestionWithCapture[] {
  const questions = database.getQuestions({
    userId,
    status: 'pending',
    limit: options.limit,
    offset: options.offset,
    includeSnoozed: options.includeSnoozed
  })

  return questions.map((q) => getQuestionWithCapture(q))
}

/**
 * Get a single question by ID
 */
export function getQuestion(questionId: string): QuestionWithCapture | null {
  const question = database.getQuestionById(questionId)
  if (!question) return null
  return getQuestionWithCapture(question)
}

/**
 * Answer a question
 */
export function answerQuestion(params: AnswerQuestionParams): boolean {
  const question = database.getQuestionById(params.questionId)
  if (!question) {
    log.warn({ questionId: params.questionId }, 'question not found')
    return false
  }

  if (question.status !== 'pending') {
    log.warn({ questionId: params.questionId }, 'question already processed')
    return false
  }

  const now = Date.now()
  database.updateQuestion(params.questionId, {
    status: 'answered',
    answer: params.answer,
    answered_at: now
  })

  // Emit event
  questionEmitter.emit('question-answered', params.questionId, params.answer)

  // Notify renderer
  notifyRenderer('questions:answered', { questionId: params.questionId, answer: params.answer })
  notifyRenderer('questions:updated', null)

  // For cloud questions (from MCP agents), sync the answer back immediately
  if (question.source === 'cloud') {
    syncCloudQuestionAnswer(params.questionId, params.answer, now).catch((error) => {
      log.error({ err: error }, 'failed to sync cloud answer')
    })
  }

  log.info({ questionId: params.questionId }, 'answered question')
  return true
}

/**
 * Sync a cloud question's answer back to the backend
 */
async function syncCloudQuestionAnswer(questionId: string, answer: string, answeredAt: number): Promise<void> {
  try {
    const { getSyncService } = await import('../sync/service')
    const syncService = getSyncService()
    await syncService.syncQuestionUpdate(questionId, {
      status: 'answered',
      answer,
      answeredAt: new Date(answeredAt).toISOString(),
    })
    log.info({ questionId }, 'cloud answer synced back')
  } catch (error) {
    log.error({ err: error, questionId }, 'failed to sync cloud answer back')
  }
}

/**
 * Sync a cloud question's dismissal back to the backend
 */
async function syncCloudQuestionDismissal(questionId: string): Promise<void> {
  try {
    const { getSyncService } = await import('../sync/service')
    const syncService = getSyncService()
    await syncService.syncQuestionUpdate(questionId, {
      status: 'dismissed',
    })
    log.info({ questionId }, 'cloud dismissal synced back')
  } catch (error) {
    log.error({ err: error, questionId }, 'failed to sync cloud dismissal back')
  }
}

/**
 * Dismiss a question
 */
export function dismissQuestion(questionId: string): boolean {
  const question = database.getQuestionById(questionId)
  if (!question) {
    log.warn({ questionId }, 'question not found')
    return false
  }

  if (question.status !== 'pending') {
    return false
  }

  database.updateQuestion(questionId, {
    status: 'dismissed'
  })

  // Notify renderer
  notifyRenderer('questions:updated', null)

  // For cloud questions, sync the dismissal back
  if (question.source === 'cloud') {
    syncCloudQuestionDismissal(questionId).catch(() => {})
  }

  log.info({ questionId }, 'dismissed question')
  return true
}

/**
 * Snooze a question for later
 */
export function snoozeQuestion(questionId: string, snoozeHours: number = 1): boolean {
  const question = database.getQuestionById(questionId)
  if (!question) {
    log.warn({ questionId }, 'question not found')
    return false
  }

  if (question.status !== 'pending') {
    return false
  }

  const snoozedUntil = Date.now() + snoozeHours * 60 * 60 * 1000
  database.updateQuestion(questionId, {
    snoozed_until: snoozedUntil
  })

  // Notify renderer
  notifyRenderer('questions:updated', null)

  log.info({ questionId, snoozedUntil: new Date(snoozedUntil).toISOString() }, 'snoozed question')
  return true
}

/**
 * Get question statistics for a user
 */
export function getQuestionStats(userId: string): QuestionStats {
  return database.getQuestionStats(userId)
}

/**
 * Get pending question count
 */
export function getPendingCount(userId: string): number {
  const stats = database.getQuestionStats(userId)
  return stats.pending
}

// ============================================================================
// Mode Checking
// ============================================================================

/**
 * Check if questions are enabled based on mode setting.
 *
 * Note: The analyzer now handles all mode-specific logic including:
 * - Minimum observation time requirements
 * - Mode-specific system prompts
 *
 * This function simply checks if the mode is not 'off'.
 * Daily limits have been removed in favor of mode-based behavior.
 */
export function shouldAskQuestion(_userId: string, mode?: QuestionMode): boolean {
  // Default to 'curious' mode if not specified
  const questionMode = mode || 'curious'

  // Only check if mode is 'off' - all other logic is in the analyzer
  return questionMode !== 'off'
}

// ============================================================================
// Prompt B Re-run After All Questions Resolved
// ============================================================================

/** Max age of a completed workflow eligible for Prompt B re-run (7 days). */
const RERUN_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000

/**
 * Check if all questions for a workflow are resolved (no pending ones left).
 * If so, and the workflow hasn't already been re-run, trigger Prompt B re-run
 * with whatever answered questions exist.
 */
export async function checkAndRerunPromptB(workflowId: string): Promise<void> {
  try {
    // 1. Get all questions for this workflow
    const questions = database.getQuestionsForWorkflow(workflowId)
    if (questions.length === 0) return

    // 2. If any questions are still pending, nothing to do yet
    const hasPending = questions.some((q) => q.status === 'pending')
    if (hasPending) return

    // 3. Check the workflow exists, is completed, and hasn't already been re-run
    const workflow = storageDatabase.getWorkflow(workflowId)
    if (!workflow) return
    if (workflow.status !== 'completed') return
    if (workflow.prompt_b_rerun === 1) return

    // 4. Only re-run for recent workflows (within 7 days)
    const age = Date.now() - workflow.ended_at!
    if (!workflow.ended_at || age > RERUN_MAX_AGE_MS) {
      log.debug({ workflowId, ageDays: Math.round(age / 86400000) }, 'workflow too old for Prompt B re-run')
      return
    }

    // 5. Gather answered questions
    const answeredQuestions: AnsweredQuestion[] = questions
      .filter((q) => q.status === 'answered' && q.answer)
      .map((q) => ({
        questionId: q.id,
        questionText: q.question_text,
        answer: q.answer!,
        answeredAt: q.answered_at ?? Date.now(),
        analysisId: q.analysis_id
      }))

    log.info({ workflowId, answeredCount: answeredQuestions.length }, 'all questions resolved, triggering Prompt B re-run')

    // 6. Trigger Prompt B re-run via the orchestrator
    await getSessionAIOrchestrator().rerunPromptB(workflowId, answeredQuestions)
  } catch (error) {
    log.error({ err: error }, 'error in checkAndRerunPromptB')
  }
}

// ============================================================================
// Question Expiration
// ============================================================================

/**
 * Expire old questions and check if workflows are ready for Prompt B re-run
 */
function expireOldQuestions(): void {
  const now = Date.now()
  const expiredQuestions = database.getExpiredQuestions(now)

  // Track affected workflows so we can check for Prompt B re-run
  const affectedWorkflowIds = new Set<string>()

  for (const question of expiredQuestions) {
    // Mark as expired
    database.updateQuestion(question.id, { status: 'expired' })

    // Emit event
    questionEmitter.emit('question-expired', question.id)

    if (question.workflow_id) {
      affectedWorkflowIds.add(question.workflow_id)
    }
    log.info({ questionId: question.id }, 'question expired')
  }

  if (expiredQuestions.length > 0) {
    // Notify renderer of updates
    notifyRenderer('questions:updated', null)
    log.info({ count: expiredQuestions.length }, 'expired questions')

    // Check each affected workflow for Prompt B re-run eligibility
    for (const workflowId of affectedWorkflowIds) {
      void checkAndRerunPromptB(workflowId).catch((error) => {
        log.error({ err: error, workflowId }, 'Prompt B re-run failed')
      })
    }
  }
}

// ============================================================================
// Native Notifications
// ============================================================================

/**
 * Show a native macOS notification for a question
 */
function showQuestionNotification(question: QuestionWithCapture): void {
  if (!Notification.isSupported()) {
    log.debug('notifications not supported')
    return
  }

  const notification = new Notification({
    title: 'Nimbus - Quick question',
    body: question.question_text,
    silent: false,
    // macOS specific options
    hasReply: false,
    actions: [
      { type: 'button', text: 'Answer' },
      { type: 'button', text: 'Later' }
    ]
  })

  notification.on('click', () => {
    // Open the answer panel in the app
    openAnswerPanel(question)
  })

  notification.on('action', (_event, index) => {
    if (index === 0) {
      // Answer button clicked
      openAnswerPanel(question)
    } else {
      // Later button clicked - snooze for 1 hour
      snoozeQuestion(question.id, 1)
    }
  })

  notification.show()
}

/**
 * Open the in-app answer panel for a question
 */
function openAnswerPanel(question: QuestionWithCapture): void {
  const floating = getFloatingWindow()
  if (floating && !floating.isDestroyed()) {
    showFloatingWindow({ focus: true })
    notifyRenderer('questions:show-panel', question)
    return
  }

  if (mainWindow) {
    mainWindow.webContents.send('questions:show-panel', question)
    mainWindow.show()
    mainWindow.focus()
    return
  }

  showFloatingWindow({ focus: true })
  notifyRenderer('questions:show-panel', question)
}

// ============================================================================
// IPC Helpers
// ============================================================================

/**
 * Notify the renderer process of an event
 */
function notifyRenderer(channel: string, data: unknown): void {
  const windows = BrowserWindow.getAllWindows()
  windows.forEach((window) => {
    if (!window.isDestroyed()) {
      window.webContents.send(channel, data)
    }
  })
}

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Convert a LocalQuestion to QuestionWithCapture (Question)
 */
function getQuestionWithCapture(question: LocalQuestion): QuestionWithCapture {
  // Parse suggested answers
  const suggestedAnswers = question.suggested_answers
    ? JSON.parse(question.suggested_answers)
    : undefined

  // Look up the triggering capture's screenshot if we have a capture_id
  let capture: QuestionWithCapture['capture']
  if (question.capture_id) {
    const captureRecord = storageDatabase.getCaptureById(question.capture_id)
    if (captureRecord) {
      let activeApp: { bundle_id: string | null; name: string; window_title: string } | undefined
      if (captureRecord.active_app) {
        try {
          activeApp = JSON.parse(captureRecord.active_app) as typeof activeApp
        } catch { /* ignore parse errors */ }
      }
      capture = {
        id: captureRecord.id,
        screenshot_path: captureRecord.screenshot_path || undefined,
        active_app: activeApp,
        timestamp: captureRecord.timestamp
      }
    }
  }

  return {
    id: question.id,
    user_id: question.user_id,
    workflow_id: question.workflow_id || undefined,
    analysis_id: question.analysis_id || undefined,
    capture_id: question.capture_id || undefined,
    question_text: question.question_text,
    suggested_answers: suggestedAnswers,
    status: question.status,
    answer: question.answer || undefined,
    answered_at: question.answered_at || undefined,
    created_at: question.created_at,
    expires_at: question.expires_at,
    source: question.source || 'local',
    capture,
  }
}

// ============================================================================
// Event Emitter Access
// ============================================================================

export function onNewQuestion(callback: (question: QuestionWithCapture) => void): () => void {
  questionEmitter.on('new-question', callback)
  return () => questionEmitter.off('new-question', callback)
}

export function onQuestionAnswered(
  callback: (questionId: string, answer: string) => void
): () => void {
  questionEmitter.on('question-answered', callback)
  return () => questionEmitter.off('question-answered', callback)
}

export function onQuestionExpired(callback: (questionId: string) => void): () => void {
  questionEmitter.on('question-expired', callback)
  return () => questionEmitter.off('question-expired', callback)
}

// ============================================================================
// Cloud Question Ingestion
// ============================================================================

/**
 * Ingest a question from the cloud (created by an MCP agent via nimbus_ask_user).
 * Inserts into local SQLite, notifies renderer, and shows a native notification.
 * Returns true if the question was new and inserted, false if it already existed.
 */
export function ingestCloudQuestion(params: {
  id: string
  userId: string
  questionText: string
  suggestedAnswers: string[] | null
  createdAt: string  // ISO string
  expiresAt: string | null  // ISO string
}): boolean {
  // Check if already exists locally (avoid duplicates on re-poll)
  if (database.questionExists(params.id)) {
    return false
  }

  const createdAtMs = new Date(params.createdAt).getTime()
  const expiresAtMs = params.expiresAt
    ? new Date(params.expiresAt).getTime()
    : createdAtMs + 24 * 60 * 60 * 1000 // Default 24h

  const question: LocalQuestion = {
    id: params.id,
    user_id: params.userId,
    workflow_id: null,  // MCP agent questions have no workflow
    analysis_id: null,
    capture_id: null,
    question_text: params.questionText,
    suggested_answers: params.suggestedAnswers ? JSON.stringify(params.suggestedAnswers) : null,
    status: 'pending',
    answer: null,
    answered_at: null,
    created_at: createdAtMs,
    expires_at: expiresAtMs,
    snoozed_until: null,
    source: 'cloud',
  }

  database.insertQuestion(question)

  const questionWithCapture = getQuestionWithCapture(question)

  // Emit event for new question
  questionEmitter.emit('new-question', questionWithCapture)

  // Send to renderer
  notifyRenderer('questions:new', questionWithCapture)

  // Show native notification
  showQuestionNotification(questionWithCapture)

  log.info({ questionId: params.id }, 'ingested cloud question')
  return true
}

// ============================================================================
// Mock Question Creation (for testing)
// ============================================================================

/**
 * Create a mock question for testing purposes
 */
export async function createMockQuestion(
  userId: string
): Promise<QuestionWithCapture | null> {
  const mockText = 'What were you doing in Safari?'
  const mockSuggestions = ['Browsing the web', 'Submitting homework', 'Checking email', 'Shopping']

  return createQuestion({
    userId,
    workflowId: 'mock-workflow-' + (await generateUUID()),
    questionText: mockText,
    suggestedAnswers: mockSuggestions,
  })
}
