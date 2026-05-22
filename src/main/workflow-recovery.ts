/**
 * Workflow Recovery State Machine
 *
 * Handles recovery of workflows stuck in 'processing' or 'recording' state
 * after app crashes, force quits, or unexpected shutdowns.
 * - 'recording' workflows: force quit before stopRecording() ran
 * - 'processing' workflows: quit/crash after stopRecording() but before Prompt B finished
 */

import { sessionManager } from './ai/session'
import { getSessionAIService } from './ai/session-ai-service'
import { markSessionAutoNamed } from './auto-name-tracking'
import * as database from './storage/database'
import { LocalWorkflow } from './storage/types'
import type { AnalysisRecord, AnsweredQuestion, CaptureReference } from '../shared/types'
import { readFile } from 'fs/promises'
import { decryptIfNeeded } from './storage/encryption'
import { calculateFrameHash, getScreenDimensions } from './capture/screen-capture'

// ============================================================================
// Types
// ============================================================================

export type RecoveryAction = 
  | 'prompt_b_complete'
  | 'mark_error'           // Unrecoverable data corruption
  | 'no_action'            // Nothing needed (already being processed)

export interface RecoveryState {
  workflowId: string
  action: RecoveryAction
  reason: string
  captureCount: number
  analysisCount: number
  details?: Record<string, unknown>
}

export interface RecoveryResult {
  workflowId: string
  action: RecoveryAction
  success: boolean
  message: string
  error?: string
}

// ============================================================================
// Recovery Configuration
// ============================================================================

/** Maximum age of a processing workflow before it's marked as error (30 minutes) */
const MAX_PROCESSING_AGE_MS = 30 * 60 * 1000

/** Minimum captures required for Prompt B to work */
const MIN_CAPTURES_FOR_PROMPT_B = 1

/** Minimum analyses required for Prompt B to work */
const MIN_ANALYSES_FOR_PROMPT_B = 1

/** Set to track workflows currently being recovered (prevent duplicate recovery) */
const recoveryInProgress = new Set<string>()

/** Set to track workflows that have been recovered this session (prevent double Prompt B) */
const recoveredThisSession = new Set<string>()

// ============================================================================
// Recovery Detection
// ============================================================================

/**
 * Detect the actual state of a processing workflow and determine what action is needed.
 */
export function detectRecoveryState(workflow: LocalWorkflow): RecoveryState {
  const workflowId = workflow.id
  
  // Get actual counts from database
  const captureCount = database.getCaptureCountForWorkflow(workflowId)
  const analysisCount = database.getAnalysisCountForWorkflow(workflowId)
  
  // Check if workflow is too old (likely stuck)
  const processingAge = Date.now() - (workflow.ended_at ?? workflow.started_at)
  const isStale = processingAge > MAX_PROCESSING_AGE_MS
  
  // Check if already being recovered
  if (recoveryInProgress.has(workflowId)) {
    return {
      workflowId,
      action: 'no_action',
      reason: 'Recovery already in progress',
      captureCount,
      analysisCount
    }
  }
  
  // Check if already recovered this session
  if (recoveredThisSession.has(workflowId)) {
    return {
      workflowId,
      action: 'no_action',
      reason: 'Already recovered this session',
      captureCount,
      analysisCount
    }
  }
  
  // Check for data corruption
  if (captureCount === 0 && workflow.capture_count > 0) {
    return {
      workflowId,
      action: 'mark_error',
      reason: 'Captures missing but workflow reports captures exist (data corruption)',
      captureCount,
      analysisCount,
      details: { expectedCaptures: workflow.capture_count, actualCaptures: captureCount }
    }
  }
  
  // Analyses are required for Prompt B.
  if (captureCount >= MIN_CAPTURES_FOR_PROMPT_B && analysisCount === 0) {
    return {
      workflowId,
      action: 'mark_error',
      reason: `Missing analyses (${analysisCount}/${captureCount}) for workflow recovery`,
      captureCount,
      analysisCount,
      details: { missingAnalyses: captureCount - analysisCount }
    }
  }
  
  // Check if analyses are done but Prompt B hasn't run
  if (analysisCount >= MIN_ANALYSES_FOR_PROMPT_B && analysisCount >= workflow.analysis_count) {
    return {
      workflowId,
      action: 'prompt_b_complete',
      reason: `Analyses complete (${analysisCount}). Need to run Prompt B.`,
      captureCount,
      analysisCount
    }
  }
  
  // Check for stale processing workflows
  if (isStale) {
    // Check if it's a genuine issue or just slow processing
    if (captureCount === 0) {
      return {
        workflowId,
        action: 'mark_error',
        reason: `Stale processing workflow (${Math.round(processingAge / 60000)}min old) with no captures`,
        captureCount,
        analysisCount
      }
    }
    
    if (analysisCount === 0) {
      return {
        workflowId,
        action: 'mark_error',
        reason: `Stale processing workflow (${Math.round(processingAge / 60000)}min old) with no analyses`,
        captureCount,
        analysisCount
      }
    }
    
    // Has captures and analyses, try Prompt B
    return {
      workflowId,
      action: 'prompt_b_complete',
      reason: `Stale processing workflow (${Math.round(processingAge / 60000)}min old). Attempting Prompt B completion.`,
      captureCount,
      analysisCount
    }
  }
  
  // Default: no action needed
  return {
    workflowId,
    action: 'no_action',
    reason: 'Workflow appears to be processing normally',
    captureCount,
    analysisCount
  }
}

// ============================================================================
// Recovery Actions
// ============================================================================

/**
 * Recover a single workflow based on its detected state.
 */
export async function recoverWorkflow(workflow: LocalWorkflow): Promise<RecoveryResult> {
  const state = detectRecoveryState(workflow)
  const workflowId = workflow.id
  
  console.log(`[WorkflowRecovery] Detected state for ${workflowId}:`, state)
  
  // Mark as in progress
  recoveryInProgress.add(workflowId)
  
  try {
    switch (state.action) {
      case 'prompt_b_complete':
        return await handlePromptBCompletion(workflow, state)
        
      case 'mark_error':
        return await handleMarkError(workflow, state)
        
      case 'no_action':
        return {
          workflowId,
          action: 'no_action',
          success: true,
          message: state.reason
        }
        
      default:
        return {
          workflowId,
          action: state.action,
          success: false,
          message: 'Unknown recovery action',
          error: 'Unknown action type'
        }
    }
  } finally {
    recoveryInProgress.delete(workflowId)
  }
}

/**
 * Handle Prompt B completion: Run the final session processing.
 * Idempotent - safe to call multiple times.
 */
async function handlePromptBCompletion(
  workflow: LocalWorkflow,
  _state: RecoveryState
): Promise<RecoveryResult> {
  const workflowId = workflow.id
  
  // CRITICAL: Check if Prompt B has already been run for this workflow
  // This prevents double-processing which could corrupt task data
  if (recoveredThisSession.has(workflowId)) {
    return {
      workflowId,
      action: 'prompt_b_complete',
      success: true,
      message: 'Prompt B already completed this session (idempotency guard)'
    }
  }
  
  // Skip if a recording is currently active — the AI service is in use
  // and restoring this workflow would clobber the active session's state.
  // The workflow stays in 'processing' and will be recovered on next launch.
  if (sessionManager.isActive()) {
    console.log(`[WorkflowRecovery] Deferring ${workflowId} — recording in progress`)
    return {
      workflowId,
      action: 'no_action',
      success: true,
      message: 'Deferred — recording in progress'
    }
  }

  console.log(`[WorkflowRecovery] Starting Prompt B completion for ${workflowId}`)

  try {
    // Check if task_executions already exist (Prompt B already ran)
    const db = database.getDatabase()
    const existingExecutions = db.prepare(
      'SELECT COUNT(*) as count FROM task_executions WHERE workflow_id = ?'
    ).get(workflowId) as { count: number }
    
    if (existingExecutions.count > 0) {
      // We cannot safely assume the workflow is fully finalized if it is still in
      // processing state and has partial derived rows. Mark explicit error to
      // avoid silent double-processing / data corruption.
      const message =
        `Recovery halted: workflow has ${existingExecutions.count} existing task execution row(s) while still processing. ` +
        'Automatic completion is blocked to prevent duplicate or partial Prompt B results.'
      console.error(`[WorkflowRecovery] ${message} (${workflowId})`)
      database.updateWorkflow(workflowId, {
        status: 'error',
        error_message: message
      })

      return {
        workflowId,
        action: 'mark_error',
        success: false,
        message
      }
    }
    
    // Restore workflow to session manager and hydrate persisted runtime state.
    const restoredState = sessionManager.restoreWorkflow(workflow)
    if (!restoredState) {
      throw new Error('Failed to restore workflow to session manager')
    }

    await hydrateRecoveredSessionRuntimeState(workflowId)

    // Mark as auto-named so Prompt B can generate a name.
    // The in-memory tracking set is empty after restart.
    markSessionAutoNamed(workflowId)

    // Get the AI service
    const aiService = getSessionAIService()
    await aiService.initializeApiKey()
    await aiService.start(restoredState.questionMode)
    
    // Run Prompt B
    await aiService.processSessionEnd()
    
    // Mark as recovered this session
    recoveredThisSession.add(workflowId)
    
    return {
      workflowId,
      action: 'prompt_b_complete',
      success: true,
      message: 'Prompt B completed successfully'
    }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error)
    console.error(`[WorkflowRecovery] Prompt B completion failed for ${workflowId}:`, errorMessage)
    
    // Mark as error so we don't keep retrying indefinitely
    database.updateWorkflow(workflowId, {
      status: 'error',
      error_message: `Recovery failed: ${errorMessage}`
    })
    
    return {
      workflowId,
      action: 'prompt_b_complete',
      success: false,
      message: 'Prompt B completion failed',
      error: errorMessage
    }
  }
}

/**
 * Handle unrecoverable error state.
 */
async function handleMarkError(
  workflow: LocalWorkflow,
  recoveryState: RecoveryState
): Promise<RecoveryResult> {
  const workflowId = workflow.id
  
  console.log(`[WorkflowRecovery] Marking workflow ${workflowId} as error:`, recoveryState.reason)
  
  // Update workflow status to error
  database.updateWorkflow(workflowId, {
    status: 'error',
    error_message: `Recovery failed: ${recoveryState.reason}`
  })
  
  // Log telemetry
  console.error(`[WorkflowRecovery] Unrecoverable workflow ${workflowId}:`, {
    reason: recoveryState.reason,
    captureCount: recoveryState.captureCount,
    analysisCount: recoveryState.analysisCount,
    details: recoveryState.details
  })
  
  return {
    workflowId,
    action: 'mark_error',
    success: true,
    message: `Marked as error: ${recoveryState.reason}`
  }
}

async function hydrateRecoveredSessionRuntimeState(workflowId: string): Promise<void> {
  const captures = await buildCaptureReferencesForWorkflow(workflowId)
  const analyses = buildAnalysisRecordsForWorkflow(workflowId)
  const answeredQuestions = buildAnsweredQuestionsForWorkflow(workflowId)
  sessionManager.setSessionRuntimeData(workflowId, {
    captures,
    analyses,
    answeredQuestions
  })
}

async function buildCaptureReferencesForWorkflow(workflowId: string): Promise<CaptureReference[]> {
  const captures = database.getCapturesForWorkflow(workflowId)
  const sortedCaptures = captures.sort((a, b) => {
    const aPos = a.position ?? 0
    const bPos = b.position ?? 0
    if (aPos !== bPos) return aPos - bPos
    return a.timestamp - b.timestamp
  })

  const screenDimensions = getScreenDimensions()
  const refs: CaptureReference[] = []

  for (const capture of sortedCaptures) {
    if (!capture.screenshot_path) {
      continue
    }

    let hash = ''
    try {
      const rawScreenshot = await readFile(capture.screenshot_path)
      // Decrypt if encrypted (backward compatible with legacy unencrypted files)
      const screenshot = decryptIfNeeded(rawScreenshot)
      hash = calculateFrameHash(screenshot)
    } catch {
      // Keep deterministic fallback so recovery can proceed when a file is missing.
      hash = `missing:${capture.id}`
    }

    refs.push({
      id: capture.id,
      position: capture.position ?? refs.length + 1,
      timestamp: capture.timestamp,
      screenshotPath: capture.screenshot_path,
      activeApp: parseActiveApp(capture.active_app),
      activeUrl: capture.active_url ?? undefined,
      triggerType: capture.trigger_type,
      mousePosition: parseMousePosition(capture.mouse_position),
      keyboardModifiers: [],
      screenDimensions,
      screenshotHash: hash
    })
  }

  return refs
}

function buildAnalysisRecordsForWorkflow(workflowId: string): AnalysisRecord[] {
  const analyses = database.getAnalysesForWorkflow(workflowId)
  const sorted = analyses.sort((a, b) => a.position - b.position)
  return sorted.map((analysis) => {
    const parsedContext = safeJsonParse<{ captureIds?: string[]; totalCaptures?: number; sessionElapsed?: string }>(
      analysis.input_context
    )
    const parsedTokens = safeJsonParse<{ input?: number; output?: number; total?: number }>(
      analysis.tokens_used
    )

    return {
      id: analysis.id,
      captureId: analysis.capture_id,
      position: analysis.position,
      rawResponse: analysis.raw_response,
      understanding: analysis.understanding,
      confidence: analysis.confidence,
      understandingChanged: analysis.understanding_changed === 1,
      question: null,
      inputContext: {
        captureIds: parsedContext.captureIds ?? [],
        totalCaptures: parsedContext.totalCaptures ?? 0,
        sessionElapsed: parsedContext.sessionElapsed ?? ''
      },
      latencyMs: analysis.latency_ms,
      tokensUsed: {
        input: parsedTokens.input ?? 0,
        output: parsedTokens.output ?? 0,
        total: parsedTokens.total ?? 0
      },
      createdAt: analysis.created_at
    }
  })
}

function buildAnsweredQuestionsForWorkflow(workflowId: string): AnsweredQuestion[] {
  const questions = database.getQuestionsForWorkflow(workflowId)
  return questions
    .filter((q) => q.status === 'answered' && q.answer)
    .map((q) => ({
      questionId: q.id,
      questionText: q.question_text,
      answer: q.answer!,
      answeredAt: q.answered_at ?? q.created_at
    }))
}

function parseActiveApp(value: string | null): CaptureReference['activeApp'] {
  const fallback: CaptureReference['activeApp'] = {
    bundleId: '',
    name: 'Unknown',
    windowTitle: ''
  }

  if (!value) return fallback
  const parsed = safeJsonParse<{ bundle_id?: string | null; name?: string; window_title?: string }>(value)
  return {
    bundleId: parsed.bundle_id ?? '',
    name: parsed.name ?? 'Unknown',
    windowTitle: parsed.window_title ?? ''
  }
}

function parseMousePosition(value: string | null): CaptureReference['mousePosition'] {
  if (!value) return undefined
  const parsed = safeJsonParse<{ x?: number; y?: number }>(value)
  if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
    return { x: parsed.x, y: parsed.y }
  }
  return undefined
}

function safeJsonParse<T extends Record<string, unknown>>(value: string | null): T {
  if (!value) return {} as T
  try {
    return JSON.parse(value) as T
  } catch {
    return {} as T
  }
}

// ============================================================================
// Main Recovery Function
// ============================================================================

/**
 * Run recovery on all stuck workflows. Called on app startup.
 *
 * Phase 1: Transition any 'recording' workflows to 'processing'.
 *   These are from force quit / crash where stopRecording() never ran.
 * Phase 2: Recover all 'processing' workflows (including freshly transitioned ones).
 */
export async function runWorkflowRecovery(): Promise<RecoveryResult[]> {
  console.log('[WorkflowRecovery] Starting workflow recovery scan...')

  // Phase 1: Transition stuck 'recording' workflows to 'processing'
  const recordingWorkflows = database.getRecordingWorkflows()

  for (const workflow of recordingWorkflows) {
    console.log(`[WorkflowRecovery] Found stuck recording workflow: ${workflow.id}`)

    const endedAt = workflow.ended_at ?? Date.now()
    database.updateWorkflow(workflow.id, {
      status: 'processing',
      ended_at: endedAt
    })

    // Close the corresponding task_session if it's still open
    database.endTaskSessionIfOpen(workflow.id)

    console.log(`[WorkflowRecovery] Transitioned recording workflow ${workflow.id} to processing`)
  }

  // Phase 2: Recover all 'processing' workflows
  const processingWorkflows = database.getProcessingWorkflows()

  if (processingWorkflows.length === 0) {
    console.log('[WorkflowRecovery] No workflows to recover')
    return []
  }

  console.log(`[WorkflowRecovery] Found ${processingWorkflows.length} workflow(s) in processing state`)

  const results: RecoveryResult[] = []

  for (const workflow of processingWorkflows) {
    const result = await recoverWorkflow(workflow)
    results.push(result)

    // Log result
    if (result.success) {
      console.log(`[WorkflowRecovery] ✓ ${workflow.id}: ${result.message}`)
    } else {
      console.error(`[WorkflowRecovery] ✗ ${workflow.id}: ${result.message}`, result.error)
    }
  }

  const successCount = results.filter(r => r.success).length
  console.log(`[WorkflowRecovery] Recovery complete: ${successCount}/${results.length} workflows recovered`)

  return results
}

/**
 * Check if a workflow has been recovered this session.
 * Used by other services to prevent duplicate processing.
 */
export function isWorkflowRecovered(workflowId: string): boolean {
  return recoveredThisSession.has(workflowId)
}

/**
 * Get the set of workflows currently being recovered.
 */
export function getRecoveryInProgress(): ReadonlySet<string> {
  return recoveryInProgress
}
