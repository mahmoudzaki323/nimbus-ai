/**
 * Integration Test: Stage 1 -> 2
 * Capture data flowing into AI analysis (Prompt A and Prompt B parsing).
 *
 * Tests that raw AI response strings are correctly parsed into typed objects,
 * with proper fallback handling for malformed input, and that capture data
 * shapes match what the AI prompts expect.
 */

import { describe, it, expect, vi } from 'vitest'

// Mock electron before importing anything from the main process
vi.mock('electron', () => ({
  app: { getPath: vi.fn(() => '/tmp/nimbus-test') },
  net: { isOnline: vi.fn(() => true) },
  safeStorage: {
    encryptString: vi.fn((str: string) => Buffer.from(`enc:${str}`)),
    decryptString: vi.fn((buf: Buffer) => buf.toString().replace(/^enc:/, '')),
    isEncryptionAvailable: vi.fn(() => true),
  },
  BrowserWindow: { getAllWindows: vi.fn(() => []) },
}))

// Mock the AI client to avoid loading OpenAI SDK and network dependencies
vi.mock('@/main/ai/grok', () => ({
  GrokClient: vi.fn(),
  GrokProxyClient: vi.fn(),
  GrokAuthError: class extends Error {},
  GrokRateLimitError: class extends Error {},
  GrokApiError: class extends Error {},
  calculateCostCents: vi.fn(() => 0),
  getActiveProviderConfig: vi.fn(() => ({ provider: 'test', model: 'test' })),
}))

import { parsePromptAResponse, parsePromptBResponse } from '@/main/ai/prompts'
import {
  createCaptureWithScreenshot,
  createPromptAResponseJson,
  createLocalCapture,
} from './setup'

// ============================================================================
// Prompt A Response Parsing
// ============================================================================

describe('Stage 1->2: Capture to AI Analysis', () => {
  describe('parsePromptAResponse', () => {
    it('parses valid Prompt A JSON correctly', () => {
      const rawJson = JSON.stringify({
        understanding:
          'User is reviewing a pull request on GitHub, looking at diff changes in the Files tab.',
        confidence: 0.85,
        understanding_changed: false,
        question: null,
      })

      const result = parsePromptAResponse(rawJson)

      expect(result.understanding).toBe(
        'User is reviewing a pull request on GitHub, looking at diff changes in the Files tab.'
      )
      expect(result.confidence).toBe(0.85)
      expect(result.understandingChanged).toBe(false)
      expect(result.question).toBeNull()
    })

    it('falls back gracefully when given invalid JSON', () => {
      const rawText = 'This is not JSON'

      const result = parsePromptAResponse(rawText)

      expect(result.understanding).toBe('This is not JSON')
      expect(result.confidence).toBe(0)
      expect(result.understandingChanged).toBe(false)
      expect(result.question).toBeNull()
    })

    it('extracts JSON from markdown code block wrapping', () => {
      const wrappedJson = '```json\n' +
        JSON.stringify({
          understanding: 'User switched from VS Code to the terminal to run tests.',
          confidence: 0.9,
          understanding_changed: true,
          question: null,
        }) +
        '\n```'

      const result = parsePromptAResponse(wrappedJson)

      expect(result.understanding).toBe(
        'User switched from VS Code to the terminal to run tests.'
      )
      expect(result.confidence).toBe(0.9)
      expect(result.understandingChanged).toBe(true)
      expect(result.question).toBeNull()
    })

    it('extracts JSON from markdown code block without json language tag', () => {
      const wrappedJson = '```\n' +
        JSON.stringify({
          understanding: 'User is browsing documentation.',
          confidence: 0.7,
          understanding_changed: false,
          question: null,
        }) +
        '\n```'

      const result = parsePromptAResponse(wrappedJson)

      expect(result.understanding).toBe('User is browsing documentation.')
      expect(result.confidence).toBe(0.7)
    })

    it('clamps confidence above 1.0 down to 1.0', () => {
      const rawJson = JSON.stringify({
        understanding: 'User is typing in a search bar.',
        confidence: 1.5,
        understanding_changed: false,
        question: null,
      })

      const result = parsePromptAResponse(rawJson)

      expect(result.confidence).toBe(1.0)
    })

    it('clamps negative confidence up to 0', () => {
      const rawJson = JSON.stringify({
        understanding: 'Unclear what the user is doing.',
        confidence: -0.5,
        understanding_changed: false,
        question: null,
      })

      const result = parsePromptAResponse(rawJson)

      expect(result.confidence).toBe(0)
    })

    it('clamps confidence at boundary values correctly', () => {
      // Exactly 0 should remain 0
      const atZero = parsePromptAResponse(
        JSON.stringify({ understanding: 'test', confidence: 0, understanding_changed: false, question: null })
      )
      expect(atZero.confidence).toBe(0)

      // Exactly 1 should remain 1
      const atOne = parsePromptAResponse(
        JSON.stringify({ understanding: 'test', confidence: 1, understanding_changed: false, question: null })
      )
      expect(atOne.confidence).toBe(1)
    })

    it('parses question field with text and suggested answers', () => {
      const rawJson = JSON.stringify({
        understanding: 'User has both staging and production consoles open side by side.',
        confidence: 0.6,
        understanding_changed: false,
        question: {
          text: 'Why are you comparing these two environments?',
          suggested_answers: ['Debugging a production issue', 'Preparing a deployment', 'Checking config differences'],
        },
      })

      const result = parsePromptAResponse(rawJson)

      expect(result.question).not.toBeNull()
      expect(result.question!.text).toBe('Why are you comparing these two environments?')
      expect(result.question!.suggestedAnswers).toEqual([
        'Debugging a production issue',
        'Preparing a deployment',
        'Checking config differences',
      ])
    })

    it('accepts question with camelCase suggestedAnswers key', () => {
      const rawJson = JSON.stringify({
        understanding: 'User is switching between Figma and VS Code.',
        confidence: 0.65,
        understanding_changed: false,
        question: {
          text: 'What are you building?',
          suggestedAnswers: ['A new component', 'Updating existing styles'],
        },
      })

      const result = parsePromptAResponse(rawJson)

      expect(result.question).not.toBeNull()
      expect(result.question!.suggestedAnswers).toEqual([
        'A new component',
        'Updating existing styles',
      ])
    })

    it('returns null question when question object has no text', () => {
      const rawJson = JSON.stringify({
        understanding: 'User is idle.',
        confidence: 0.4,
        understanding_changed: false,
        question: { suggested_answers: ['A', 'B'] },
      })

      const result = parsePromptAResponse(rawJson)

      expect(result.question).toBeNull()
    })

    it('defaults missing fields when given empty JSON object', () => {
      const rawJson = '{}'

      const result = parsePromptAResponse(rawJson)

      // understanding falls back to raw string when the field is not a string
      expect(result.understanding).toBe('{}')
      expect(result.confidence).toBe(0)
      expect(result.understandingChanged).toBe(false)
      expect(result.question).toBeNull()
    })

    it('uses raw string as understanding when understanding field is not a string', () => {
      const rawJson = JSON.stringify({
        understanding: 42,
        confidence: 0.5,
        understanding_changed: false,
        question: null,
      })

      const result = parsePromptAResponse(rawJson)

      // When understanding is not a string, falls back to the raw JSON text
      expect(result.understanding).toBe(rawJson)
    })

    it('defaults confidence to 0 when confidence field is not a number', () => {
      const rawJson = JSON.stringify({
        understanding: 'Valid understanding.',
        confidence: 'high',
        understanding_changed: false,
        question: null,
      })

      const result = parsePromptAResponse(rawJson)

      expect(result.confidence).toBe(0)
    })

    it('accepts understanding_changed in snake_case from AI response', () => {
      const rawJson = JSON.stringify({
        understanding: 'User switched from coding to reading email.',
        confidence: 0.8,
        understanding_changed: true,
        question: null,
      })

      const result = parsePromptAResponse(rawJson)

      expect(result.understandingChanged).toBe(true)
    })

    it('accepts understandingChanged in camelCase from AI response', () => {
      const rawJson = JSON.stringify({
        understanding: 'User switched from coding to reading email.',
        confidence: 0.8,
        understandingChanged: true,
        question: null,
      })

      const result = parsePromptAResponse(rawJson)

      expect(result.understandingChanged).toBe(true)
    })

    it('round-trips through createPromptAResponseJson factory', () => {
      const json = createPromptAResponseJson({
        understanding: 'Factory-generated understanding.',
        confidence: 0.75,
        understandingChanged: true,
        question: null,
      })

      const result = parsePromptAResponse(json)

      expect(result.understanding).toBe('Factory-generated understanding.')
      expect(result.confidence).toBe(0.75)
      expect(result.understandingChanged).toBe(true)
      expect(result.question).toBeNull()
    })

    it('filters non-string values from suggested_answers array', () => {
      const rawJson = JSON.stringify({
        understanding: 'Ambiguous activity.',
        confidence: 0.5,
        understanding_changed: false,
        question: {
          text: 'What are you working on?',
          suggested_answers: ['Writing tests', 42, null, 'Debugging', true],
        },
      })

      const result = parsePromptAResponse(rawJson)

      expect(result.question).not.toBeNull()
      expect(result.question!.suggestedAnswers).toEqual(['Writing tests', 'Debugging'])
    })
  })

  // ============================================================================
  // Prompt B Response Parsing
  // ============================================================================

  describe('parsePromptBResponse', () => {
    it('parses valid Prompt B JSON with summary and tasks', () => {
      const rawJson = JSON.stringify({
        summary: 'User performed a code review session on GitHub.',
        tasks: [
          {
            name: 'Code Review',
            description: 'Reviewing pull request changes on GitHub.',
            confidence: 0.9,
            start_position: 1,
            end_position: 15,
            context: {
              specific_goal: 'Review PR #42',
              inputs: ['PR notification'],
              outcome: 'PR approved',
            },
            steps: [
              { position: 1, capture_position: 1, description: 'Opened PR page' },
              { position: 2, capture_position: 5, description: 'Reviewed diff' },
            ],
            platforms: [
              {
                name: 'GitHub',
                type: 'web',
                identifiers: { domains: ['github.com'] },
                knowledge_update: 'Files tab shows code diff.',
              },
            ],
          },
        ],
      })

      const result = parsePromptBResponse(rawJson)

      expect(result.summary).toBe('User performed a code review session on GitHub.')
      expect(result.tasks).toHaveLength(1)

      const task = result.tasks[0]
      expect(task.name).toBe('Code Review')
      expect(task.description).toBe('Reviewing pull request changes on GitHub.')
      expect(task.confidence).toBe(0.9)
      expect(task.startPosition).toBe(1)
      expect(task.endPosition).toBe(15)
      expect(task.context.specificGoal).toBe('Review PR #42')
      expect(task.context.inputs).toEqual(['PR notification'])
      expect(task.context.outcome).toBe('PR approved')
      expect(task.steps).toHaveLength(2)
      expect(task.steps[0]).toEqual({ position: 1, capturePosition: 1, description: 'Opened PR page' })
      expect(task.steps[1]).toEqual({ position: 2, capturePosition: 5, description: 'Reviewed diff' })
      expect(task.platforms).toHaveLength(1)
      expect(task.platforms[0].name).toBe('GitHub')
      expect(task.platforms[0].knowledgeUpdate).toBe('Files tab shows code diff.')
    })

    it('returns empty fallback for invalid JSON', () => {
      const result = parsePromptBResponse('Not valid JSON at all')

      expect(result.summary).toBe('')
      expect(result.tasks).toEqual([])
    })

    it('returns empty tasks array when tasks field is missing', () => {
      const rawJson = JSON.stringify({ summary: 'Short session.' })

      const result = parsePromptBResponse(rawJson)

      expect(result.summary).toBe('Short session.')
      expect(result.tasks).toEqual([])
    })

    it('extracts Prompt B JSON from markdown code block', () => {
      const wrappedJson = '```json\n' +
        JSON.stringify({
          summary: 'Session wrapped in markdown.',
          tasks: [],
        }) +
        '\n```'

      const result = parsePromptBResponse(wrappedJson)

      expect(result.summary).toBe('Session wrapped in markdown.')
      expect(result.tasks).toEqual([])
    })

    it('clamps task confidence values to 0-1 range', () => {
      const rawJson = JSON.stringify({
        summary: 'Session with extreme confidence.',
        tasks: [
          {
            name: 'Over-confident task',
            description: 'desc',
            confidence: 2.0,
            start_position: 1,
            end_position: 5,
            context: { specific_goal: '', inputs: [], outcome: '' },
            steps: [],
            platforms: [],
          },
          {
            name: 'Under-confident task',
            description: 'desc',
            confidence: -1.0,
            start_position: 6,
            end_position: 10,
            context: { specific_goal: '', inputs: [], outcome: '' },
            steps: [],
            platforms: [],
          },
        ],
      })

      const result = parsePromptBResponse(rawJson)

      expect(result.tasks[0].confidence).toBe(1.0)
      expect(result.tasks[1].confidence).toBe(0)
    })

    it('handles missing task fields with sensible defaults', () => {
      const rawJson = JSON.stringify({
        summary: 'Minimal task data.',
        tasks: [{}],
      })

      const result = parsePromptBResponse(rawJson)
      const task = result.tasks[0]

      expect(task.name).toBe('')
      expect(task.description).toBe('')
      expect(task.confidence).toBe(0)
      expect(task.startPosition).toBe(0)
      expect(task.endPosition).toBe(0)
      expect(task.context).toEqual({ specificGoal: '', inputs: [], outcome: '' })
      expect(task.steps).toEqual([])
      expect(task.platforms).toEqual([])
    })

    it('converts snake_case position fields to camelCase', () => {
      const rawJson = JSON.stringify({
        summary: 'Testing case conversion.',
        tasks: [
          {
            name: 'Task',
            description: 'desc',
            confidence: 0.8,
            start_position: 5,
            end_position: 20,
            context: { specific_goal: 'Goal' , inputs: [], outcome: '' },
            steps: [{ position: 1, capture_position: 7, description: 'Step' }],
            platforms: [{ name: 'App', type: 'desktop', identifiers: {}, knowledge_update: 'Info' }],
          },
        ],
      })

      const result = parsePromptBResponse(rawJson)
      const task = result.tasks[0]

      expect(task.startPosition).toBe(5)
      expect(task.endPosition).toBe(20)
      expect(task.context.specificGoal).toBe('Goal')
      expect(task.steps[0].capturePosition).toBe(7)
      expect(task.platforms[0].knowledgeUpdate).toBe('Info')
    })
  })

  // ============================================================================
  // Capture Data Shape Validation
  // ============================================================================

  describe('Capture data shape for AI input', () => {
    it('CaptureWithScreenshot has all required fields for AI prompt construction', () => {
      const capture = createCaptureWithScreenshot()

      // Core identity fields
      expect(capture.id).toBeDefined()
      expect(typeof capture.id).toBe('string')
      expect(capture.id.length).toBeGreaterThan(0)

      expect(typeof capture.position).toBe('number')
      expect(typeof capture.timestamp).toBe('number')

      // Screenshot data for image attachment
      expect(typeof capture.screenshotBase64).toBe('string')
      expect(capture.screenshotBase64.length).toBeGreaterThan(0)

      // Active app metadata (camelCase for AI input)
      expect(capture.activeApp).toBeDefined()
      expect(typeof capture.activeApp.bundleId).toBe('string')
      expect(typeof capture.activeApp.name).toBe('string')
      expect(typeof capture.activeApp.windowTitle).toBe('string')

      // Trigger type for context
      expect(typeof capture.triggerType).toBe('string')

      // Screen dimensions for spatial reasoning
      expect(capture.screenDimensions).toBeDefined()
      expect(typeof capture.screenDimensions.width).toBe('number')
      expect(typeof capture.screenDimensions.height).toBe('number')
      expect(typeof capture.screenDimensions.scale).toBe('number')
    })

    it('CaptureWithScreenshot supports optional fields (activeUrl, mousePosition, keyboardModifiers)', () => {
      const captureWithOptionals = createCaptureWithScreenshot({
        activeUrl: 'https://github.com/org/repo',
        mousePosition: { x: 100, y: 200 },
        keyboardModifiers: ['meta', 'shift'],
      })

      expect(captureWithOptionals.activeUrl).toBe('https://github.com/org/repo')
      expect(captureWithOptionals.mousePosition).toEqual({ x: 100, y: 200 })
      expect(captureWithOptionals.keyboardModifiers).toEqual(['meta', 'shift'])

      const captureWithoutOptionals = createCaptureWithScreenshot({
        activeUrl: undefined,
        mousePosition: undefined,
        keyboardModifiers: undefined,
      })

      expect(captureWithoutOptionals.activeUrl).toBeUndefined()
      expect(captureWithoutOptionals.mousePosition).toBeUndefined()
      expect(captureWithoutOptionals.keyboardModifiers).toBeUndefined()
    })

    it('CaptureWithScreenshot has screenshotHash for deduplication', () => {
      const capture = createCaptureWithScreenshot({ screenshotHash: 'sha256-abc123' })

      expect(capture.screenshotHash).toBe('sha256-abc123')
    })
  })

  // ============================================================================
  // LocalCapture -> CaptureWithScreenshot Transformation
  // ============================================================================

  describe('LocalCapture to CaptureWithScreenshot data shape transformation', () => {
    it('LocalCapture uses snake_case keys and JSON string fields', () => {
      const local = createLocalCapture()

      // Local format uses snake_case
      expect(local.screenshot_path).toBeDefined()
      expect(local.active_app).toBeDefined()
      expect(local.active_url).toBeDefined()
      expect(local.trigger_type).toBeDefined()
      expect(local.mouse_position).toBeDefined()
      expect(local.workflow_id).toBeDefined()
      expect(local.sync_status).toBeDefined()
      expect(local.sync_attempts).toBeDefined()

      // active_app and mouse_position are stored as JSON strings in SQLite
      expect(typeof local.active_app).toBe('string')
      expect(typeof local.mouse_position).toBe('string')
    })

    it('LocalCapture active_app JSON string parses to structured object', () => {
      const local = createLocalCapture()

      const parsedApp = JSON.parse(local.active_app!)

      expect(parsedApp).toEqual({
        bundle_id: 'com.google.Chrome',
        name: 'Google Chrome',
        window_title: 'GitHub - Pull Request #42',
      })
    })

    it('LocalCapture mouse_position JSON string parses to coordinate object', () => {
      const local = createLocalCapture()

      const parsedMouse = JSON.parse(local.mouse_position!)

      expect(parsedMouse).toEqual({ x: 500, y: 300 })
    })

    it('CaptureWithScreenshot uses camelCase keys and parsed object fields', () => {
      const capture = createCaptureWithScreenshot()

      // AI input format uses camelCase
      expect(capture.screenshotBase64).toBeDefined()
      expect(capture.activeApp).toBeDefined()
      expect(capture.activeUrl).toBeDefined()
      expect(capture.triggerType).toBeDefined()
      expect(capture.mousePosition).toBeDefined()
      expect(capture.screenDimensions).toBeDefined()

      // activeApp is already a structured object, not a JSON string
      expect(typeof capture.activeApp).toBe('object')
      expect(typeof capture.activeApp.bundleId).toBe('string')
    })

    it('field mapping from LocalCapture snake_case to CaptureWithScreenshot camelCase is consistent', () => {
      const local = createLocalCapture({
        id: 'capture-001',
        position: 5,
        trigger_type: 'click',
        active_url: 'https://example.com',
        active_app: JSON.stringify({
          bundle_id: 'com.apple.Safari',
          name: 'Safari',
          window_title: 'Example Page',
        }),
        mouse_position: JSON.stringify({ x: 200, y: 400 }),
      })

      // Simulate the transformation that session-ai.ts would perform
      const parsedApp = JSON.parse(local.active_app!)
      const parsedMouse = JSON.parse(local.mouse_position!)

      const transformed = createCaptureWithScreenshot({
        id: local.id,
        position: local.position!,
        timestamp: local.timestamp,
        activeApp: {
          bundleId: parsedApp.bundle_id,
          name: parsedApp.name,
          windowTitle: parsedApp.window_title,
        },
        activeUrl: local.active_url ?? undefined,
        triggerType: local.trigger_type,
        mousePosition: parsedMouse,
      })

      // Verify field correspondence
      expect(transformed.id).toBe(local.id)
      expect(transformed.position).toBe(local.position)
      expect(transformed.timestamp).toBe(local.timestamp)
      expect(transformed.activeApp.bundleId).toBe('com.apple.Safari')
      expect(transformed.activeApp.name).toBe('Safari')
      expect(transformed.activeApp.windowTitle).toBe('Example Page')
      expect(transformed.activeUrl).toBe(local.active_url)
      expect(transformed.triggerType).toBe(local.trigger_type)
      expect(transformed.mousePosition).toEqual({ x: 200, y: 400 })
    })

    it('LocalCapture with null optional fields maps to undefined in CaptureWithScreenshot', () => {
      const local = createLocalCapture({
        active_app: null,
        active_url: null,
        mouse_position: null,
      })

      // When local fields are null, the transformation should produce undefined/defaults
      expect(local.active_app).toBeNull()
      expect(local.active_url).toBeNull()
      expect(local.mouse_position).toBeNull()

      // The AI input format would have undefined for these optional fields
      const capture = createCaptureWithScreenshot({
        activeUrl: local.active_url ?? undefined,
        mousePosition: local.mouse_position ? JSON.parse(local.mouse_position) : undefined,
      })

      expect(capture.activeUrl).toBeUndefined()
      expect(capture.mousePosition).toBeUndefined()
    })

    it('LocalCapture active_app uses snake_case bundle_id while CaptureWithScreenshot uses camelCase bundleId', () => {
      const local = createLocalCapture()
      const capture = createCaptureWithScreenshot()

      const localApp = JSON.parse(local.active_app!)

      // SQLite storage format: snake_case
      expect(localApp).toHaveProperty('bundle_id')
      expect(localApp).toHaveProperty('window_title')
      expect(localApp).not.toHaveProperty('bundleId')
      expect(localApp).not.toHaveProperty('windowTitle')

      // AI input format: camelCase
      expect(capture.activeApp).toHaveProperty('bundleId')
      expect(capture.activeApp).toHaveProperty('windowTitle')
    })
  })
})
