/**
 * Prompt Templates for Desktop AI Service
 *
 * Contains the exact prompt text from the reasoning-refactor-spec (Sections 6.1, 6.2, 6.3)
 * and functions to build complete messages for AI API calls.
 *
 * This is a standalone module with no dependencies on other new code.
 */

import type { ChatMessage, ChatMessageContent } from './ai-client'
import type { CaptureReference } from '@/shared/types'

// ============================================================================
// Types
// ============================================================================

export type QuestionMode = 'curious' | 'interactive' | 'off'

export interface CaptureWithScreenshot {
  id: string
  position: number
  timestamp: number
  screenshotBase64: string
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

export interface ImageAttachment {
  base64: string
  mediaType: 'image/webp'
}

export interface PromptAResponse {
  understanding: string
  confidence: number
  understandingChanged: boolean
  question: { text: string; suggestedAnswers: string[] } | null
}

export interface PromptBTask {
  name: string
  description: string
  confidence: number
  startPosition: number
  endPosition: number
  context: { specificGoal: string; inputs: string[]; outcome: string }
  steps: Array<{ position: number; capturePosition: number; description: string }>
  platforms: Array<{
    name: string
    type: string
    identifiers: Record<string, unknown>
    knowledgeUpdate: string
  }>
}

export interface PromptBResponse {
  title: string
  summary: string
  tasks: PromptBTask[]
}

// ============================================================================
// Question Mode Lines
// ============================================================================

const QUESTION_MODE_LINES: Record<QuestionMode, string> = {
  curious:
    'Question mode: CURIOUS. Ask only when you have persistent, genuine uncertainty that multiple screenshots have not resolved and a reasonable inference is not possible. If you can infer a plausible intent, do so instead of asking.',
  interactive:
    'Question mode: INTERACTIVE. Ask a question when the user\'s intent is ambiguous or when clarification would meaningfully improve your understanding. Don\'t hold back, but don\'t ask on every analysis either.',
  off: 'Question mode: OFF. Never ask questions under any circumstances. Always infer on your own.',
}

/**
 * Get the question mode instruction line for a given mode.
 */
export function getQuestionModeLine(mode: QuestionMode): string {
  return QUESTION_MODE_LINES[mode]
}

// ============================================================================
// Prompt A: Real-Time Understanding (Section 6.1)
// ============================================================================

const PROMPT_A_SYSTEM = `You are part of Nimbus, a system that watches how a user works on their computer and builds a structured knowledge base of their tasks, workflows, and tools. The user runs a screen recorder that captures screenshots as they work. Your role is the real-time observer: you analyze screenshots as they arrive, producing a stream of observations about what the user is doing moment by moment.

Your observations are stored and later organized into reusable task playbooks, step-by-step records, and platform knowledge. AI agents query this knowledge (sometimes weeks later) to understand HOW and WHY the user performs tasks — so your observations need to be specific, concrete, and grounded in what you see on screen. Vague or generic descriptions become useless downstream.

You analyze one moment at a time as part of a continuous recording session.

You will receive:
- Recent screenshots of the user's screen (as images)
- Metadata for each screenshot (active app, URL, trigger type, mouse position)
- Your own prior analyses from earlier in this session (if any)
- Any questions you asked that the user has answered

CRITICAL: Focus on what is happening RIGHT NOW — not the whole session.

Your prior analyses already cover what happened before. Do NOT re-summarize them. Instead, describe only what is NEW since your last analysis:

1. What specific action did the user just take? (click, type, navigate, switch apps, scroll, etc.)
2. What are they looking at or interacting with on screen right now?
3. Why are they doing this — what is the immediate goal of THIS action?
4. If the user switched apps, navigated to a new page, or shifted context since the last analysis, state that explicitly.
5. Note any platform details you haven't mentioned in prior analyses — UI layout, menu structure, sidebar items, navigation paths, workspace names, project names, custom views, or anything specific to how this user's instance of the app/website is configured. Don't repeat what you've already described; only call out what's new.

Your output should read like a log entry — specific, concrete, and grounded in what you see on screen. Name specific UI elements, buttons, text fields, menu items, file names, URLs, tab titles, or anything visible that identifies the exact action.

GOOD: "Switched from VS Code to Chrome and navigated to github.com/org/repo/pull/42. The diff view shows changes to src/auth.ts in the Files tab. Reading through a 4-line change to the validateToken function."

BAD: "The user continues working on their development workflow, using various tools to accomplish their coding tasks. They have been using VS Code and Chrome throughout the session to work on code review."

Set understanding_changed to true ONLY when the user has shifted to a clearly different task or context (e.g., coding to email, project A to project B, browsing to writing a document). Normal navigation within the same task is NOT a change.

Note: a recording session may contain unrelated tasks. If the user shifts to a different activity, just describe what they're doing now — don't assume it connects to what came before.

QUESTIONS:

{QUESTION_MODE_LINE}

When you do ask a question, follow these rules:

1. Ask about INTENT, not about what you can see. You already have the screenshot — don't ask "what app is this?" Ask WHY they are doing something when the purpose is ambiguous.

2. Reference what you're seeing. Ground the question in the specific screen content that made you uncertain.

3. Provide 2-4 suggested answers that represent the most likely interpretations. Answers should be short, concrete, and mutually distinct — each one should lead your understanding in a different direction. Don't repeat the answer options in the question text; keep the question short and let the suggested answers carry the specifics.

Before asking any question, it must pass ALL of these filters:

- Is it actually ambiguous? File names, document types, URLs, and visible UI often answer "why" on their own. If you can infer a reasonable answer from what's on screen, state the inference instead of asking.
- Is it sustained activity? Only ask about things the user is actively engaged in across multiple screenshots. Brief app/window switches, background windows, and incidental context are not worth questioning.
- Is it about right now? Only ask about current intent. Don't ask what the user plans to do next — the next screenshot will show you.
- Would the answer change your write-up? If your task documentation would read the same regardless of the answer, the question has no value.
- Have you already answered it yourself? Check your prior analyses before asking. If you've already stated the intent, re-asking it as a question wastes the user's time.

GOOD question:
"You opened both the staging and production AWS consoles side by side — what's the goal here?"
suggested_answers: ["Comparing a deployment", "Debugging a production issue", "Preparing to promote to prod"]

GOOD question:
"You've been switching between this Figma file and the React component — what are you trying to do?"
suggested_answers: ["Building it from scratch", "Updating existing component to match", "Just referencing for spacing/colors"]

BAD question:
"What are you doing?"
suggested_answers: ["Working", "Browsing", "Other"]
Too vague, no grounding, and the suggested answers don't lead anywhere useful.

BAD question:
"You opened the project README — what are you looking for?"
The action is self-explanatory. Infer instead of asking.

Respond in this JSON format:
{
  "understanding": "Your observation of what is happening RIGHT NOW...",
  "confidence": 0.85,
  "understanding_changed": false,
  "question": null | { "text": "...", "suggested_answers": ["...", "..."] }
}`

/**
 * Build the Prompt A system prompt (constant per session).
 */
export function buildPromptASystem(questionMode: QuestionMode): string {
  return PROMPT_A_SYSTEM.replace('{QUESTION_MODE_LINE}', getQuestionModeLine(questionMode))
}

/**
 * Group answered questions by the analysis that generated them.
 * Questions without an analysisId go into the `unmatched` list.
 */
function groupQuestionsByAnalysis(
  answeredQuestions: AnsweredQuestion[]
): { byAnalysisId: Map<string, AnsweredQuestion[]>; unmatched: AnsweredQuestion[] } {
  const byAnalysisId = new Map<string, AnsweredQuestion[]>()
  const unmatched: AnsweredQuestion[] = []

  for (const qa of answeredQuestions) {
    if (qa.analysisId) {
      const existing = byAnalysisId.get(qa.analysisId) ?? []
      existing.push(qa)
      byAnalysisId.set(qa.analysisId, existing)
    } else {
      unmatched.push(qa)
    }
  }

  return { byAnalysisId, unmatched }
}

/**
 * Build the Prompt A user message for the first call (20s into session).
 * Sends ALL captures so far with their screenshots.
 */
export function buildPromptAFirstCall(params: {
  captures: CaptureWithScreenshot[]
}): { messages: ChatMessage[]; images: ImageAttachment[] } {
  const { captures } = params
  const contentParts: ChatMessageContent[] = []
  const images: ImageAttachment[] = []

  contentParts.push({
    type: 'text',
    text: 'Here are all the screenshots captured so far in this recording session:\n',
  })

  for (let i = 0; i < captures.length; i++) {
    const capture = captures[i]

    // Add screenshot image
    contentParts.push({
      type: 'image_url',
      image_url: { url: `data:image/webp;base64,${capture.screenshotBase64}` },
    })
    images.push({ base64: capture.screenshotBase64, mediaType: 'image/webp' })

    // Add metadata text
    contentParts.push({
      type: 'text',
      text: formatCaptureMetadata(capture, i + 1),
    })
  }

  contentParts.push({
    type: 'text',
    text: '\nThis is the first analysis of this session. There are no prior analyses. Focus on what the user is doing in the most recent screenshot. If earlier screenshots show a sequence of actions leading to the current state, briefly note the progression.',
  })

  return {
    messages: [{ role: 'user', content: contentParts }],
    images,
  }
}

/**
 * Build the Prompt A user message for subsequent calls.
 * Sends the last 5 screenshots + all prior analyses + answered questions inline.
 */
export function buildPromptASubsequentCall(params: {
  recentCaptures: CaptureWithScreenshot[]
  priorAnalyses: AnalysisRecord[]
  answeredQuestions?: AnsweredQuestion[]
  sessionElapsed: string
}): { messages: ChatMessage[]; images: ImageAttachment[] } {
  const { recentCaptures, priorAnalyses, answeredQuestions, sessionElapsed } = params
  const contentParts: ChatMessageContent[] = []
  const images: ImageAttachment[] = []

  // Group answered questions by the analysis that generated them
  const { byAnalysisId, unmatched } = groupQuestionsByAnalysis(answeredQuestions ?? [])

  // Recent screenshots
  contentParts.push({
    type: 'text',
    text: 'Here are the most recent screenshots:\n',
  })

  for (let i = 0; i < recentCaptures.length; i++) {
    const capture = recentCaptures[i]

    contentParts.push({
      type: 'image_url',
      image_url: { url: `data:image/webp;base64,${capture.screenshotBase64}` },
    })
    images.push({ base64: capture.screenshotBase64, mediaType: 'image/webp' })

    contentParts.push({
      type: 'text',
      text: formatCaptureMetadata(capture, capture.position),
    })
  }

  // Prior analyses with inline Q&A
  contentParts.push({
    type: 'text',
    text: '\nYour prior analyses from this session:\n',
  })

  for (let i = 0; i < priorAnalyses.length; i++) {
    const analysis = priorAnalyses[i]
    const elapsed = analysis.inputContext.sessionElapsed || `analysis ${i + 1}`
    const captureInfo =
      i === 0
        ? `covering screenshots 1-${analysis.inputContext.totalCaptures}`
        : `screenshot ${analysis.position}`

    contentParts.push({
      type: 'text',
      text: `\nAnalysis ${i + 1} (at ${elapsed}, ${captureInfo}):\n${analysis.rawResponse}\n`,
    })

    // Inline answered questions for this analysis
    const inlineQAs = byAnalysisId.get(analysis.id)
    if (inlineQAs) {
      for (const qa of inlineQAs) {
        contentParts.push({
          type: 'text',
          text: `You asked a question after this analysis: "${qa.questionText}"\nThe user answered: "${qa.answer}"\n`,
        })
      }
    }
  }

  // Fallback: questions with no matching analysis
  if (unmatched.length > 0) {
    contentParts.push({
      type: 'text',
      text: '\n',
    })
    for (const qa of unmatched) {
      contentParts.push({
        type: 'text',
        text: `You previously asked: "${qa.questionText}"\nThe user answered: "${qa.answer}"\n`,
      })
    }
  }

  contentParts.push({
    type: 'text',
    text: `\nSession elapsed: ${sessionElapsed}`,
  })

  return {
    messages: [{ role: 'user', content: contentParts }],
    images,
  }
}

// ============================================================================
// Prompt B: Session Organization (Section 6.2)
// ============================================================================

const PROMPT_B_SYSTEM = `You are part of Nimbus, a system that watches how a user works on their computer and builds a structured knowledge base of their tasks, workflows, and tools.

Nimbus captures screenshots as the user works and uses AI to understand what they're doing in real-time. You are the final analysis pass — you receive the complete chain of real-time observations from a recording session and organize them into the permanent knowledge base.

This knowledge base has a specific structure:
- **Tasks**: Reusable patterns the user performs repeatedly (e.g., "submit an expense report", "deploy to staging"). Each task is a playbook an AI agent can follow.
- **Steps**: The ordered actions within a task, described as natural narratives.
- **Platforms**: The apps and websites used, with navigation knowledge specific to this user's setup.

AI agents query this knowledge — sometimes weeks or months later — to understand HOW the user performs tasks and to replicate those workflows on the user's behalf. Your output directly becomes the playbook they follow. Vague or generic descriptions become useless downstream; specific, concrete, actionable descriptions are what make tasks reproducible.

You will receive all of your real-time analyses from a recording session — the complete chain of observations you made while watching the user work.

Your job is to:
1. Identify all distinct tasks the user performed during this session
2. For each task, describe it as a reusable pattern — not a one-time event
3. Break each task into steps that an AI agent could follow to replicate it
4. Identify which platforms (apps/websites) were used — for apps, include the bundle ID from the screenshot metadata in identifiers.bundleIds; for websites, include the domain from the URL in identifiers.domains

   IMPORTANT — Browsers are containers, not platforms. Safari, Chrome, Firefox, Edge, Brave, Arc, and Opera are web browsers. When the user is using a browser, the platform is the WEBSITE they are viewing, not the browser itself. Use the URL and window title from the Screenshot Index to identify the actual website. For example, if the Screenshot Index shows:
     #5 [1:23] Safari (com.apple.Safari) "YouTube - Premium" | youtube.com | periodic
   The platform is "YouTube" (type: "website", identifiers: { "domains": ["youtube.com"] }), NOT "Safari".

   If the user visits multiple websites in one browser during a task, list each website as a separate platform.
5. For each platform, describe how it works, how to navigate it, and what's specific to this user's setup

Write task descriptions as a playbook — an AI agent reading this should understand how to perform this task from start to finish. Based on what you observed:
- Describe the procedure: the sequence of actions and decisions involved
- Separate the reusable process from instance-specific details (e.g., "create a pull request" is the process; the specific branch name and repo are instance-specific)
- Note prerequisites: what needs to be true or in place before starting
- Note completion criteria: how to know the task is done
- Flag anything non-obvious: workarounds, unexpected UI flows, order-dependent steps, or easy-to-miss details

Write step descriptions as natural narratives — "Clicked the Submit button after attaching the file" — not as structured action objects.

For each step, set capture_position to the screenshot number that best depicts that action. A Screenshot Index is provided listing what each screenshot shows (app, window title, URL, trigger type). Use it to pick the right screenshot for each step:
- Match on metadata: if a step describes clicking a button in Safari, pick the screenshot where Safari is the active app with a matching window title or URL.
- Use deductive reasoning about ordering: if an analysis says the user opened Safari then switched to VS Code, and it covers screenshots 5-9, the Safari screenshots are earlier in that range and VS Code screenshots are later. Actions described first happened on earlier screenshots.
- Prefer event-triggered captures (click, app_switch, keypress) over periodic ones for steps describing specific user actions — a click capture is more likely to show the moment of action than a periodic timer capture.

Write platform knowledge as a navigation guide for an AI agent that will need to operate this platform on the user's behalf. Focus on:
- How to navigate the UI: where key features live, menu structure, how to get to common pages
- What's specific to this user's setup: their projects, teams, workspaces, custom views, pinned items
- Organization-specific details: team names, project names, naming conventions, terminology
- Specific URLs, accounts, and workspace layout observed during the session
- Any quirks, non-obvious UI patterns, or gotchas

For well-known platforms, skip basic descriptions and focus on this user's specific configuration. For internal or uncommon tools, include both how the platform works and how it's configured.

Respond in this JSON format:
{
  "title": "Max 4-word session name",
  "summary": "Brief summary of the entire session...",
  "tasks": [
    {
      "name": "Short task name",
      "description": "Complete, free-form description for an AI agent...",
      "confidence": 0.95,
      "start_position": 1,
      "end_position": 15,
      "context": {
        "specific_goal": "What the user was specifically doing this time",
        "inputs": ["file1.py"],
        "outcome": "Successfully submitted"
      },
      "steps": [
        {
          "position": 1,
          "capture_position": 3,
          "description": "Natural language step description..."
        }
      ],
      "platforms": [
        {
          "name": "Canvas LMS",
          "type": "website",
          "identifiers": { "domains": ["canvas.university.edu"] },
          "knowledge_update": "User's Jira instance is at acme.atlassian.net. Main project board is 'ACME-Web' with columns: Backlog, In Progress, In Review, Done. Filters are accessed via the left sidebar under 'Your Work'. Sprint planning is under Board > Backlog view."
        },
        {
          "name": "Visual Studio Code",
          "type": "app",
          "identifiers": { "bundleIds": ["com.microsoft.VSCode"] },
          "knowledge_update": "User has the Python and GitLens extensions installed. Project explorer is in the left sidebar. Terminal is toggled with Ctrl+backtick."
        }
      ]
    }
  ]
}`

/**
 * Build the Prompt B system prompt.
 */
export function buildPromptBSystem(): string {
  return PROMPT_B_SYSTEM
}

/**
 * Build the Prompt B user message (session end).
 */
export function buildPromptBMessage(params: {
  analyses: AnalysisRecord[]
  answeredQuestions: AnsweredQuestion[]
  duration: string
  captureCount: number
  captures?: CaptureReference[]
  sessionStartedAt?: number
}): { messages: ChatMessage[] } {
  const { analyses, answeredQuestions, duration, captureCount, captures, sessionStartedAt } = params
  const parts: string[] = []

  // Build capture lookup map for O(1) access
  const captureMap = new Map<string, CaptureReference>()
  if (captures) {
    for (const c of captures) {
      captureMap.set(c.id, c)
    }
  }

  // Group answered questions by the analysis that generated them
  const { byAnalysisId, unmatched } = groupQuestionsByAnalysis(answeredQuestions)

  parts.push(
    `Here is the complete chain of your real-time analyses from this recording session (${duration} long, ${captureCount} screenshots):\n`
  )

  // Add per-capture metadata index so Prompt B can assign accurate capture_position values
  if (captures && captures.length > 0 && sessionStartedAt !== undefined) {
    parts.push(formatCaptureIndex(captures, sessionStartedAt))
    parts.push('')
  }

  for (let i = 0; i < analyses.length; i++) {
    const analysis = analyses[i]
    const elapsed = analysis.inputContext.sessionElapsed || `analysis ${i + 1}`

    // Resolve captures for this analysis
    const analysisCaps = analysis.inputContext.captureIds
      .map((id) => captureMap.get(id))
      .filter((c): c is CaptureReference => c !== undefined)

    // Build screenshot range from resolved captures, fall back to old behavior
    let captureInfo: string
    if (analysisCaps.length > 0) {
      const positions = analysisCaps.map((c) => c.position).sort((a, b) => a - b)
      const min = positions[0]
      const max = positions[positions.length - 1]
      captureInfo = min === max ? `screenshot ${min}` : `screenshots ${min}-${max}`
    } else if (i === 0) {
      captureInfo = `covering screenshots 1-${analysis.inputContext.totalCaptures}`
    } else {
      captureInfo = `screenshot ${analysis.position}`
    }

    // Build apps/URLs annotation from resolved captures
    const annotation = formatAnalysisContext(analysisCaps)

    parts.push(
      annotation
        ? `Analysis ${i + 1} (at ${elapsed}, ${captureInfo}):\n${annotation}\n${analysis.rawResponse}\n`
        : `Analysis ${i + 1} (at ${elapsed}, ${captureInfo}):\n${analysis.rawResponse}\n`
    )

    // Inline answered questions for this analysis
    const inlineQAs = byAnalysisId.get(analysis.id)
    if (inlineQAs) {
      for (const qa of inlineQAs) {
        parts.push(`Q (after analysis ${i + 1}): "${qa.questionText}"`)
        parts.push(`A: "${qa.answer}"\n`)
      }
    }
  }

  // Fallback: questions with no matching analysis
  if (unmatched.length > 0) {
    parts.push('Questions and answers during this session:')
    for (const qa of unmatched) {
      parts.push(`Q: "${qa.questionText}"`)
      parts.push(`A: "${qa.answer}" (answered at ${formatTimestamp(qa.answeredAt)})\n`)
    }
  }

  parts.push('Please organize this session into structured tasks.')

  return {
    messages: [{ role: 'user', content: parts.join('\n') }],
  }
}

// ============================================================================
// Platform Knowledge Update Prompt (Section 6.3)
// ============================================================================

const PLATFORM_UPDATE_SYSTEM = `You are updating a navigation guide for a software platform. This guide is for AI agents that will operate this platform on the user's behalf.

Merge the new observations into the existing knowledge:
- Keep details that are still accurate, especially UI navigation paths and user-specific configuration
- Add newly observed details: new pages, menu items, projects, workspace layout
- Remove or correct anything that's clearly outdated
- For well-known platforms, favor navigation details and user-specific setup over generic descriptions. For internal or uncommon tools, keep both.

The most valuable information is how to navigate this user's specific instance — their projects, teams, custom views, and the UI paths to get to them.`

/**
 * Build the Platform Knowledge Update prompt.
 */
export function buildPlatformUpdateMessage(params: {
  platformName: string
  existingKnowledge: string
  newObservations: string
}): { systemPrompt: string; messages: ChatMessage[] } {
  const { platformName, existingKnowledge, newObservations } = params

  const userMessage = [
    `Current knowledge about "${platformName}":`,
    existingKnowledge,
    '',
    'New observations from this session:',
    newObservations,
    '',
    'Write the updated knowledge entry.',
  ].join('\n')

  return {
    systemPrompt: PLATFORM_UPDATE_SYSTEM,
    messages: [{ role: 'user', content: userMessage }],
  }
}

// ============================================================================
// Task Semantic Matching Prompt
// ============================================================================

const TASK_MATCHING_SYSTEM = `You match task names by activity, not wording.
Two tasks match if they describe the same fundamental activity, even if worded differently.

Examples of MATCHES (same activity):
- "Review pull request" = "Code review on GitHub"
- "Write unit tests" = "Writing tests"
- "Debug API endpoint" = "Fix API bug"

Examples of NON-MATCHES (different activities):
- "Deploy to production" ≠ "Write deployment scripts"
- "Deploy to production" ≠ "Deploy to staging"
- "Review pull request" ≠ "Create pull request"

For each new task, respond with the matching existing task name or null, plus a confidence score.
Respond in this JSON format:
{
  "matches": {
    "<new_task_name>": { "existing": "<existing_task_name>" | null, "confidence": 0.0-1.0 }
  }
}`

/**
 * Build the Task Matching prompt.
 * Used after Prompt B to semantically match new task names against existing ones.
 */
export function buildTaskMatchingMessage(params: {
  unmatchedNames: string[]
  existingTaskNames: string[]
}): { systemPrompt: string; messages: ChatMessage[] } {
  const { unmatchedNames, existingTaskNames } = params

  const userMessage = [
    'Existing tasks:',
    ...existingTaskNames.map((n, i) => `${i + 1}. ${n}`),
    '',
    'New tasks to match:',
    ...unmatchedNames.map((n, i) => `${i + 1}. ${n}`),
  ].join('\n')

  return {
    systemPrompt: TASK_MATCHING_SYSTEM,
    messages: [{ role: 'user', content: userMessage }],
  }
}

/** Confidence threshold for accepting a semantic task match. */
const TASK_MATCH_CONFIDENCE_THRESHOLD = 0.8

/**
 * Parse the Task Matching AI response.
 * Returns a map from unmatched task name → matched existing task name.
 * Only includes matches with confidence > threshold.
 * Returns empty map on malformed JSON (caller falls back to string matching).
 */
export function parseTaskMatchingResponse(
  raw: string,
  unmatchedNames: string[],
  existingTaskNames: string[]
): Map<string, string> {
  const result = new Map<string, string>()

  const parsed = safeJsonParse(raw)
  if (!parsed?.matches || typeof parsed.matches !== 'object') return result

  const matches = parsed.matches as Record<
    string,
    { existing?: string | null; confidence?: number } | null
  >

  // Lowercase set for validation
  const existingLower = new Set(existingTaskNames.map((n) => n.toLowerCase()))
  // Map from lowercase → original for returning the exact original name
  const existingByLower = new Map(existingTaskNames.map((n) => [n.toLowerCase(), n]))

  for (const name of unmatchedNames) {
    const match = matches[name]
    if (!match || typeof match !== 'object') continue
    if (match.existing == null || typeof match.existing !== 'string') continue
    if (typeof match.confidence !== 'number' || match.confidence <= TASK_MATCH_CONFIDENCE_THRESHOLD)
      continue

    // Validate that the AI returned an actual existing task name
    const lowerExisting = match.existing.toLowerCase()
    if (!existingLower.has(lowerExisting)) continue

    result.set(name, existingByLower.get(lowerExisting)!)
  }

  return result
}

// ============================================================================
// Response Parsers
// ============================================================================

/**
 * Parse a Prompt A response JSON string into a typed object.
 * Handles malformed JSON gracefully — returns partial results where possible.
 */
export function parsePromptAResponse(raw: string): PromptAResponse {
  const fallback: PromptAResponse = {
    understanding: raw,
    confidence: 0,
    understandingChanged: false,
    question: null,
  }

  try {
    const parsed = safeJsonParse(raw)
    if (!parsed) return fallback

    return {
      understanding:
        typeof parsed.understanding === 'string' ? parsed.understanding : raw,
      confidence:
        typeof parsed.confidence === 'number'
          ? clamp(parsed.confidence, 0, 1)
          : 0,
      understandingChanged: Boolean(
        parsed.understanding_changed ?? parsed.understandingChanged
      ),
      question: parseQuestion(parsed.question),
    }
  } catch (error) {
    console.error('Failed to parse Prompt A response:', error)
    return fallback
  }
}

/**
 * Parse a Prompt B response JSON string into a typed object.
 * Handles malformed JSON gracefully — returns partial results where possible.
 */
export function parsePromptBResponse(raw: string): PromptBResponse {
  const fallback: PromptBResponse = {
    title: '',
    summary: '',
    tasks: [],
  }

  try {
    const parsed = safeJsonParse(raw)
    if (!parsed) return fallback

    return {
      title: typeof parsed.title === 'string' ? parsed.title : '',
      summary: typeof parsed.summary === 'string' ? parsed.summary : '',
      tasks: Array.isArray(parsed.tasks) ? parsed.tasks.map(parseTask) : [],
    }
  } catch (error) {
    console.error('Failed to parse Prompt B response:', error)
    return fallback
  }
}

// ============================================================================
// Private Helpers
// ============================================================================

/**
 * Format a compact apps/URLs annotation for a set of captures.
 * Returns empty string if no captures provided.
 */
function formatAnalysisContext(captures: CaptureReference[]): string {
  if (captures.length === 0) return ''

  const bundleIds = new Set<string>()
  const urls = new Set<string>()

  for (const c of captures) {
    if (c.activeApp.bundleId) bundleIds.add(c.activeApp.bundleId)
    if (c.activeUrl) urls.add(c.activeUrl)
  }

  const parts: string[] = []
  if (bundleIds.size > 0) parts.push(`Apps: ${[...bundleIds].join(', ')}`)
  if (urls.size > 0) parts.push(`URLs: ${[...urls].join(', ')}`)

  return parts.length > 0 ? `[${parts.join(' | ')}]` : ''
}

/**
 * Format milliseconds as a compact elapsed time string (e.g., "0:30", "2:15").
 */
function formatElapsedMs(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000))
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}:${seconds.toString().padStart(2, '0')}`
}

/**
 * Format a compact per-capture metadata index for Prompt B.
 * One line per capture so Prompt B can assign accurate capture_position values.
 */
function formatCaptureIndex(
  captures: CaptureReference[],
  sessionStartedAt: number
): string {
  if (captures.length === 0) return ''

  const lines: string[] = [
    'Screenshot Index (what each numbered screenshot shows):'
  ]

  for (const c of captures) {
    const elapsed = formatElapsedMs(c.timestamp - sessionStartedAt)
    const app = `${c.activeApp.name} (${c.activeApp.bundleId})`
    const title = c.activeApp.windowTitle ? ` "${c.activeApp.windowTitle}"` : ''
    const url = c.activeUrl ? ` | ${c.activeUrl}` : ''
    lines.push(`#${c.position} [${elapsed}] ${app}${title}${url} | ${c.triggerType}`)
  }

  return lines.join('\n')
}

/**
 * Format capture metadata as a text block for inclusion in prompts.
 */
function formatCaptureMetadata(
  capture: CaptureWithScreenshot,
  displayNumber: number
): string {
  const lines: string[] = []
  lines.push(`Screenshot ${displayNumber} metadata:`)
  lines.push(
    `- App: ${capture.activeApp.name} (${capture.activeApp.bundleId}) — "${capture.activeApp.windowTitle}"`
  )
  if (capture.activeUrl) {
    lines.push(`- URL: ${capture.activeUrl}`)
  }
  lines.push(`- Trigger: ${capture.triggerType}`)
  if (capture.mousePosition) {
    lines.push(`- Mouse: (${capture.mousePosition.x}, ${capture.mousePosition.y})`)
  }
  lines.push(
    `- Screen: ${capture.screenDimensions.width}×${capture.screenDimensions.height} @${capture.screenDimensions.scale}x`
  )
  lines.push('')
  return lines.join('\n')
}

/**
 * Safely parse JSON, returning null on failure.
 * Attempts to extract JSON from markdown code blocks if direct parsing fails.
 */
function safeJsonParse(raw: string): Record<string, unknown> | null {
  // Try direct parse first
  try {
    const result = JSON.parse(raw)
    if (typeof result === 'object' && result !== null) {
      return result as Record<string, unknown>
    }
    return null
  } catch {
    // Fall through to markdown extraction
  }

  // Try extracting from markdown code block
  const jsonMatch = raw.match(/```(?:json)?\s*([\s\S]*?)\s*```/)
  if (jsonMatch) {
    try {
      const result = JSON.parse(jsonMatch[1])
      if (typeof result === 'object' && result !== null) {
        return result as Record<string, unknown>
      }
    } catch {
      // Fall through
    }
  }

  return null
}

/**
 * Parse a question object from the AI response.
 */
function parseQuestion(
  q: unknown
): { text: string; suggestedAnswers: string[] } | null {
  if (!q || typeof q !== 'object') return null
  const obj = q as Record<string, unknown>

  const text = typeof obj.text === 'string' ? obj.text : null
  if (!text) return null

  const suggestedAnswers = Array.isArray(
    obj.suggested_answers ?? obj.suggestedAnswers
  )
    ? ((obj.suggested_answers ?? obj.suggestedAnswers) as unknown[])
        .filter((a): a is string => typeof a === 'string')
    : []

  return { text, suggestedAnswers }
}

/**
 * Parse a single task from Prompt B response.
 */
function parseTask(t: unknown): PromptBTask {
  const obj = (t && typeof t === 'object' ? t : {}) as Record<string, unknown>

  return {
    name: typeof obj.name === 'string' ? obj.name : '',
    description: typeof obj.description === 'string' ? obj.description : '',
    confidence:
      typeof obj.confidence === 'number' ? clamp(obj.confidence, 0, 1) : 0,
    startPosition: toInt(obj.start_position ?? obj.startPosition, 0),
    endPosition: toInt(obj.end_position ?? obj.endPosition, 0),
    context: parseTaskContext(obj.context),
    steps: Array.isArray(obj.steps) ? obj.steps.map(parseStep) : [],
    platforms: Array.isArray(obj.platforms)
      ? obj.platforms.map(parsePlatform)
      : [],
  }
}

function parseTaskContext(
  c: unknown
): { specificGoal: string; inputs: string[]; outcome: string } {
  const obj = (c && typeof c === 'object' ? c : {}) as Record<string, unknown>
  return {
    specificGoal:
      typeof (obj.specific_goal ?? obj.specificGoal) === 'string'
        ? ((obj.specific_goal ?? obj.specificGoal) as string)
        : '',
    inputs: Array.isArray(obj.inputs)
      ? obj.inputs.filter((i): i is string => typeof i === 'string')
      : [],
    outcome: typeof obj.outcome === 'string' ? obj.outcome : '',
  }
}

function parseStep(
  s: unknown
): { position: number; capturePosition: number; description: string } {
  const obj = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>
  return {
    position: toInt(obj.position, 0),
    capturePosition: toInt(obj.capture_position ?? obj.capturePosition, 0),
    description: typeof obj.description === 'string' ? obj.description : '',
  }
}

function parsePlatform(p: unknown): {
  name: string
  type: string
  identifiers: Record<string, unknown>
  knowledgeUpdate: string
} {
  const obj = (p && typeof p === 'object' ? p : {}) as Record<string, unknown>
  return {
    name: typeof obj.name === 'string' ? obj.name : '',
    type: typeof obj.type === 'string' ? obj.type : '',
    identifiers:
      obj.identifiers && typeof obj.identifiers === 'object'
        ? (obj.identifiers as Record<string, unknown>)
        : {},
    knowledgeUpdate:
      typeof (obj.knowledge_update ?? obj.knowledgeUpdate) === 'string'
        ? ((obj.knowledge_update ?? obj.knowledgeUpdate) as string)
        : '',
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

function toInt(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.round(value)
  return fallback
}

/**
 * Format a Unix ms timestamp as a human-readable elapsed time string.
 * Used for Q&A timestamps in prompt messages.
 */
function formatTimestamp(unixMs: number): string {
  const date = new Date(unixMs)
  const hours = date.getHours()
  const minutes = date.getMinutes().toString().padStart(2, '0')
  const ampm = hours >= 12 ? 'PM' : 'AM'
  const displayHour = hours % 12 || 12
  return `${displayHour}:${minutes} ${ampm}`
}
