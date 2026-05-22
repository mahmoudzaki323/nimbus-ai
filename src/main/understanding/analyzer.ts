/**
 * Local Understanding Analyzer
 *
 * Runs after every capture to check if the LLM understands how recent
 * actions fit into the current task. If confused, immediately asks a question.
 */

import OpenAI from 'openai'
import * as fs from 'fs/promises'
import * as path from 'path'
import { decryptIfNeeded } from '../storage/encryption'
import { getCaptures, getSetting } from '../storage/database'
import { createQuestion } from '../questions/service'
import { QuestionMode, QUESTION_MODE_CONFIG } from '../questions/types'
import { getSystemPrompt } from './prompts'
import { sessionManager } from '../ai/session'
import { getAiKeyManager } from '../sync/ai-key-manager'

// ============================================================================
// Configuration
// ============================================================================

const GROK_BASE_URL = 'https://api.x.ai/v1'
const MODEL = 'grok-4-1-fast'
const CAPTURES_TO_ANALYZE = 5
const MAX_IMAGES_PER_CALL = 5 // Limit images sent to manage API costs

// ============================================================================
// Types
// ============================================================================

/**
 * Represents a single understanding entry from the LLM
 * These accumulate over a session to provide context continuity
 */
interface UnderstandingEntry {
  timestamp: number
  understanding: string
  captureIds: string[]
  confidence?: string
}

/**
 * Capture data structure used for analysis
 */
interface CaptureData {
  id: string
  timestamp: number
  screenshot_path: string | null
  active_app: string | null
  active_url: string | null
  trigger_type: string
  mouse_position: string | null // JSON string with { x: number, y: number }
}

/**
 * Image content for multimodal messages
 */
interface ImageContent {
  type: 'image_url'
  image_url: { url: string }
}

// ============================================================================
// State
// ============================================================================

let aiClient: OpenAI | null = null
let lastAnalyzedCaptureId: string | null = null
let currentUserId: string | null = null
let currentQuestionMode: QuestionMode = 'curious'
let sessionStartTime: number | null = null
let understandingHistory: UnderstandingEntry[] = []
let currentWorkflowSessionId: string | null = null
let analysisInFlight = false
let analysisQueued = false
let hasAskedInteractiveCheckIn = false
let pendingAnsweredQuestions: Array<{ questionText: string; answer: string }> = []

// Maximum number of understanding entries to keep
const MAX_UNDERSTANDING_HISTORY = 20
const INTERACTIVE_CHECK_IN_DELAY_MS = 75_000
const MAX_INTERACTIVE_CHECK_IN_UNDERSTANDING_CHARS = 220
const VALID_QUESTION_MODES: readonly QuestionMode[] = ['curious', 'interactive', 'off']

function resolveQuestionMode(
  mode: string | null | undefined,
  fallback: QuestionMode = 'curious'
): QuestionMode {
  if (mode && VALID_QUESTION_MODES.includes(mode as QuestionMode)) {
    return mode as QuestionMode
  }
  return fallback
}

function readQuestionModeSetting(fallback: QuestionMode): QuestionMode {
  return resolveQuestionMode(getSetting('question_mode'), fallback)
}

function buildInteractiveCheckInQuestion(understanding: string): string {
  const normalizedUnderstanding = understanding.replace(/\s+/g, ' ').trim()
  const boundedUnderstanding =
    normalizedUnderstanding.length > MAX_INTERACTIVE_CHECK_IN_UNDERSTANDING_CHARS
      ? normalizedUnderstanding.slice(0, MAX_INTERACTIVE_CHECK_IN_UNDERSTANDING_CHARS).trimEnd()
      : normalizedUnderstanding
  const summary =
    /[.!?]$/.test(boundedUnderstanding) || boundedUnderstanding.length === 0
      ? boundedUnderstanding
      : `${boundedUnderstanding}.`

  return `Quick check: am I understanding this workflow correctly? I think you're working on: ${summary}`
}

// ============================================================================
// Initialization
// ============================================================================

/**
 * Initialize the analyzer with user context and question mode
 * Resets all session state including understanding history and session timing
 *
 * @param userId - The user's ID
 * @param questionMode - The user's question mode preference (defaults to 'curious')
 */
export function initAnalyzer(userId: string, questionMode: QuestionMode = 'curious'): void {
  console.log('[Analyzer] >>>>>>>>>> initAnalyzer() CALLED <<<<<<<<<<')
  currentUserId = userId
  currentQuestionMode = readQuestionModeSetting(questionMode)
  sessionStartTime = Date.now()
  lastAnalyzedCaptureId = null
  currentWorkflowSessionId = null
  analysisInFlight = false
  analysisQueued = false
  hasAskedInteractiveCheckIn = false
  pendingAnsweredQuestions = []
  aiClient = null // Reset client so fresh key is fetched
  understandingHistory = [] // Reset understanding for new session
  console.log('[Analyzer] Initialized for user:', userId)
  console.log('[Analyzer] Question mode:', currentQuestionMode)
  console.log('[Analyzer] Session started at:', new Date(sessionStartTime).toISOString())
  console.log('[Analyzer] Understanding history reset for new session')
}

/**
 * Initialize the AI client using AiKeyManager (fetches from backend or env fallback)
 */
async function getClient(): Promise<OpenAI | null> {
  if (aiClient) return aiClient

  try {
    const aiKeyManager = getAiKeyManager()
    const apiKey = await aiKeyManager.getKey()

    console.log('[Analyzer] Got API key from AiKeyManager, length:', apiKey?.length || 0)
    console.log('[Analyzer] Creating AI client with base URL:', GROK_BASE_URL)
    aiClient = new OpenAI({
      apiKey,
      baseURL: GROK_BASE_URL,
    })

    return aiClient
  } catch (error) {
    console.warn('[Analyzer] Failed to get API key:', error instanceof Error ? error.message : error)
    return null
  }
}

// ============================================================================
// Understanding History Management
// ============================================================================

/**
 * Store a new understanding entry in the history
 * Maintains a rolling window of MAX_UNDERSTANDING_HISTORY entries
 */
function storeUnderstanding(understanding: string, captureIds: string[]): void {
  const entry: UnderstandingEntry = {
    timestamp: Date.now(),
    understanding,
    captureIds,
  }

  understandingHistory.push(entry)

  // Keep only the last MAX_UNDERSTANDING_HISTORY entries
  if (understandingHistory.length > MAX_UNDERSTANDING_HISTORY) {
    understandingHistory = understandingHistory.slice(-MAX_UNDERSTANDING_HISTORY)
  }

  console.log(
    `[Analyzer] Stored understanding (${understandingHistory.length}/${MAX_UNDERSTANDING_HISTORY}):`,
    understanding
  )
}

/**
 * Format timestamp for display in prompts
 */
function formatTime(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString()
}

/**
 * Build the understanding history section for the user prompt
 */
function buildUnderstandingHistoryContext(): string {
  if (understandingHistory.length === 0) {
    return 'No previous understanding yet - this is the start of the session.'
  }

  return understandingHistory
    .map((entry) => `- [${formatTime(entry.timestamp)}] ${entry.understanding}`)
    .join('\n')
}

/**
 * Get the current understanding history (for external access/debugging)
 */
export function getUnderstandingHistory(): UnderstandingEntry[] {
  return [...understandingHistory]
}

// ============================================================================
// Screenshot Processing
// ============================================================================

/**
 * Read a screenshot file and encode it as base64 for multimodal LLM input
 *
 * @param screenshotPath - Path to the screenshot file
 * @returns ImageContent object or null if file doesn't exist or can't be read
 */
async function readScreenshotAsBase64(screenshotPath: string): Promise<ImageContent | null> {
  try {
    const rawData = await fs.readFile(screenshotPath)
    // Decrypt if encrypted (backward compatible with legacy unencrypted files)
    const imageData = decryptIfNeeded(rawData)

    // Determine image format from extension
    const ext = path.extname(screenshotPath).toLowerCase()
    let mimeType = 'image/jpeg' // Default to JPEG
    if (ext === '.png') {
      mimeType = 'image/png'
    } else if (ext === '.webp') {
      mimeType = 'image/webp'
    }

    return {
      type: 'image_url',
      image_url: { url: `data:${mimeType};base64,${imageData.toString('base64')}` },
    }
  } catch (error) {
    // Gracefully handle missing files or read errors
    console.log(`[Analyzer] Could not read screenshot: ${screenshotPath}`, error)
    return null
  }
}

/**
 * Process captures and extract screenshot images as base64 for LLM
 * Limits to MAX_IMAGES_PER_CALL to manage API costs
 *
 * @param captures - Array of capture data
 * @returns Array of ImageContent objects (filtered, non-null)
 */
async function getScreenshotImages(captures: CaptureData[]): Promise<ImageContent[]> {
  // Take only the last MAX_IMAGES_PER_CALL captures with screenshots
  const capturesWithScreenshots = captures
    .filter((c) => c.screenshot_path)
    .slice(-MAX_IMAGES_PER_CALL)

  const imagePromises = capturesWithScreenshots.map(async (c) => {
    if (!c.screenshot_path) return null
    return readScreenshotAsBase64(c.screenshot_path)
  })

  const results = await Promise.all(imagePromises)
  return results.filter((img): img is ImageContent => img !== null)
}

// ============================================================================
// Main Analysis
// ============================================================================

/**
 * Trigger analysis after a capture.
 * Runs analysis immediately for every capture.
 */
export function triggerAnalysis(): void {
  console.log('[Analyzer] >>>>>>>>>> triggerAnalysis() CALLED <<<<<<<<<<')
  if (analysisInFlight) {
    analysisQueued = true
    return
  }

  analysisInFlight = true
  runAnalysis()
    .catch((err) => {
      console.error('[Analyzer] Analysis failed:', err)
    })
    .finally(() => {
      analysisInFlight = false
      if (analysisQueued) {
        analysisQueued = false
        setTimeout(() => {
          triggerAnalysis()
        }, 0)
      }
    })
}

/**
 * Run the analysis on recent captures
 * Respects question mode and minimum observation time requirements
 */
async function runAnalysis(): Promise<void> {
  const activeSession = sessionManager.getState()
  if (!activeSession || activeSession.status !== 'recording') {
    return
  }

  if (activeSession.id !== currentWorkflowSessionId) {
    currentWorkflowSessionId = activeSession.id
    sessionStartTime = activeSession.startedAt
    lastAnalyzedCaptureId = null
    understandingHistory = []
    hasAskedInteractiveCheckIn = false
    console.log('[Analyzer] Switched to active workflow session:', activeSession.id)
  }

  const modeFromSettings = readQuestionModeSetting(currentQuestionMode)
  if (modeFromSettings !== currentQuestionMode) {
    console.log(
      `[Analyzer] Question mode updated from settings: ${currentQuestionMode} -> ${modeFromSettings}`
    )
    currentQuestionMode = modeFromSettings
  }

  console.log('[Analyzer] ========== RUN ANALYSIS CALLED ==========')
  console.log('[Analyzer] currentQuestionMode:', currentQuestionMode)
  console.log('[Analyzer] currentUserId:', currentUserId)
  console.log('[Analyzer] sessionStartTime:', sessionStartTime)

  // Check if question mode is 'off' - skip analysis entirely
  if (currentQuestionMode === 'off') {
    console.log('[Analyzer] Question mode is off, skipping analysis')
    return
  }

  // Check if we've observed long enough for this mode
  const effectiveSessionStart = activeSession.startedAt ?? sessionStartTime
  if (effectiveSessionStart !== null) {
    const elapsed = Date.now() - effectiveSessionStart
    const config = QUESTION_MODE_CONFIG[currentQuestionMode]
    if (elapsed < config.minObservationMs) {
      const remainingSeconds = Math.ceil((config.minObservationMs - elapsed) / 1000)
      console.log(`[Analyzer] Still in observation period for ${currentQuestionMode} mode (${remainingSeconds}s remaining)`)
      return
    }
  }

  const client = await getClient()
  if (!client || !currentUserId) {
    return
  }

  // Get last 5 captures
  const captures = getCaptures({
    limit: CAPTURES_TO_ANALYZE,
    order: 'desc',
    from_timestamp: effectiveSessionStart ?? undefined
  }) as CaptureData[]

  if (captures.length < 2) {
    // Need at least 2 captures to understand a flow
    return
  }

  // Check if we already analyzed this set
  const latestCaptureId = captures[0].id
  if (latestCaptureId === lastAnalyzedCaptureId) {
    return
  }
  lastAnalyzedCaptureId = latestCaptureId

  console.log(`[Analyzer] Analyzing ${captures.length} recent captures`)

  // Reverse to get oldest to newest order
  const orderedCaptures = [...captures].reverse()

  // Get capture IDs for storing with understanding
  const captureIds = orderedCaptures.map((c) => c.id)

  // Build text context for LLM
  const context = buildContext(orderedCaptures)

  try {
    // Analyze with LLM including screenshot images
    console.log('[Analyzer] ========== CALLING LLM ==========')
    console.log('[Analyzer] Mode:', currentQuestionMode)
    console.log('[Analyzer] Context:', context)

    const result = await analyzeWithLLM(client, context, orderedCaptures, currentQuestionMode)

    console.log('[Analyzer] ========== LLM RESPONSE ==========')
    console.log('[Analyzer] Full result:', JSON.stringify(result, null, 2))
    console.log('[Analyzer] ===================================')

    if (result.needsClarification && result.question) {
      // LLM is confused - ask the user immediately
      console.log('[Analyzer] LLM needs clarification:', result.question)
      console.log('[Analyzer] Question type:', result.questionType)
      console.log('[Analyzer] Suggested answers:', result.suggestedAnswers)

      if (!activeSession.id) {
        console.warn('[Analyzer] Skipping question creation - no active workflow session ID')
        return
      }

      await createQuestion({
        userId: currentUserId,
        workflowId: activeSession.id,
        questionText: result.question,
        suggestedAnswers: result.suggestedAnswers,
      })
      hasAskedInteractiveCheckIn = true
    } else if (!result.needsClarification && result.understanding) {
      // LLM understood - store the understanding for context continuity
      console.log('[Analyzer] LLM understood the task:', result.understanding)

      if (
        currentQuestionMode === 'interactive' &&
        !hasAskedInteractiveCheckIn &&
        effectiveSessionStart !== null &&
        Date.now() - effectiveSessionStart >= INTERACTIVE_CHECK_IN_DELAY_MS
      ) {
        const checkInQuestion = await createQuestion({
          userId: currentUserId,
          workflowId: activeSession.id,
          questionText: buildInteractiveCheckInQuestion(result.understanding),
          suggestedAnswers: [
            "Yes, that's accurate",
            'Partly accurate, but missing context',
            "No, that's not what I'm doing"
          ]
        })

        if (checkInQuestion) {
          hasAskedInteractiveCheckIn = true
          console.log('[Analyzer] Interactive check-in question created')
        }
      }

      storeUnderstanding(result.understanding, captureIds)
    }
  } catch (error) {
    console.error('[Analyzer] LLM call failed:', error)
  }
}

/**
 * Parse click coordinates from mouse_position JSON string
 */
function parseClickCoordinates(mousePosition: string | null): { x: number; y: number } | null {
  if (!mousePosition) return null

  try {
    const parsed = JSON.parse(mousePosition)
    if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
      return { x: parsed.x, y: parsed.y }
    }
    return null
  } catch {
    return null
  }
}

/**
 * Build context from captures for the LLM
 * Includes app name, window title, URL, trigger type, and click coordinates when available
 */
function buildContext(captures: CaptureData[]): string {
  const steps = captures.map((c) => {
    let app = 'Unknown'
    let windowTitle = ''

    if (c.active_app) {
      try {
        const appData = JSON.parse(c.active_app)
        app = appData.name || 'Unknown'
        windowTitle = appData.window_title || ''
      } catch {
        // ignore
      }
    }

    const time = formatTime(c.timestamp)
    const trigger = c.trigger_type || 'unknown'

    // Parse click coordinates if present
    const clickCoords = parseClickCoordinates(c.mouse_position)
    const clickInfo = clickCoords ? ` at (${clickCoords.x}, ${clickCoords.y})` : ''

    return `[${time}] ${app}${windowTitle ? ` - "${windowTitle}"` : ''}
Trigger: ${trigger}${clickInfo}
${c.active_url ? `URL: ${c.active_url}` : ''}`
  }).join('\n\n')

  return steps
}

/**
 * Call the LLM to analyze the context
 */
interface AnalysisResult {
  needsClarification: boolean
  question?: string
  questionType?: 'task_id' | 'intent' | 'context'
  suggestedAnswers?: string[]
  understanding?: string
}

async function analyzeWithLLM(
  client: OpenAI,
  context: string,
  captures: CaptureData[],
  mode: QuestionMode
): Promise<AnalysisResult> {
  // Get the mode-specific system prompt
  const systemPrompt = getSystemPrompt(mode)

  // This shouldn't happen since we check for 'off' mode earlier,
  // but handle it gracefully just in case
  if (!systemPrompt) {
    console.log('[Analyzer] No system prompt available for mode:', mode)
    return { needsClarification: false, understanding: 'Analysis disabled for this mode' }
  }

  console.log(`[Analyzer] Using ${mode} mode system prompt`)

  // Build understanding history context
  const understandingHistoryContext = buildUnderstandingHistoryContext()

  // Read screenshot images first so we know the count
  const screenshotImages = await getScreenshotImages(captures)
  const imageCount = screenshotImages.length
  console.log(`[Analyzer] Sending ${imageCount} screenshot images to LLM`)

  // Drain answered questions buffer
  const answeredQuestions = pendingAnsweredQuestions.splice(0)
  const answeredQuestionsContext = answeredQuestions.length > 0
    ? answeredQuestions.map((qa) => `Q: "${qa.questionText}"\nA: "${qa.answer}"`).join('\n')
    : ''

  // Build the enhanced user prompt with understanding history, new activity, and screenshot reference
  const userPrompt = `## Your Previous Understanding
${understandingHistoryContext}
${answeredQuestionsContext ? `\n## Answered Questions\nThe user answered the following questions you asked:\n${answeredQuestionsContext}\n\nUse these answers to correct or refine your understanding.` : ''}

## New Activity Since Last Analysis
${context}

## Screenshots
You have been provided ${imageCount} screenshot(s) from this activity. Examine them carefully to understand what the user is doing.

## Your Task
Based on your previous understanding${answeredQuestions.length > 0 ? ', the user\'s answers to your questions,' : ''} and the new activity, what is the user doing now?
- If continuing the same task → refine your understanding
- If switched tasks → note the transition
- Only ask if you cannot figure it out from observation`

  // Build multimodal content array
  type TextContent = { type: 'text'; text: string }
  const userContent: (TextContent | ImageContent)[] = [
    { type: 'text', text: userPrompt },
    ...screenshotImages,
  ]

  const completion = await client.chat.completions.create({
    model: MODEL,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userContent },
    ],
    max_tokens: 300,
    temperature: 0.3,
    response_format: { type: 'json_object' },
  })

  const content = completion.choices[0]?.message?.content || '{}'

  try {
    return JSON.parse(content)
  } catch {
    console.error('[Analyzer] Failed to parse LLM response:', content)
    return { needsClarification: false, understanding: 'Could not parse response' }
  }
}

// ============================================================================
// Cleanup
// ============================================================================

/**
 * Notify the analyzer that a question was answered.
 * The answer will be included in the next LLM analysis call.
 */
export function notifyQuestionAnswered(questionText: string, answer: string): void {
  pendingAnsweredQuestions.push({ questionText, answer })
  console.log(`[Analyzer] Question answered: "${questionText}" → "${answer}"`)
}

export function shutdownAnalyzer(): void {
  aiClient = null
  currentUserId = null
  currentWorkflowSessionId = null
  analysisInFlight = false
  analysisQueued = false
  hasAskedInteractiveCheckIn = false
  pendingAnsweredQuestions = []
  understandingHistory = []
  sessionStartTime = null
  console.log('[Analyzer] Shutdown complete')
}
