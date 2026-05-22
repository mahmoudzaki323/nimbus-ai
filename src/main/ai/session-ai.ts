/**
 * Real-Time AI Service & Session-End Processing
 *
 * Orchestrates AI API calls during and after recording sessions.
 * - During session: Prompt A calls with sliding window of screenshots
 * - Session end: Prompt B call to organize into tasks, steps, platforms
 *
 * This is the core intelligence layer — it decides when to call the AI,
 * what to send, and what to do with the response.
 *
 * Depends on:
 * - AIClient (ai-client.ts) for API calls
 * - SessionManager (session.ts) for session state
 * - Database (storage/database.ts) for persistence
 * - Prompts (prompts.ts) for prompt templates and parsers
 */

import { randomUUID } from 'crypto'
import { readFile } from 'fs/promises'
import { net, BrowserWindow } from 'electron'
import { decryptIfNeeded } from '../storage/encryption'
import { createLogger } from '../lib/logger'
import { trackEvent } from '../lib/analytics'

const log = createLogger('session-ai')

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

import {
  AIClient,
  AIProxyClient,
  AIAuthError,
  AIRateLimitError,
  AIQuotaExceededError,
  AIApiError,
  calculateCostCents,
  getActiveProviderConfig
} from './ai-client'
import { getModelForPromptA, getModelForPromptB, refreshModelConfig, startModelConfigRefresh, stopModelConfigRefresh } from './model-config'
import { sessionManager } from './session'
import type { CaptureReference, AnalysisRecord, AnsweredQuestion } from './session'
import {
  buildPromptASystem,
  buildPromptAFirstCall,
  buildPromptASubsequentCall,
  buildPromptBSystem,
  buildPromptBMessage,
  buildPlatformUpdateMessage,
  buildTaskMatchingMessage,
  parsePromptAResponse,
  parsePromptBResponse,
  parseTaskMatchingResponse
} from './prompts'
import type { CaptureWithScreenshot, QuestionMode, PromptBTask, PromptBResponse } from './prompts'
import * as database from '../storage/database'
import { isSessionAutoNamed, clearAutoNamedTracking } from '../auto-name-tracking'
import { isAppAllowed } from '../capture/privacy-filter'
import { BROWSER_BUNDLE_IDS } from '../capture/types'

// Set of known browser bundle IDs for O(1) lookup
const BROWSER_BUNDLE_ID_SET = new Set(Object.values(BROWSER_BUNDLE_IDS))
import { getAiKeyManager } from '../sync/ai-key-manager'
import { getCurrentUser } from '../auth'

// ============================================================================
// Configuration
// ============================================================================

/** Delay before the first Prompt A call (ms) */
const INITIAL_DELAY_MS = 30_000

/** Number of recent screenshots to include in subsequent Prompt A calls */
const SLIDING_WINDOW_SIZE = 5

/** Number of captures to accumulate before triggering a Prompt A call */
const CAPTURES_PER_ANALYSIS = 5

/** Reduced window size when token limit is exceeded */
const REDUCED_WINDOW_SIZE = 3

/** Pause duration after repeated failures (ms) */
const FAILURE_PAUSE_MS = 60_000

/** Max consecutive failures before pausing */
const MAX_CONSECUTIVE_FAILURES = 3

/** API key refresh interval (ms) — 24 hours */
const KEY_REFRESH_INTERVAL_MS = 24 * 60 * 60 * 1000

/** Question expiry duration (ms) — 24 hours */
const QUESTION_EXPIRY_MS = 24 * 60 * 60 * 1000

// ============================================================================
// Types
// ============================================================================

export type AIServiceStatus = 'idle' | 'analyzing' | 'processing_session'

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

// ============================================================================
// SessionAIService
// ============================================================================

export class SessionAIService {
  private aiClient: AIClient | AIProxyClient | null = null
  /** Direct AI client for Prompt B — bypasses API Gateway 29s timeout. */
  private directAiClient: AIClient | null = null
  private status: AIServiceStatus = 'idle'
  private questionMode: QuestionMode = 'curious'

  // Concurrency control: only 1 AI call at a time
  private limit: UploadLimit | null = null
  private isLimitInitialized = false

  // Session state
  private sessionStartedAt = 0
  private initialDelayTimer: ReturnType<typeof setTimeout> | null = null
  private firstCallFired = false
  private lastAnalyzedHash: string | null = null
  private lastAnalyzedPosition: number = -1
  private consecutiveFailures = 0
  private pauseTimer: ReturnType<typeof setTimeout> | null = null
  private isPaused = false
  private currentWindowSize = SLIDING_WINDOW_SIZE
  private capturesSinceLastAnalysis = 0
  private promptACallCount = 0
  private totalTokensUsed = 0

  // Answered questions since last Prompt A call
  private pendingAnsweredQuestions: AnsweredQuestion[] = []

  // API key management
  private apiKey: string | null = null
  private keyRefreshTimer: ReturnType<typeof setInterval> | null = null

  // Cached user ID — fetched once at session start, avoids repeated getCurrentUser() calls
  private cachedUserId: string | null = null

  // ============================================================================
  // Public Interface
  // ============================================================================

  /**
   * Initialize the p-limit concurrency controller.
   * Must be called before using this.limit.
   */
  async initializeLimit(): Promise<void> {
    if (!this.isLimitInitialized) {
      const pLimit = await getPLimit()
      this.limit = pLimit(1)
      this.isLimitInitialized = true
    }
  }

  /**
   * Start AI processing for a new session.
   * Resets internal state and begins the 30-second initial delay.
   */
  async start(questionMode: QuestionMode): Promise<void> {
    await this.initializeLimit()
    this.resetState()
    this.questionMode = questionMode
    this.sessionStartedAt = Date.now()
    this.status = 'idle'

    // Cache user ID once at session start to avoid repeated getCurrentUser() network calls
    const user = await getCurrentUser().catch(() => null)
    this.cachedUserId = user?.id ?? null

    log.info({ questionMode }, 'session AI started')

    // Wait 30 seconds before the first Prompt A call
    this.initialDelayTimer = setTimeout(() => {
      this.initialDelayTimer = null
      this.fireFirstCall()
    }, INITIAL_DELAY_MS)
  }

  /**
   * Process a new capture (called by session manager / capture engine).
   * Accumulates captures and triggers a Prompt A call every CAPTURES_PER_ANALYSIS captures.
   */
  onCapture(capture: CaptureReference): void {
    // Before the first call, captures accumulate naturally in the session state.
    if (!this.firstCallFired) {
      return
    }

    // Deduplication gate: skip if same screenshot hash as last analyzed
    if (capture.screenshotHash === this.lastAnalyzedHash) {
      log.debug({ captureId: capture.id }, 'skipping duplicate capture')
      return
    }

    if (this.isPaused) {
      log.debug({ captureId: capture.id }, 'AI paused, queuing capture')
      return
    }

    this.capturesSinceLastAnalysis++

    // Only trigger analysis every N captures
    if (this.capturesSinceLastAnalysis < CAPTURES_PER_ANALYSIS) {
      return
    }

    this.capturesSinceLastAnalysis = 0
    // Queue the analysis (concurrency-controlled — only 1 at a time)
    if (this.limit) {
      this.limit(() => this.processPromptA())
    } else {
      log.warn('limit not initialized, skipping analysis')
    }
  }

  /**
   * Notify that a question was answered (to include in next Prompt A call).
   */
  onQuestionAnswered(question: AnsweredQuestion): void {
    this.pendingAnsweredQuestions.push(question)
  }

  /**
   * Trigger session-end processing (Prompt B).
   * Waits for any in-flight Prompt A call to complete, then runs Prompt B.
   */
  async processSessionEnd(): Promise<void> {
    const sessionAtStop = sessionManager.getState()
    if (!sessionAtStop) {
      return
    }
    const targetSessionId = sessionAtStop.id

    this.status = 'processing_session'
    sendToRenderer('ai:statusChange', this.status)

    // Cancel the initial delay if it hasn't fired yet
    if (this.initialDelayTimer) {
      clearTimeout(this.initialDelayTimer)
      this.initialDelayTimer = null
    }

    // Wait for any in-flight Prompt A call to complete
    // p-limit ensures only 1 call runs at a time. We queue a no-op to wait for it.
    if (this.limit) {
      await this.limit(() => Promise.resolve())
    }

    try {
      await this.firePromptB(targetSessionId)
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unknown error during session-end processing'
      log.error({ err: msg }, 'Prompt B failed')
      sessionManager.error(msg, targetSessionId)
    }
  }

  /**
   * Re-run Prompt B for a completed workflow using DB-persisted state.
   * Called when all questions for a session are resolved after session end.
   * Reconstructs analyses + answered questions from the database and re-runs
   * Prompt B to produce better task/step/platform output.
   */
  async rerunPromptBForWorkflow(workflowId: string, answeredQuestions: AnsweredQuestion[]): Promise<void> {
    await this.initializeLimit()

    if (!this.aiClient) {
      await this.refreshApiKey()
    }

    if (!this.aiClient) {
      log.error('cannot re-run Prompt B — no AI client available')
      return
    }

    // Load analyses from SQLite
    const dbAnalyses = database.getAnalysesForWorkflow(workflowId)
    if (dbAnalyses.length === 0) {
      log.debug({ workflowId }, 'no analyses found for workflow, skipping Prompt B re-run')
      return
    }

    // Load the workflow record for metadata
    const workflow = database.getWorkflow(workflowId)
    if (!workflow) {
      log.error({ workflowId }, 'workflow not found for Prompt B re-run')
      return
    }

    // Convert DB analyses to the AnalysisRecord shape expected by buildPromptBMessage
    const analyses: AnalysisRecord[] = dbAnalyses.map((a) => {
      let inputContext: AnalysisRecord['inputContext']
      try {
        inputContext = JSON.parse(a.input_context)
      } catch {
        inputContext = { captureIds: [], totalCaptures: 0, sessionElapsed: '' }
      }
      let tokensUsed: AnalysisRecord['tokensUsed']
      try {
        tokensUsed = JSON.parse(a.tokens_used)
      } catch {
        tokensUsed = { input: 0, output: 0, total: 0 }
      }
      return {
        id: a.id,
        captureId: a.capture_id,
        position: a.position,
        rawResponse: a.raw_response,
        understanding: a.understanding,
        confidence: a.confidence,
        understandingChanged: Boolean(a.understanding_changed),
        inputContext,
        latencyMs: a.latency_ms,
        tokensUsed,
        createdAt: a.created_at
      }
    })

    // Load captures for processPromptBResults
    const dbCaptures = database.getCapturesForWorkflow(workflowId)
    const captures: CaptureReference[] = dbCaptures.map((c) => {
      let bundleId = ''
      let appName = ''
      let windowTitle = ''
      if (c.active_app) {
        try {
          const parsed = JSON.parse(c.active_app) as Record<string, string>
          bundleId = parsed.bundleId ?? parsed.bundle_id ?? ''
          appName = parsed.name ?? ''
          windowTitle = parsed.windowTitle ?? parsed.window_title ?? ''
        } catch { /* use defaults */ }
      }
      return {
        id: c.id,
        position: c.position ?? 0,
        timestamp: c.timestamp,
        screenshotPath: c.screenshot_path ?? '',
        activeApp: { bundleId, name: appName, windowTitle },
        activeUrl: c.active_url ?? undefined,
        triggerType: c.trigger_type,
        screenDimensions: { width: 0, height: 0, scale: 1 },
        screenshotHash: ''
      } as CaptureReference
    })

    const duration = this.formatElapsed(
      (workflow.ended_at || Date.now()) - workflow.started_at
    )

    // Build Prompt B with the complete Q&A context
    const systemPrompt = buildPromptBSystem()
    const { messages } = buildPromptBMessage({
      analyses,
      answeredQuestions,
      duration,
      captureCount: workflow.capture_count,
      captures,
      sessionStartedAt: workflow.started_at
    })

    log.info({ workflowId, answeredQuestions: answeredQuestions.length }, 're-running Prompt B for workflow')

    // Use p-limit to respect single-AI-call concurrency
    const runPromptB = async (): Promise<void> => {
      // Lazy-init direct client (bypasses API Gateway 29s timeout)
      if (!this.directAiClient) {
        try {
          const directKey = await getAiKeyManager().getDirectKey()
          if (directKey) {
            this.directAiClient = new AIClient(directKey)
            log.info('direct AI client initialized for Prompt B')
          }
        } catch {
          // Fall through to proxy
        }
      }
      const client = this.directAiClient ?? this.aiClient!
      const result = await client.analyze({
        systemPrompt,
        messages,
        responseFormat: 'json'
      })

      const parsed = parsePromptBResponse(result.content)

      // Track API usage
      this.trackApiUsage(
        'prompt_b_rerun',
        result.usage,
        result.latencyMs,
        workflow.capture_count,
        true
      )

      log.info({ tasks: parsed.tasks.length, tokens: result.usage.totalTokens, latencyMs: result.latencyMs }, 'Prompt B re-run complete')

      // Process the results (task matching will UPDATE existing records, not duplicate)
      await this.processPromptBResults(parsed.tasks, {
        id: workflowId,
        captures,
        startedAt: workflow.started_at,
        endedAt: workflow.ended_at ?? undefined
      })

      // Update the workflow summary if Prompt B produced one
      if (parsed.summary) {
        database.updateWorkflow(workflowId, {
          summary: parsed.summary
        })
      }

      // Mark as re-run so it doesn't happen again
      database.updateWorkflow(workflowId, {
        prompt_b_rerun: 1
      })

      sendToRenderer('session:prompt-b-rerun', { workflowId })
    }

    if (this.limit) {
      await this.limit(runPromptB)
    } else {
      await runPromptB()
    }
  }

  /**
   * Stop and clean up. Resets all internal state.
   */
  stop(): void {
    if (this.initialDelayTimer) {
      clearTimeout(this.initialDelayTimer)
      this.initialDelayTimer = null
    }
    if (this.pauseTimer) {
      clearTimeout(this.pauseTimer)
      this.pauseTimer = null
    }
    this.resetState()
    log.info('session AI stopped')
  }

  /**
   * Get current status.
   */
  getStatus(): AIServiceStatus {
    return this.status
  }

  // ============================================================================
  // API Key Management
  // ============================================================================

  /**
   * Initialize the AI client with an API key.
   * Fetches the key from the backend and sets up a refresh timer.
   */
  async initializeApiKey(): Promise<void> {
    await this.refreshApiKey()

    // Set up periodic refresh every 24 hours
    this.keyRefreshTimer = setInterval(() => {
      if (!net.isOnline()) return
      this.refreshApiKey().catch((err) => {
        log.error({ err }, 'API key refresh failed')
      })
    }, KEY_REFRESH_INTERVAL_MS)
  }

  /**
   * Clean up the API key refresh timer.
   */
  destroyApiKey(): void {
    if (this.keyRefreshTimer) {
      clearInterval(this.keyRefreshTimer)
      this.keyRefreshTimer = null
    }
    stopModelConfigRefresh()
    this.aiClient = null
    this.directAiClient = null
    this.apiKey = null
  }

  // ============================================================================
  // Private: API Key
  // ============================================================================

  private async refreshApiKey(): Promise<void> {
    try {
      const aiKeyManager = getAiKeyManager()
      const { provider, model } = getActiveProviderConfig()

      if (aiKeyManager.useProxy) {
        // Proxy mode (C-7): route AI requests through backend POST /ai/proxy.
        // The raw API key never reaches the desktop client.
        const proxyClient = new AIProxyClient()
        const apiClient = aiKeyManager.getProxyApiClient()
        proxyClient.setApiClient(apiClient)
        this.aiClient = proxyClient
        this.apiKey = 'proxy-mode'
        log.info({ provider, model }, 'AI proxy client initialized')

        // Direct client for Prompt B is lazy-initialized in firePromptB()
        // because auth/sync client aren't ready at startup time.
      } else {
        // Direct mode (legacy): fetch raw key and call provider directly
        const key = await aiKeyManager.getKey()
        this.apiKey = key
        this.aiClient = new AIClient(this.apiKey)
        this.directAiClient = null
        log.info({ provider, model }, 'API key refreshed successfully')
      }

      // Fetch backend-configurable model names and start periodic refresh
      await refreshModelConfig()
      startModelConfigRefresh()
    } catch (error) {
      log.error({ err: error }, 'failed to refresh API key')
      throw error
    }
  }

  // ============================================================================
  // Private: State Management
  // ============================================================================

  private resetState(): void {
    this.status = 'idle'
    this.firstCallFired = false
    this.lastAnalyzedHash = null
    this.lastAnalyzedPosition = -1
    this.consecutiveFailures = 0
    this.isPaused = false
    this.currentWindowSize = SLIDING_WINDOW_SIZE
    this.capturesSinceLastAnalysis = 0
    this.promptACallCount = 0
    this.totalTokensUsed = 0
    this.pendingAnsweredQuestions = []
    this.sessionStartedAt = 0

    if (this.initialDelayTimer) {
      clearTimeout(this.initialDelayTimer)
      this.initialDelayTimer = null
    }
    if (this.pauseTimer) {
      clearTimeout(this.pauseTimer)
      this.pauseTimer = null
    }

    sendToRenderer('ai:statusChange', 'idle')
  }

  // ============================================================================
  // Private: Prompt A — During Session
  // ============================================================================

  /**
   * First Prompt A call — 30 seconds into the session.
   * Sends ALL captures accumulated so far.
   */
  private fireFirstCall(): void {
    this.firstCallFired = true
    if (this.limit) {
      this.limit(() => this.processFirstPromptA())
    } else {
      log.warn('limit not initialized, skipping first call')
    }
  }

  /**
   * Execute the first Prompt A call with all captures so far.
   */
  private async processFirstPromptA(): Promise<void> {
    const state = sessionManager.getState()
    if (!state || state.captures.length === 0) {
      log.debug('no captures yet for first call, skipping')
      return
    }

    if (!this.aiClient) {
      log.warn('no AI client available, skipping Prompt A')
      return
    }

    this.status = 'analyzing'
    sendToRenderer('ai:statusChange', this.status)

    try {
      // Load screenshots for all captures
      const capturesWithScreenshots = await this.loadScreenshots(state.captures)

      if (capturesWithScreenshots.length === 0) {
        log.warn('could not load any screenshots for first call')
        return
      }

      // Build the first call
      const systemPrompt = buildPromptASystem(this.questionMode)
      const { messages } = buildPromptAFirstCall({ captures: capturesWithScreenshots })

      // Call AI
      const result = await this.aiClient.analyze({
        systemPrompt,
        messages,
        responseFormat: 'json',
        model: getModelForPromptA()
      })

      // Parse and store the result
      const parsed = parsePromptAResponse(result.content)
      const sessionElapsed = this.formatElapsed(Date.now() - this.sessionStartedAt)
      const lastCapture = state.captures[state.captures.length - 1]

      const analysis: AnalysisRecord = {
        id: randomUUID(),
        captureId: lastCapture.id,
        position: lastCapture.position,
        rawResponse: result.content,
        understanding: parsed.understanding,
        confidence: parsed.confidence,
        understandingChanged: parsed.understandingChanged,
        question: parsed.question ?? undefined,
        inputContext: {
          captureIds: state.captures.map((c) => c.id),
          totalCaptures: state.captures.length,
          sessionElapsed
        },
        latencyMs: result.latencyMs,
        tokensUsed: {
          input: result.usage.inputTokens,
          output: result.usage.outputTokens,
          total: result.usage.totalTokens
        },
        createdAt: Date.now()
      }

      // Record in session manager (persists to SQLite + emits IPC)
      sessionManager.addAnalysis(analysis)
      this.lastAnalyzedHash = lastCapture.screenshotHash
      this.lastAnalyzedPosition = lastCapture.position

      // Handle question if present
      if (parsed.question) {
        await this.handleQuestion(analysis.id, parsed.question, lastCapture.id)
      }

      // Track API usage
      this.trackApiUsage('prompt_a', result.usage, result.latencyMs, state.captures.length, true)
      this.promptACallCount++
      this.totalTokensUsed += result.usage.totalTokens

      this.consecutiveFailures = 0
      log.info({ captures: state.captures.length, tokens: result.usage.totalTokens, latencyMs: result.latencyMs }, 'first Prompt A complete')
    } catch (error) {
      this.handlePromptAError(error)
    } finally {
      if (this.status === 'analyzing') {
        this.status = 'idle'
        sendToRenderer('ai:statusChange', this.status)
      }
    }
  }

  /**
   * Execute a subsequent Prompt A call with sliding window.
   */
  private async processPromptA(): Promise<void> {
    const state = sessionManager.getState()
    if (!state || state.captures.length === 0) return

    if (!this.aiClient) {
      log.warn('no AI client available, skipping Prompt A')
      return
    }

    if (this.isPaused) return

    this.status = 'analyzing'
    sendToRenderer('ai:statusChange', this.status)

    try {
      // Get the last N captures (sliding window)
      const windowSize = this.currentWindowSize
      const recentCaptures = state.captures.slice(-windowSize)

      // Skip if no new captures since last analysis (avoids duplicate entries from race condition)
      const lastCapture = recentCaptures[recentCaptures.length - 1]
      if (lastCapture.position <= this.lastAnalyzedPosition) {
        log.debug({ position: lastCapture.position }, 'no new captures since last analysis, skipping')
        return
      }

      // Load screenshots for recent captures
      const capturesWithScreenshots = await this.loadScreenshots(recentCaptures)

      if (capturesWithScreenshots.length === 0) {
        log.warn('could not load screenshots for Prompt A')
        return
      }

      // Collect answered questions since last call
      const answeredQuestions = this.pendingAnsweredQuestions.splice(0)

      // Build the subsequent call
      const systemPrompt = buildPromptASystem(this.questionMode)
      const sessionElapsed = this.formatElapsed(Date.now() - this.sessionStartedAt)

      const { messages } = buildPromptASubsequentCall({
        recentCaptures: capturesWithScreenshots,
        priorAnalyses: state.analyses,
        answeredQuestions: answeredQuestions.length > 0 ? answeredQuestions : undefined,
        sessionElapsed
      })

      // Call AI
      const result = await this.aiClient.analyze({
        systemPrompt,
        messages,
        responseFormat: 'json',
        model: getModelForPromptA()
      })

      // Parse and store the result
      const parsed = parsePromptAResponse(result.content)

      const analysis: AnalysisRecord = {
        id: randomUUID(),
        captureId: lastCapture.id,
        position: lastCapture.position,
        rawResponse: result.content,
        understanding: parsed.understanding,
        confidence: parsed.confidence,
        understandingChanged: parsed.understandingChanged,
        question: parsed.question ?? undefined,
        inputContext: {
          captureIds: recentCaptures.map((c) => c.id),
          totalCaptures: state.captures.length,
          sessionElapsed
        },
        latencyMs: result.latencyMs,
        tokensUsed: {
          input: result.usage.inputTokens,
          output: result.usage.outputTokens,
          total: result.usage.totalTokens
        },
        createdAt: Date.now()
      }

      // Record in session manager
      sessionManager.addAnalysis(analysis)
      this.lastAnalyzedHash = lastCapture.screenshotHash
      this.lastAnalyzedPosition = lastCapture.position

      // Handle question if present
      if (parsed.question) {
        await this.handleQuestion(analysis.id, parsed.question, lastCapture.id)
      }

      // Track API usage
      this.trackApiUsage(
        'prompt_a',
        result.usage,
        result.latencyMs,
        recentCaptures.length,
        true
      )

      this.promptACallCount++
      this.totalTokensUsed += result.usage.totalTokens

      this.consecutiveFailures = 0

      // Reset window size if it was reduced
      if (this.currentWindowSize < SLIDING_WINDOW_SIZE) {
        this.currentWindowSize = SLIDING_WINDOW_SIZE
      }
    } catch (error) {
      this.handlePromptAError(error)
    } finally {
      if (this.status === 'analyzing') {
        this.status = 'idle'
        sendToRenderer('ai:statusChange', this.status)
      }
    }
  }

  // ============================================================================
  // Private: Prompt B — Session End
  // ============================================================================

  /**
   * Generate a human-readable workflow name from Prompt B results.
   * Uses only the `title` field from Prompt B. No other fallbacks —
   * if title is empty, returns null (timestamp default stays).
   */
  private generateAutoName(parsed: PromptBResponse): string | null {
    const title = parsed.title?.trim()
    if (title && title.length > 0) {
      return title.length <= 60 ? title : title.slice(0, 57) + '...'
    }
    return null
  }

  /**
   * Execute the Prompt B call with all analyses from the session.
   */
  private async firePromptB(sessionId: string): Promise<void> {
    const state = sessionManager.getSessionState(sessionId)
    if (!state) {
      throw new Error(`No session state found for Prompt B: ${sessionId}`)
    }

    // Lazy-init direct client for Prompt B (can't init at startup — auth not ready).
    // Direct client bypasses API Gateway 29s timeout.
    if (!this.directAiClient) {
      try {
        const directKey = await getAiKeyManager().getDirectKey()
        if (directKey) {
          this.directAiClient = new AIClient(directKey)
          log.info('direct AI client initialized for Prompt B')
        }
      } catch {
        // Fall through to proxy
      }
    }
    const promptBClient = this.directAiClient ?? this.aiClient
    if (!promptBClient) {
      throw new Error('No AI client available for Prompt B')
    }

    if (state.analyses.length === 0) {
      // No analyses — just complete with empty summary
      sessionManager.complete({
        summary: 'No AI analyses were generated during this session.',
        taskCount: 0,
        platformCount: 0
      }, sessionId)
      this.status = 'idle'
      sendToRenderer('ai:statusChange', this.status)
      return
    }

    const duration = this.formatElapsed(
      (state.endedAt || Date.now()) - state.startedAt
    )

    // Build Prompt B
    const systemPrompt = buildPromptBSystem()
    const { messages } = buildPromptBMessage({
      analyses: state.analyses,
      answeredQuestions: state.answeredQuestions,
      duration,
      captureCount: state.captureCount,
      captures: state.captures,
      sessionStartedAt: state.startedAt
    })

    // Call AI (direct client bypasses API Gateway 29s timeout for Prompt B)
    const result = await promptBClient.analyze({
      systemPrompt,
      messages,
      responseFormat: 'json',
      model: getModelForPromptB()
    })

    // Parse the response
    const parsed = parsePromptBResponse(result.content)

    // Track API usage
    this.trackApiUsage(
      'prompt_b',
      result.usage,
      result.latencyMs,
      state.captureCount,
      true
    )

    void trackEvent('ai_session_end_completed', {
      prompt: 'B',
      latency_ms: result.latencyMs,
      tokens_used: result.usage.totalTokens,
      task_count: parsed.tasks.length
    })

    log.info({ tasks: parsed.tasks.length, tokens: result.usage.totalTokens, latencyMs: result.latencyMs }, 'Prompt B complete')

    // Process the results: tasks, executions, steps, platforms
    await this.processPromptBResults(parsed.tasks, state)

    // Auto-name the workflow session from Prompt B results if user hasn't renamed
    const isAutoNamed = isSessionAutoNamed(sessionId)
    log.debug({
      sessionId,
      isAutoNamed,
      taskCount: parsed.tasks.length,
      summaryPreview: parsed.summary.trim().slice(0, 80) || '(empty)',
      analysisCount: state.analyses.length
    }, 'Auto-naming check')

    if (isAutoNamed) {
      const autoName = this.generateAutoName(parsed)
      if (autoName) {
        try {
          database.updateTaskSessionName(sessionId, autoName)
          // Broadcast the change to renderer
          const windows = BrowserWindow.getAllWindows()
          windows.forEach((w) => {
            if (!w.isDestroyed()) {
              w.webContents.send('storage:workflow-sessions-changed')
              w.webContents.send('storage:task-sessions-changed')
            }
          })
          log.info({ sessionId, autoName }, 'Auto-named workflow session from Prompt B')
        } catch (error) {
          log.warn({ error }, 'Failed to auto-name workflow session')
        }
      } else {
        log.debug({ sessionId }, 'Auto-naming skipped — no name could be derived')
      }
      clearAutoNamedTracking(sessionId)
    }

    // Complete the session
    const platformCount = this.countUniquePlatforms(parsed.tasks)
    sessionManager.complete({
      summary: parsed.summary,
      taskCount: parsed.tasks.length,
      platformCount
    }, sessionId)

    this.totalTokensUsed += result.usage.totalTokens

    void trackEvent('session_completed', {
      task_count: parsed.tasks.length,
      platform_count: platformCount,
      duration_seconds: Math.round(((state.endedAt || Date.now()) - state.startedAt) / 1000),
      prompt_a_count: this.promptACallCount,
      total_tokens_used: this.totalTokensUsed
    })

    this.status = 'idle'
    sendToRenderer('ai:statusChange', this.status)
  }

  /**
   * Process Prompt B results — create/update Tasks, TaskExecutions, Steps, Platforms.
   * All records are saved to local SQLite for sync.
   */
  private async processPromptBResults(
    tasks: PromptBTask[],
    state: {
      id: string
      captures: CaptureReference[]
      startedAt: number
      endedAt?: number
    }
  ): Promise<void> {
    const db = database.getDatabase()

    // Ensure the tables exist for tasks, task_executions, steps, platforms
    this.ensurePromptBTables(db)

    // --- Pass 1: String matching (fast, free) ---
    const matched: Array<{ task: PromptBTask; existingTaskId: string }> = []
    const unmatched: PromptBTask[] = []

    for (const task of tasks) {
      const existingTask = this.findMatchingTask(db, task.name)
      if (existingTask) {
        matched.push({ task, existingTaskId: existingTask.id as string })
      } else {
        unmatched.push(task)
      }
    }

    // --- Pass 1.5: Semantic matching for unmatched tasks (AI call) ---
    if (unmatched.length > 0 && this.aiClient) {
      const allExistingTasks = db
        .prepare('SELECT id, name FROM tasks')
        .all() as Array<{ id: string; name: string }>

      if (allExistingTasks.length > 0) {
        try {
          const semanticMatches = await this.semanticMatchTasks(
            unmatched.map((t) => t.name),
            allExistingTasks
          )

          // Move semantically matched tasks from unmatched to matched
          const stillUnmatched: PromptBTask[] = []
          for (const task of unmatched) {
            const existingTaskId = semanticMatches.get(task.name)
            if (existingTaskId) {
              matched.push({ task, existingTaskId })
            } else {
              stillUnmatched.push(task)
            }
          }
          unmatched.length = 0
          unmatched.push(...stillUnmatched)
        } catch (error) {
          log.warn({ err: error }, 'semantic task matching failed, creating new tasks')
        }
      }
    }

    // --- Pass 2: Process all tasks ---
    for (const { task, existingTaskId } of matched) {
      db.prepare(
        `UPDATE tasks SET description = ?, confidence = ?, occurrence_count = occurrence_count + 1, last_seen_at = ?, sync_status = 'pending' WHERE id = ?`
      ).run(task.description, task.confidence, Date.now(), existingTaskId)
      await this.processTaskRecord(db, task, existingTaskId, state)
    }

    for (const task of unmatched) {
      const taskId = randomUUID()
      const now = Date.now()
      db.prepare(
        `INSERT INTO tasks (id, name, description, confidence, user_verified, occurrence_count, first_seen_at, last_seen_at, sync_status)
         VALUES (?, ?, ?, ?, 0, 1, ?, ?, 'pending')`
      ).run(taskId, task.name, task.description, task.confidence, now, now)
      await this.processTaskRecord(db, task, taskId, state)
    }

    // Deduplicate platforms using actual bundle IDs and URLs from captures
    await this.deduplicatePlatforms(db, state.captures)
  }

  /**
   * Process a single task's execution, steps, and platforms.
   * Shared by both matched (updated) and unmatched (new) task paths.
   */
  private async processTaskRecord(
    db: ReturnType<typeof database.getDatabase>,
    task: PromptBTask,
    taskId: string,
    state: { id: string; captures: CaptureReference[]; startedAt: number; endedAt?: number }
  ): Promise<void> {
    // --- TaskExecution processing ---
    const executionId = randomUUID()
    const startCapture = state.captures.find((c) => c.position === task.startPosition)
    const endCapture = state.captures.find((c) => c.position === task.endPosition)
    const startedAt = startCapture?.timestamp ?? state.startedAt
    const endedAt = endCapture?.timestamp ?? (state.endedAt || Date.now())

    db.prepare(
      `INSERT INTO task_executions (id, task_id, workflow_id, start_position, end_position, started_at, ended_at, context, sync_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending')`
    ).run(
      executionId,
      taskId,
      state.id,
      task.startPosition,
      task.endPosition,
      startedAt,
      endedAt,
      JSON.stringify(task.context)
    )

    // --- Step processing ---
    for (const step of task.steps) {
      const stepId = randomUUID()
      const stepCapture = state.captures.find((c) => c.position === step.capturePosition)
      const captureId = stepCapture?.id ?? null

      db.prepare(
        `INSERT INTO steps (id, task_execution_id, capture_id, position, description, sync_status)
         VALUES (?, ?, ?, ?, ?, 'pending')`
      ).run(stepId, executionId, captureId, step.position, step.description)
    }

    // --- Platform processing ---
    // Resolve browser platforms to actual websites using capture data
    const resolvedPlatforms = this.resolveBrowserPlatforms(
      task.platforms,
      state.captures,
      task.startPosition,
      task.endPosition
    )

    for (const platform of resolvedPlatforms) {
      const platformId = await this.processPromptBPlatform(db, platform, state.id, taskId, executionId)

      if (platformId) {
        db.prepare(
          `INSERT OR IGNORE INTO task_platforms (task_id, platform_id) VALUES (?, ?)`
        ).run(taskId, platformId)

        db.prepare(
          `INSERT OR IGNORE INTO task_execution_platforms (task_execution_id, platform_id) VALUES (?, ?)`
        ).run(executionId, platformId)
      }
    }
  }

  /**
   * Check if a platform represents a browser (container, not a real platform).
   */
  private isBrowserPlatform(platform: PromptBTask['platforms'][number]): boolean {
    const identifiers = platform.identifiers || {}
    const bundleIds = (identifiers.bundleIds || identifiers.bundle_ids || []) as string[]
    if (bundleIds.length === 0) return false
    return bundleIds.every(id => BROWSER_BUNDLE_ID_SET.has(id))
  }

  /**
   * Resolve browser platforms to actual website platforms using capture data.
   * Non-browser platforms pass through unchanged. Browser platforms are replaced
   * with website platforms derived from the URLs in captures.
   */
  private resolveBrowserPlatforms(
    platforms: PromptBTask['platforms'][number][],
    captures: CaptureReference[],
    startPosition: number,
    endPosition: number
  ): PromptBTask['platforms'][number][] {
    const result: PromptBTask['platforms'][number][] = []

    for (const platform of platforms) {
      if (!this.isBrowserPlatform(platform)) {
        result.push(platform)
        continue
      }

      const browserBundleIds = new Set(
        ((platform.identifiers.bundleIds || platform.identifiers.bundle_ids || []) as string[])
          .filter(id => BROWSER_BUNDLE_ID_SET.has(id))
      )

      // Find captures in the task's position range that used this browser and have URLs
      const browserCaptures = captures.filter(c =>
        c.position >= startPosition &&
        c.position <= endPosition &&
        browserBundleIds.has(c.activeApp.bundleId) &&
        c.activeUrl
      )

      // Group by domain
      const domainMap = new Map<string, string>() // domain -> first window title
      for (const capture of browserCaptures) {
        const domain = this.extractDomain(capture.activeUrl!)
        if (!domain) continue
        if (!domainMap.has(domain)) {
          domainMap.set(domain, capture.activeApp.windowTitle || '')
        }
      }

      if (domainMap.size === 0) {
        log.info({ browser: platform.name }, 'browser platform skipped — no URLs available')
        continue
      }

      for (const [domain] of domainMap) {
        result.push({
          name: domain,
          type: 'website',
          identifiers: { domains: [domain] },
          knowledgeUpdate: platform.knowledgeUpdate || ''
        })
      }

      log.info(
        { browser: platform.name, resolvedWebsites: domainMap.size },
        'browser platform resolved to websites'
      )
    }

    return result
  }

  /**
   * Process a platform from Prompt B results.
   * Match by bundle ID, domain, or name. Create or update.
   */
  private async processPromptBPlatform(
    db: ReturnType<typeof database.getDatabase>,
    platform: PromptBTask['platforms'][number],
    _workflowId: string,
    _taskId: string,
    _executionId: string
  ): Promise<string | null> {
    if (!platform.name) return null

    // Try matching existing platforms
    const existingPlatform = this.findMatchingPlatform(db, platform)

    if (existingPlatform) {
      const platformId = existingPlatform.id as string
      const existingKnowledge = (existingPlatform.knowledge as string) || ''

      // Merge identifiers (add new bundle IDs / domains to existing)
      const existingIdentifiers = this.parseJson(existingPlatform.identifiers as string) || {}
      const incomingIdentifiers = platform.identifiers || {}
      const mergedIdentifiers = this.mergeIdentifiers(existingIdentifiers, incomingIdentifiers)
      if (JSON.stringify(mergedIdentifiers) !== JSON.stringify(existingIdentifiers)) {
        db.prepare(
          `UPDATE platforms SET identifiers = ?, sync_status = 'pending' WHERE id = ?`
        ).run(JSON.stringify(mergedIdentifiers), platformId)
      }

      // If there's new knowledge to merge, call AI
      if (platform.knowledgeUpdate && this.aiClient && existingKnowledge) {
        try {
          const mergedKnowledge = await this.mergePlatformKnowledge(
            platform.name,
            existingKnowledge,
            platform.knowledgeUpdate
          )
          db.prepare(
            `UPDATE platforms SET knowledge = ?, last_seen_at = ?, workflow_count = workflow_count + 1, sync_status = 'pending' WHERE id = ?`
          ).run(mergedKnowledge, Date.now(), platformId)
        } catch (error) {
          log.error({ platform: platform.name, err: error }, 'platform knowledge merge failed')
          // Fall back to appending
          const combined = existingKnowledge + '\n\n' + platform.knowledgeUpdate
          db.prepare(
            `UPDATE platforms SET knowledge = ?, last_seen_at = ?, workflow_count = workflow_count + 1, sync_status = 'pending' WHERE id = ?`
          ).run(combined, Date.now(), platformId)
        }
      } else {
        // Just update timestamps
        const knowledge = platform.knowledgeUpdate || existingKnowledge
        db.prepare(
          `UPDATE platforms SET knowledge = ?, last_seen_at = ?, workflow_count = workflow_count + 1, sync_status = 'pending' WHERE id = ?`
        ).run(knowledge, Date.now(), platformId)
      }

      return platformId
    }

    // Create new platform
    const platformId = randomUUID()
    const now = Date.now()
    db.prepare(
      `INSERT INTO platforms (id, name, type, identifiers, knowledge, first_seen_at, last_seen_at, workflow_count, sync_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, 'pending')`
    ).run(
      platformId,
      platform.name,
      platform.type || 'app',
      JSON.stringify(platform.identifiers || {}),
      platform.knowledgeUpdate || '',
      now,
      now
    )

    return platformId
  }

  /**
   * Merge platform knowledge via AI (Section 6.3).
   */
  private async mergePlatformKnowledge(
    platformName: string,
    existingKnowledge: string,
    newObservations: string
  ): Promise<string> {
    if (!this.aiClient) throw new Error('No AI client for platform merge')

    const { systemPrompt, messages } = buildPlatformUpdateMessage({
      platformName,
      existingKnowledge,
      newObservations
    })

    const result = await this.aiClient.analyze({
      systemPrompt,
      messages,
      responseFormat: 'text'
    })

    // Track API usage
    this.trackApiUsage('platform_update', result.usage, result.latencyMs, 0, true)

    return result.content
  }

  // ============================================================================
  // Private: Semantic Task Matching
  // ============================================================================

  /**
   * Semantically match unmatched task names against existing tasks via AI.
   * Single batched AI call for all unmatched tasks.
   * Returns a map from unmatched task name → existing task ID.
   * Returns empty map on failure (caller falls back to creating new tasks).
   */
  private async semanticMatchTasks(
    unmatchedNames: string[],
    existingTasks: Array<{ id: string; name: string }>
  ): Promise<Map<string, string>> {
    if (!this.aiClient) return new Map()
    if (unmatchedNames.length === 0 || existingTasks.length === 0) return new Map()

    const existingTaskNames = existingTasks.map((t) => t.name)

    const { systemPrompt, messages } = buildTaskMatchingMessage({
      unmatchedNames,
      existingTaskNames
    })

    const result = await this.aiClient.analyze({
      systemPrompt,
      messages,
      responseFormat: 'json'
    })

    this.trackApiUsage('task_matching', result.usage, result.latencyMs, 0, true)

    log.info(
      { unmatchedCount: unmatchedNames.length, existingCount: existingTasks.length, latencyMs: result.latencyMs },
      'semantic task matching complete'
    )

    // Parse response: map from unmatched name → existing task name
    const nameMatches = parseTaskMatchingResponse(result.content, unmatchedNames, existingTaskNames)

    // Convert existing task name → existing task ID
    const nameToId = new Map(existingTasks.map((t) => [t.name.toLowerCase(), t.id]))
    const idMatches = new Map<string, string>()

    for (const [unmatchedName, existingName] of nameMatches) {
      const id = nameToId.get(existingName.toLowerCase())
      if (id) {
        idMatches.set(unmatchedName, id)
        log.info({ newTask: unmatchedName, matchedTo: existingName }, 'semantic task match found')
      }
    }

    return idMatches
  }

  // ============================================================================
  // Private: Platform Matching
  // ============================================================================

  /**
   * Find a matching platform by: bundle ID (exact) → domain (normalized) → name (fuzzy).
   */
  private findMatchingPlatform(
    db: ReturnType<typeof database.getDatabase>,
    platform: PromptBTask['platforms'][number]
  ): Record<string, unknown> | null {
    const identifiers = platform.identifiers || {}

    // 1. Match by bundle ID (exact) — skip browser bundle IDs (browsers are containers)
    const bundleIds = (identifiers.bundleIds || identifiers.bundle_ids) as string[] | undefined
    if (bundleIds && Array.isArray(bundleIds)) {
      const nonBrowserBundleIds = bundleIds.filter(id => !BROWSER_BUNDLE_ID_SET.has(id))
      for (const bundleId of nonBrowserBundleIds) {
        const rows = db.prepare('SELECT * FROM platforms').all() as Array<Record<string, unknown>>
        for (const row of rows) {
          const rowIdentifiers = this.parseJson(row.identifiers as string)
          const rowBundleIds = (rowIdentifiers?.bundleIds || rowIdentifiers?.bundle_ids) as
            | string[]
            | undefined
          if (
            Array.isArray(rowBundleIds) &&
            rowBundleIds.some((id) => id === bundleId)
          ) {
            return row
          }
        }
      }
    }

    // 2. Match by domain (normalized)
    const domains = (identifiers.domains || []) as string[]
    if (domains.length > 0) {
      const rows = db.prepare('SELECT * FROM platforms').all() as Array<Record<string, unknown>>
      for (const row of rows) {
        const rowIdentifiers = this.parseJson(row.identifiers as string)
        const rowDomains = (rowIdentifiers?.domains || []) as string[]
        for (const domain of domains) {
          const normalizedDomain = this.normalizeDomain(domain)
          if (
            rowDomains.some(
              (d) => this.normalizeDomain(d as string) === normalizedDomain
            )
          ) {
            return row
          }
        }
      }
    }

    // 3. Match by name (fuzzy)
    const row = db
      .prepare('SELECT * FROM platforms WHERE LOWER(name) = LOWER(?)')
      .get(platform.name) as Record<string, unknown> | undefined

    if (row) return row

    // Try "includes" match
    const allPlatforms = db.prepare('SELECT * FROM platforms').all() as Array<
      Record<string, unknown>
    >
    for (const existing of allPlatforms) {
      const existingName = (existing.name as string).toLowerCase()
      const newName = platform.name.toLowerCase()
      if (existingName.includes(newName) || newName.includes(existingName)) {
        return existing
      }
    }

    return null
  }

  /**
   * Find a matching task by name similarity.
   */
  private findMatchingTask(
    db: ReturnType<typeof database.getDatabase>,
    taskName: string
  ): Record<string, unknown> | null {
    // Exact match (case-insensitive)
    const exact = db
      .prepare('SELECT * FROM tasks WHERE LOWER(name) = LOWER(?)')
      .get(taskName) as Record<string, unknown> | undefined

    if (exact) return exact

    // Fuzzy match — check if names are similar enough
    const allTasks = db.prepare('SELECT * FROM tasks').all() as Array<Record<string, unknown>>
    for (const task of allTasks) {
      const existingName = (task.name as string).toLowerCase()
      const newName = taskName.toLowerCase()
      // Simple similarity: one contains the other
      if (existingName.includes(newName) || newName.includes(existingName)) {
        return task
      }
    }

    return null
  }

  // ============================================================================
  // Private: Error Handling
  // ============================================================================

  /**
   * Handle errors from Prompt A calls according to the error table in the spec.
   */
  private handlePromptAError(error: unknown): void {
    this.consecutiveFailures++

    if (error instanceof AIQuotaExceededError) {
      // Monthly quota exceeded: pause AI and notify renderer to stop recording
      log.warn({ periodEnd: error.periodEnd }, 'AI quota exceeded, pausing AI processing')
      this.isPaused = true
      sendToRenderer('usage:quota-exceeded', { periodEnd: error.periodEnd })
      this.trackApiUsage('prompt_a', { inputTokens: 0, outputTokens: 0, totalTokens: 0 }, 0, 0, false, 'quota_exceeded')
      return
    }

    if (error instanceof AIAuthError) {
      // 401/403: Try to refresh the API key
      log.error('auth error, attempting key refresh')
      this.refreshApiKey()
        .then(() => {
          log.info('API key refreshed after auth error')
          this.consecutiveFailures = 0
        })
        .catch(() => {
          log.error('key refresh failed after auth error, pausing AI')
          this.isPaused = true
          sendToRenderer('ai:error', 'Authentication failed. AI analysis paused.')
        })
      return
    }

    if (error instanceof AIRateLimitError) {
      // 429: Already handled by AIClient retry logic. If we get here, retries exhausted.
      log.warn('rate limit exhausted after retries')
    }

    if (error instanceof AIApiError) {
      const statusCode = error.statusCode
      log.warn({ statusCode, err: error.message, failureCount: this.consecutiveFailures }, 'API error')

      // Check if the error suggests token limit exceeded
      if (error.message.toLowerCase().includes('token') || error.message.toLowerCase().includes('context length')) {
        log.warn({ currentWindowSize: this.currentWindowSize }, 'token limit exceeded, reducing window size')
        if (this.currentWindowSize > 1) {
          this.currentWindowSize = Math.max(1, this.currentWindowSize === SLIDING_WINDOW_SIZE
            ? REDUCED_WINDOW_SIZE
            : 1)
        }
        return
      }
    }

    // Check network connectivity
    if (error instanceof Error && !net.isOnline()) {
      log.warn('network offline, captures will queue')
      return
    }

    // After MAX_CONSECUTIVE_FAILURES, pause for FAILURE_PAUSE_MS
    if (this.consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
      log.warn({ consecutiveFailures: this.consecutiveFailures, pauseMs: FAILURE_PAUSE_MS }, 'too many failures, pausing AI')
      this.isPaused = true
      this.pauseTimer = setTimeout(() => {
        this.isPaused = false
        this.consecutiveFailures = 0
        this.pauseTimer = null
        log.info('resuming after pause')
      }, FAILURE_PAUSE_MS)
    }

    // Track failed API usage
    if (error instanceof AIApiError) {
      this.trackApiUsage('prompt_a', { inputTokens: 0, outputTokens: 0, totalTokens: 0 }, 0, 0, false, error.message)
    }

    // Log for malformed response
    if (!(error instanceof AIApiError)) {
      log.error({ err: error }, 'unexpected error during Prompt A')
    }
  }

  // ============================================================================
  // Private: Screenshots
  // ============================================================================

  /**
   * Load screenshot data (base64) for a set of captures.
   */
  private async loadScreenshots(
    captures: CaptureReference[]
  ): Promise<CaptureWithScreenshot[]> {
    const result: CaptureWithScreenshot[] = []

    for (const capture of captures) {
      try {
        // Yield to event loop between screenshots so base64 encoding
        // (50-150ms per image) doesn't block the main thread continuously.
        // Uses process.nextTick (microtask) to yield without requiring timer advancement.
        if (captures.length > 1) {
          await new Promise<void>((resolve) => process.nextTick(resolve))
        }

        // Safety: re-check privacy before sending screenshots to AI.
        // This catches captures that slipped through due to race conditions
        // in the capture engine (e.g., click during app switch).
        const appForPrivacy = capture.activeApp
          ? { bundle_id: capture.activeApp.bundleId, name: capture.activeApp.name, window_title: capture.activeApp.windowTitle }
          : null
        if (!isAppAllowed(appForPrivacy)) {
          log.debug({ captureId: capture.id, app: capture.activeApp?.name }, 'skipping capture — blocked app')
          continue
        }

        const rawBuffer = await readFile(capture.screenshotPath)
        // Decrypt if encrypted (backward compatible with legacy unencrypted files)
        const buffer = decryptIfNeeded(rawBuffer)
        const base64 = buffer.toString('base64')

        result.push({
          id: capture.id,
          position: capture.position,
          timestamp: capture.timestamp,
          screenshotBase64: base64,
          activeApp: capture.activeApp,
          activeUrl: capture.activeUrl,
          triggerType: capture.triggerType,
          mousePosition: capture.mousePosition,
          keyboardModifiers: capture.keyboardModifiers,
          screenDimensions: capture.screenDimensions,
          screenshotHash: capture.screenshotHash
        })
      } catch (error) {
        log.warn({ captureId: capture.id, err: error }, 'could not read screenshot')
      }
    }

    return result
  }

  // ============================================================================
  // Private: Questions
  // ============================================================================

  /**
   * Handle a question from the AI response.
   */
  private async handleQuestion(
    analysisId: string,
    question: { text: string; suggestedAnswers: string[] },
    captureId?: string
  ): Promise<void> {
    const state = sessionManager.getState()
    if (!state) return

    const userId = this.cachedUserId ?? ''

    const questionId = randomUUID()
    const createdAt = Date.now()
    const expiresAt = createdAt + QUESTION_EXPIRY_MS

    // Create question record in SQLite
    database.createQuestion({
      id: questionId,
      user_id: userId,
      workflow_id: state.id,
      analysis_id: analysisId,
      capture_id: captureId ?? null,
      question_text: question.text,
      suggested_answers: question.suggestedAnswers,
      status: 'pending',
      expires_at: expiresAt,
      created_at: createdAt
    })

    // Emit IPC to show in the renderer
    sendToRenderer('questions:new', {
      id: questionId,
      user_id: userId,
      workflow_id: state.id,
      analysis_id: analysisId,
      capture_id: captureId,
      question_text: question.text,
      suggested_answers: question.suggestedAnswers,
      status: 'pending',
      created_at: createdAt,
      expires_at: expiresAt,
      // Backward-compatible aliases for older renderer listeners.
      workflowId: state.id,
      analysisId,
      questionText: question.text,
      suggestedAnswers: question.suggestedAnswers,
      expiresAt
    })

    log.info({ questionId, questionText: question.text }, 'question generated')
  }

  // ============================================================================
  // Private: API Usage Tracking
  // ============================================================================

  /**
   * Track token usage and cost for monitoring.
   */
  private trackApiUsage(
    operation: string,
    usage: { inputTokens: number; outputTokens: number; totalTokens: number },
    latencyMs: number,
    captureCount: number,
    success: boolean,
    errorMessage?: string
  ): void {
    const state = sessionManager.getState()

    const providerConfig = getActiveProviderConfig()
    const costCents = calculateCostCents(usage.inputTokens, usage.outputTokens, providerConfig.provider)

    try {
      const db = database.getDatabase()

      // Ensure api_usages table exists
      db.exec(`
        CREATE TABLE IF NOT EXISTS api_usages (
          id TEXT PRIMARY KEY,
          workflow_id TEXT,
          service TEXT NOT NULL DEFAULT 'grok',
          operation TEXT NOT NULL,
          model TEXT NOT NULL DEFAULT 'grok-4-1-fast',
          input_tokens INTEGER NOT NULL,
          output_tokens INTEGER NOT NULL,
          total_tokens INTEGER NOT NULL,
          cost_cents REAL NOT NULL,
          capture_count INTEGER,
          success INTEGER NOT NULL DEFAULT 1,
          error_message TEXT,
          latency_ms INTEGER,
          source TEXT NOT NULL DEFAULT 'desktop',
          created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now') * 1000),
          sync_status TEXT NOT NULL DEFAULT 'pending'
        );
        CREATE INDEX IF NOT EXISTS idx_api_usages_workflow ON api_usages(workflow_id);
        CREATE INDEX IF NOT EXISTS idx_api_usages_sync ON api_usages(sync_status);
      `)

      // Migration: add sync_status column to existing tables
      const columns = db.pragma('table_info(api_usages)') as Array<{ name: string }>
      if (!columns.some((c) => c.name === 'sync_status')) {
        db.exec(`ALTER TABLE api_usages ADD COLUMN sync_status TEXT NOT NULL DEFAULT 'pending'`)
        db.exec(`CREATE INDEX IF NOT EXISTS idx_api_usages_sync ON api_usages(sync_status)`)
      }

      db.prepare(
        `INSERT INTO api_usages (id, workflow_id, service, operation, model, input_tokens, output_tokens, total_tokens, cost_cents, capture_count, success, error_message, latency_ms)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        randomUUID(),
        state?.id ?? null,
        providerConfig.provider,
        operation,
        providerConfig.model,
        usage.inputTokens,
        usage.outputTokens,
        usage.totalTokens,
        costCents,
        captureCount,
        success ? 1 : 0,
        errorMessage ?? null,
        latencyMs
      )
    } catch (error) {
      log.error({ err: error, operation }, 'failed to track API usage')
    }
  }

  // ============================================================================
  // Private: Prompt B Tables
  // ============================================================================

  /**
   * Ensure local SQLite tables exist for Prompt B results.
   * These may not have been created by previous migrations.
   */
  private ensurePromptBTables(db: ReturnType<typeof database.getDatabase>): void {
    db.exec(`
      CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        confidence REAL NOT NULL DEFAULT 0.0,
        user_verified INTEGER NOT NULL DEFAULT 0,
        occurrence_count INTEGER NOT NULL DEFAULT 0,
        first_seen_at INTEGER NOT NULL,
        last_seen_at INTEGER NOT NULL,
        sync_status TEXT NOT NULL DEFAULT 'pending',
        created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now') * 1000)
      );
      CREATE INDEX IF NOT EXISTS idx_tasks_name ON tasks(name);
      CREATE INDEX IF NOT EXISTS idx_tasks_sync ON tasks(sync_status);

      CREATE TABLE IF NOT EXISTS task_executions (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL,
        workflow_id TEXT NOT NULL,
        start_position INTEGER NOT NULL,
        end_position INTEGER NOT NULL,
        started_at INTEGER NOT NULL,
        ended_at INTEGER NOT NULL,
        context TEXT,
        sync_status TEXT NOT NULL DEFAULT 'pending',
        created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now') * 1000),
        FOREIGN KEY (task_id) REFERENCES tasks(id),
        FOREIGN KEY (workflow_id) REFERENCES workflows(id)
      );
      CREATE INDEX IF NOT EXISTS idx_task_executions_task ON task_executions(task_id);
      CREATE INDEX IF NOT EXISTS idx_task_executions_workflow ON task_executions(workflow_id);
      CREATE INDEX IF NOT EXISTS idx_task_executions_sync ON task_executions(sync_status);

      CREATE TABLE IF NOT EXISTS steps (
        id TEXT PRIMARY KEY,
        task_execution_id TEXT NOT NULL,
        capture_id TEXT,
        position INTEGER NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        sync_status TEXT NOT NULL DEFAULT 'pending',
        created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now') * 1000),
        FOREIGN KEY (task_execution_id) REFERENCES task_executions(id),
        FOREIGN KEY (capture_id) REFERENCES captures(id)
      );
      CREATE INDEX IF NOT EXISTS idx_steps_execution ON steps(task_execution_id, position);
      CREATE INDEX IF NOT EXISTS idx_steps_sync ON steps(sync_status);

      CREATE TABLE IF NOT EXISTS platforms (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        type TEXT NOT NULL DEFAULT 'app',
        identifiers TEXT NOT NULL DEFAULT '{}',
        knowledge TEXT NOT NULL DEFAULT '',
        first_seen_at INTEGER NOT NULL,
        last_seen_at INTEGER NOT NULL,
        workflow_count INTEGER NOT NULL DEFAULT 0,
        sync_status TEXT NOT NULL DEFAULT 'pending',
        created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now') * 1000)
      );
      CREATE INDEX IF NOT EXISTS idx_platforms_name ON platforms(name);
      CREATE INDEX IF NOT EXISTS idx_platforms_sync ON platforms(sync_status);

      CREATE TABLE IF NOT EXISTS task_platforms (
        task_id TEXT NOT NULL,
        platform_id TEXT NOT NULL,
        PRIMARY KEY (task_id, platform_id),
        FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE,
        FOREIGN KEY (platform_id) REFERENCES platforms(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS task_execution_platforms (
        task_execution_id TEXT NOT NULL,
        platform_id TEXT NOT NULL,
        PRIMARY KEY (task_execution_id, platform_id),
        FOREIGN KEY (task_execution_id) REFERENCES task_executions(id) ON DELETE CASCADE,
        FOREIGN KEY (platform_id) REFERENCES platforms(id) ON DELETE CASCADE
      );
    `)
  }

  // ============================================================================
  // Private: Utility
  // ============================================================================

  /**
   * Format elapsed milliseconds as a human-readable string.
   */
  private formatElapsed(ms: number): string {
    const seconds = Math.floor(ms / 1000)
    if (seconds < 60) return `${seconds}s`
    const minutes = Math.floor(seconds / 60)
    const remainingSeconds = seconds % 60
    if (minutes < 60) return `${minutes}m${remainingSeconds}s`
    const hours = Math.floor(minutes / 60)
    const remainingMinutes = minutes % 60
    return `${hours}h${remainingMinutes}m`
  }

  /**
   * Count unique platforms across all tasks.
   */
  private countUniquePlatforms(tasks: PromptBTask[]): number {
    const names = new Set<string>()
    for (const task of tasks) {
      for (const platform of task.platforms) {
        if (platform.name) names.add(platform.name.toLowerCase())
      }
    }
    return names.size
  }

  /**
   * Normalize a domain for comparison.
   */
  private normalizeDomain(domain: string): string {
    return domain.toLowerCase().replace(/^www\./, '').replace(/\/$/, '')
  }

  /**
   * Safely parse a JSON string.
   */
  private parseJson(str: string | null | undefined): Record<string, unknown> | null {
    if (!str) return null
    try {
      return JSON.parse(str)
    } catch {
      return null
    }
  }

  /**
   * Merge incoming identifiers into existing ones (additive — never removes).
   */
  private mergeIdentifiers(
    existing: Record<string, unknown>,
    incoming: Record<string, unknown>
  ): Record<string, unknown> {
    const result = { ...existing }

    // Merge bundle IDs
    const existingBundleIds = (existing.bundleIds || existing.bundle_ids || []) as string[]
    const incomingBundleIds = (incoming.bundleIds || incoming.bundle_ids || []) as string[]
    if (incomingBundleIds.length > 0 || existingBundleIds.length > 0) {
      result.bundleIds = [...new Set([...existingBundleIds, ...incomingBundleIds])]
      delete result.bundle_ids
    }

    // Merge domains
    const existingDomains = (existing.domains || []) as string[]
    const incomingDomains = (incoming.domains || []) as string[]
    if (incomingDomains.length > 0 || existingDomains.length > 0) {
      result.domains = [...new Set([...existingDomains, ...incomingDomains])]
    }

    return result
  }

  /**
   * Extract domain from a URL string.
   */
  private extractDomain(url: string): string | null {
    try {
      const parsed = new URL(url)
      return this.normalizeDomain(parsed.hostname)
    } catch {
      return null
    }
  }

  /**
   * Deduplicate platforms after Prompt B processing.
   * Uses actual bundle IDs and URLs from captures to find duplicates,
   * then merges knowledge via AI and consolidates records.
   */
  private async deduplicatePlatforms(
    db: ReturnType<typeof database.getDatabase>,
    captures: CaptureReference[]
  ): Promise<void> {
    const allPlatforms = db.prepare('SELECT * FROM platforms').all() as Array<Record<string, unknown>>
    if (allPlatforms.length < 2) return

    // Step 1: Enrich platform identifiers from capture data
    for (const platform of allPlatforms) {
      const platformName = (platform.name as string).toLowerCase()
      const platformIdentifiers = this.parseJson(platform.identifiers as string) || {}
      const currentBundleIds = new Set<string>(
        (platformIdentifiers.bundleIds || platformIdentifiers.bundle_ids || []) as string[]
      )
      const currentDomains = new Set<string>(
        (platformIdentifiers.domains || []) as string[]
      )

      // Find captures that belong to this platform
      for (const capture of captures) {
        const captureAppName = capture.activeApp?.name?.toLowerCase()
        if (captureAppName && captureAppName === platformName) {
          if (capture.activeApp.bundleId) {
            currentBundleIds.add(capture.activeApp.bundleId)
          }
          if (capture.activeUrl) {
            const domain = this.extractDomain(capture.activeUrl)
            if (domain) currentDomains.add(domain)
          }
        }
      }

      // Update identifiers if enriched
      const enriched: Record<string, unknown> = { ...platformIdentifiers }
      if (currentBundleIds.size > 0) {
        enriched.bundleIds = [...currentBundleIds]
        delete enriched.bundle_ids
      }
      if (currentDomains.size > 0) {
        enriched.domains = [...currentDomains]
      }

      if (JSON.stringify(enriched) !== JSON.stringify(platformIdentifiers)) {
        db.prepare(
          `UPDATE platforms SET identifiers = ?, sync_status = 'pending' WHERE id = ?`
        ).run(JSON.stringify(enriched), platform.id)
        platform.identifiers = JSON.stringify(enriched)
      }
    }

    // Step 2: Find duplicate groups by shared bundle ID or domain
    const platformById = new Map<string, Record<string, unknown>>()
    const bundleIdToPlatforms = new Map<string, string[]>()
    const domainToPlatforms = new Map<string, string[]>()

    for (const platform of allPlatforms) {
      const id = platform.id as string
      platformById.set(id, platform)
      const identifiers = this.parseJson(platform.identifiers as string) || {}

      const bundleIds = (identifiers.bundleIds || identifiers.bundle_ids || []) as string[]
      for (const bid of bundleIds) {
        if (!bundleIdToPlatforms.has(bid)) bundleIdToPlatforms.set(bid, [])
        bundleIdToPlatforms.get(bid)!.push(id)
      }

      const domains = (identifiers.domains || []) as string[]
      for (const domain of domains) {
        const normalized = this.normalizeDomain(domain)
        if (!domainToPlatforms.has(normalized)) domainToPlatforms.set(normalized, [])
        domainToPlatforms.get(normalized)!.push(id)
      }
    }

    // Build duplicate groups using union-find
    const parent = new Map<string, string>()
    const find = (x: string): string => {
      if (!parent.has(x)) parent.set(x, x)
      if (parent.get(x) !== x) parent.set(x, find(parent.get(x)!))
      return parent.get(x)!
    }
    const union = (a: string, b: string): void => {
      const pa = find(a)
      const pb = find(b)
      if (pa !== pb) parent.set(pa, pb)
    }

    for (const platformIds of bundleIdToPlatforms.values()) {
      for (let i = 1; i < platformIds.length; i++) {
        union(platformIds[0], platformIds[i])
      }
    }
    for (const platformIds of domainToPlatforms.values()) {
      for (let i = 1; i < platformIds.length; i++) {
        union(platformIds[0], platformIds[i])
      }
    }

    // Group by root
    const groups = new Map<string, string[]>()
    for (const platform of allPlatforms) {
      const id = platform.id as string
      const root = find(id)
      if (!groups.has(root)) groups.set(root, [])
      groups.get(root)!.push(id)
    }

    // Step 3: Merge duplicate groups
    for (const group of groups.values()) {
      if (group.length < 2) continue

      // Sort by first_seen_at — keep the oldest
      const sorted = group
        .map((id) => platformById.get(id)!)
        .sort((a, b) => (a.first_seen_at as number) - (b.first_seen_at as number))

      const keeper = sorted[0]
      const keeperId = keeper.id as string
      const keeperIdentifiers = this.parseJson(keeper.identifiers as string) || {}
      let keeperKnowledge = (keeper.knowledge as string) || ''

      for (let i = 1; i < sorted.length; i++) {
        const duplicate = sorted[i]
        const duplicateId = duplicate.id as string
        const duplicateIdentifiers = this.parseJson(duplicate.identifiers as string) || {}
        const duplicateKnowledge = (duplicate.knowledge as string) || ''

        log.info(
          { keeper: keeper.name, duplicate: duplicate.name, keeperId, duplicateId },
          'merging duplicate platforms'
        )

        // Merge identifiers
        const mergedIdentifiers = this.mergeIdentifiers(keeperIdentifiers, duplicateIdentifiers)

        // Merge knowledge via AI
        if (duplicateKnowledge && keeperKnowledge && this.aiClient) {
          try {
            keeperKnowledge = await this.mergePlatformKnowledge(
              keeper.name as string,
              keeperKnowledge,
              duplicateKnowledge
            )
          } catch (error) {
            log.error({ err: error }, 'platform dedup knowledge merge failed')
            keeperKnowledge = keeperKnowledge + '\n\n' + duplicateKnowledge
          }
        } else if (duplicateKnowledge && !keeperKnowledge) {
          keeperKnowledge = duplicateKnowledge
        }

        // Re-point join records
        db.prepare(
          `UPDATE OR IGNORE task_platforms SET platform_id = ? WHERE platform_id = ?`
        ).run(keeperId, duplicateId)
        db.prepare(
          `DELETE FROM task_platforms WHERE platform_id = ?`
        ).run(duplicateId)

        db.prepare(
          `UPDATE OR IGNORE task_execution_platforms SET platform_id = ? WHERE platform_id = ?`
        ).run(keeperId, duplicateId)
        db.prepare(
          `DELETE FROM task_execution_platforms WHERE platform_id = ?`
        ).run(duplicateId)

        // Delete the duplicate
        db.prepare('DELETE FROM platforms WHERE id = ?').run(duplicateId)

        // Update identifiers for next iteration
        Object.assign(keeperIdentifiers, mergedIdentifiers)
      }

      // Update keeper with merged data
      db.prepare(
        `UPDATE platforms SET identifiers = ?, knowledge = ?, workflow_count = ?, last_seen_at = ?, sync_status = 'pending' WHERE id = ?`
      ).run(
        JSON.stringify(keeperIdentifiers),
        keeperKnowledge,
        sorted.reduce((sum, p) => sum + (p.workflow_count as number), 0),
        Math.max(...sorted.map((p) => p.last_seen_at as number)),
        keeperId
      )
    }
  }
}
