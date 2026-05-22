/**
 * AI Response Parsing Tests
 *
 * Tests the parsing of Grok API responses (Prompt A and Prompt B).
 * Reliability-critical — invalid JSON recovery prevents data loss.
 */

import { describe, it, expect } from 'vitest'

// These are pure functions with no Electron dependencies
import {
  parsePromptAResponse,
  parsePromptBResponse,
  buildPromptASubsequentCall,
  buildPromptBMessage,
  buildTaskMatchingMessage,
  parseTaskMatchingResponse
} from './prompts'
import type { CaptureReference, AnalysisRecord } from '@/shared/types'

describe('parsePromptAResponse', () => {
  it('parses valid Prompt A JSON correctly', () => {
    const raw = JSON.stringify({
      understanding: 'User is writing code in VS Code',
      confidence: 0.85,
      understanding_changed: true,
      question: null,
    })
    const result = parsePromptAResponse(raw)
    expect(result.understanding).toBe('User is writing code in VS Code')
    expect(result.confidence).toBe(0.85)
    expect(result.understandingChanged).toBe(true)
    expect(result.question).toBeNull()
  })

  it('parses Prompt A response with a question', () => {
    const raw = JSON.stringify({
      understanding: 'User appears to be browsing a website',
      confidence: 0.4,
      understanding_changed: false,
      question: {
        text: 'What are you doing on this website?',
        suggestedAnswers: ['Shopping', 'Research', 'Work'],
      },
    })
    const result = parsePromptAResponse(raw)
    expect(result.question).not.toBeNull()
    expect(result.question!.text).toBe('What are you doing on this website?')
    expect(result.question!.suggestedAnswers).toHaveLength(3)
  })

  it('falls back to raw text as understanding on invalid JSON', () => {
    const raw = 'This is not valid JSON at all {broken'
    const result = parsePromptAResponse(raw)
    expect(result.understanding).toBe(raw)
    expect(result.confidence).toBe(0)
    expect(result.understandingChanged).toBe(false)
    expect(result.question).toBeNull()
  })

  it('falls back on completely empty input', () => {
    const result = parsePromptAResponse('')
    expect(result.understanding).toBe('')
    expect(result.confidence).toBe(0)
  })

  it('clamps confidence to [0, 1] range', () => {
    const raw = JSON.stringify({
      understanding: 'test',
      confidence: 1.5,
      understanding_changed: false,
    })
    const result = parsePromptAResponse(raw)
    expect(result.confidence).toBeLessThanOrEqual(1)
  })

  it('clamps negative confidence to 0', () => {
    const raw = JSON.stringify({
      understanding: 'test',
      confidence: -0.5,
      understanding_changed: false,
    })
    const result = parsePromptAResponse(raw)
    expect(result.confidence).toBeGreaterThanOrEqual(0)
  })

  it('handles missing understanding field', () => {
    const raw = JSON.stringify({
      confidence: 0.5,
      understanding_changed: false,
    })
    const result = parsePromptAResponse(raw)
    // Should fall back to raw JSON string as understanding
    expect(result.understanding).toBe(raw)
  })

  it('handles JSON with markdown code fences', () => {
    const raw = '```json\n{"understanding":"test","confidence":0.7,"understanding_changed":false}\n```'
    const result = parsePromptAResponse(raw)
    // Should be parsed correctly (safeJsonParse strips code fences)
    expect(result.confidence).toBeGreaterThanOrEqual(0)
  })

  it('accepts understandingChanged (camelCase) key', () => {
    const raw = JSON.stringify({
      understanding: 'test',
      confidence: 0.5,
      understandingChanged: true,
    })
    const result = parsePromptAResponse(raw)
    expect(result.understandingChanged).toBe(true)
  })
})

describe('parsePromptBResponse', () => {
  it('parses valid Prompt B JSON correctly', () => {
    const raw = JSON.stringify({
      summary: 'User worked on a coding project',
      tasks: [
        {
          name: 'Edit Code',
          description: 'Modified a TypeScript file',
          confidence: 0.9,
          startPosition: 1,
          endPosition: 5,
          context: {
            specificGoal: 'Fix a bug',
            inputs: ['error log'],
            outcome: 'Bug fixed',
          },
          steps: [
            { position: 1, capturePosition: 1, description: 'Opened file' },
            { position: 2, capturePosition: 3, description: 'Made edit' },
          ],
          platforms: [
            {
              name: 'VS Code',
              type: 'app',
              identifiers: { bundleIds: ['com.microsoft.VSCode'] },
              knowledgeUpdate: 'TypeScript editor',
            },
          ],
        },
      ],
    })
    const result = parsePromptBResponse(raw)
    expect(result.summary).toBe('User worked on a coding project')
    expect(result.tasks).toHaveLength(1)
    expect(result.tasks[0].name).toBe('Edit Code')
    expect(result.tasks[0].steps).toHaveLength(2)
    expect(result.tasks[0].platforms).toHaveLength(1)
  })

  it('returns empty tasks on invalid JSON', () => {
    const raw = 'not json {broken stuff'
    const result = parsePromptBResponse(raw)
    expect(result.summary).toBe('')
    expect(result.tasks).toEqual([])
  })

  it('returns empty tasks on empty input', () => {
    const result = parsePromptBResponse('')
    expect(result.summary).toBe('')
    expect(result.tasks).toEqual([])
  })

  it('handles JSON with missing tasks array', () => {
    const raw = JSON.stringify({
      summary: 'Session summary',
    })
    const result = parsePromptBResponse(raw)
    expect(result.summary).toBe('Session summary')
    expect(result.tasks).toEqual([])
  })

  it('handles JSON with null tasks', () => {
    const raw = JSON.stringify({
      summary: 'Session summary',
      tasks: null,
    })
    const result = parsePromptBResponse(raw)
    expect(result.tasks).toEqual([])
  })

  it('handles multiple tasks', () => {
    const raw = JSON.stringify({
      summary: 'Multi-task session',
      tasks: [
        {
          name: 'Task A',
          description: 'First task',
          confidence: 0.8,
          startPosition: 1,
          endPosition: 3,
          context: { specificGoal: 'A', inputs: [], outcome: 'Done' },
          steps: [],
          platforms: [],
        },
        {
          name: 'Task B',
          description: 'Second task',
          confidence: 0.7,
          startPosition: 4,
          endPosition: 8,
          context: { specificGoal: 'B', inputs: [], outcome: 'Done' },
          steps: [],
          platforms: [],
        },
      ],
    })
    const result = parsePromptBResponse(raw)
    expect(result.tasks).toHaveLength(2)
    expect(result.tasks[0].name).toBe('Task A')
    expect(result.tasks[1].name).toBe('Task B')
  })

})

describe('buildTaskMatchingMessage', () => {
  it('includes all unmatched and existing task names', () => {
    const result = buildTaskMatchingMessage({
      unmatchedNames: ['Code Review on GitHub', 'Deploy App'],
      existingTaskNames: ['Review Pull Request', 'Run Tests'],
    })

    expect(result.systemPrompt).toContain('match task names by activity')
    const userContent = result.messages[0].content as string
    expect(userContent).toContain('Review Pull Request')
    expect(userContent).toContain('Run Tests')
    expect(userContent).toContain('Code Review on GitHub')
    expect(userContent).toContain('Deploy App')
  })

  it('returns correct message structure', () => {
    const result = buildTaskMatchingMessage({
      unmatchedNames: ['Task A'],
      existingTaskNames: ['Task B'],
    })

    expect(result.systemPrompt).toBeDefined()
    expect(result.messages).toHaveLength(1)
    expect(result.messages[0].role).toBe('user')
  })
})

describe('parseTaskMatchingResponse', () => {
  const existingNames = ['Review Pull Request', 'Deploy to Production', 'Write Tests']

  it('parses valid matching response', () => {
    const raw = JSON.stringify({
      matches: {
        'Code Review on GitHub': { existing: 'Review Pull Request', confidence: 0.95 },
        'Ship to Prod': { existing: 'Deploy to Production', confidence: 0.85 },
      }
    })

    const result = parseTaskMatchingResponse(raw, ['Code Review on GitHub', 'Ship to Prod'], existingNames)
    expect(result.size).toBe(2)
    expect(result.get('Code Review on GitHub')).toBe('Review Pull Request')
    expect(result.get('Ship to Prod')).toBe('Deploy to Production')
  })

  it('filters out low-confidence matches (<=0.8)', () => {
    const raw = JSON.stringify({
      matches: {
        'Code Review on GitHub': { existing: 'Review Pull Request', confidence: 0.95 },
        'Maybe Related Task': { existing: 'Write Tests', confidence: 0.5 },
      }
    })

    const result = parseTaskMatchingResponse(
      raw,
      ['Code Review on GitHub', 'Maybe Related Task'],
      existingNames
    )
    expect(result.size).toBe(1)
    expect(result.get('Code Review on GitHub')).toBe('Review Pull Request')
    expect(result.has('Maybe Related Task')).toBe(false)
  })

  it('filters out hallucinated task names not in existing list', () => {
    const raw = JSON.stringify({
      matches: {
        'Code Review': { existing: 'Nonexistent Task', confidence: 0.95 },
      }
    })

    const result = parseTaskMatchingResponse(raw, ['Code Review'], existingNames)
    expect(result.size).toBe(0)
  })

  it('handles null matches (no match found)', () => {
    const raw = JSON.stringify({
      matches: {
        'Brand New Task': { existing: null, confidence: 0.0 },
      }
    })

    const result = parseTaskMatchingResponse(raw, ['Brand New Task'], existingNames)
    expect(result.size).toBe(0)
  })

  it('returns empty map on malformed JSON', () => {
    const result = parseTaskMatchingResponse('not json at all', ['Task A'], existingNames)
    expect(result.size).toBe(0)
  })

  it('returns empty map on missing matches key', () => {
    const raw = JSON.stringify({ something: 'else' })
    const result = parseTaskMatchingResponse(raw, ['Task A'], existingNames)
    expect(result.size).toBe(0)
  })

  it('handles case-insensitive existing task name validation', () => {
    const raw = JSON.stringify({
      matches: {
        'Code Review': { existing: 'review pull request', confidence: 0.9 },
      }
    })

    const result = parseTaskMatchingResponse(raw, ['Code Review'], existingNames)
    expect(result.size).toBe(1)
    // Should return the original-cased name, not the AI's lowercased version
    expect(result.get('Code Review')).toBe('Review Pull Request')
  })

  it('handles markdown-wrapped JSON response', () => {
    const raw = '```json\n{"matches": {"Task A": {"existing": "Review Pull Request", "confidence": 0.9}}}\n```'
    const result = parseTaskMatchingResponse(raw, ['Task A'], existingNames)
    expect(result.size).toBe(1)
    expect(result.get('Task A')).toBe('Review Pull Request')
  })
})

describe('buildPromptBMessage', () => {
  function makeCapture(overrides: Partial<CaptureReference> & { id: string; position: number }): CaptureReference {
    return {
      timestamp: Date.now(),
      screenshotPath: '/tmp/test.webp',
      activeApp: { bundleId: 'com.test.App', name: 'Test', windowTitle: 'Test' },
      triggerType: 'periodic',
      screenDimensions: { width: 1920, height: 1080, scale: 2 },
      screenshotHash: 'abc',
      ...overrides,
    }
  }

  function makeAnalysis(overrides: { position: number; captureIds: string[] }) {
    return {
      id: `a-${overrides.position}`,
      captureId: overrides.captureIds[overrides.captureIds.length - 1] || '',
      position: overrides.position,
      rawResponse: '{"understanding":"test","confidence":0.8}',
      understanding: 'test',
      confidence: 0.8,
      understandingChanged: false,
      inputContext: { captureIds: overrides.captureIds, totalCaptures: 10, sessionElapsed: '1:00' },
      latencyMs: 200,
      tokensUsed: { input: 100, output: 50, total: 150 },
      createdAt: Date.now(),
    }
  }

  it('annotates analyses with apps and URLs from captures', () => {
    const captures = [
      makeCapture({ id: 'c-1', position: 1, activeApp: { bundleId: 'com.google.Chrome', name: 'Chrome', windowTitle: '' }, activeUrl: 'https://github.com/org/repo' }),
      makeCapture({ id: 'c-2', position: 2, activeApp: { bundleId: 'com.google.Chrome', name: 'Chrome', windowTitle: '' }, activeUrl: 'https://github.com/org/repo' }),
      makeCapture({ id: 'c-3', position: 3, activeApp: { bundleId: 'com.microsoft.VSCode', name: 'VS Code', windowTitle: '' } }),
    ]
    const analyses = [
      makeAnalysis({ position: 3, captureIds: ['c-1', 'c-2', 'c-3'] }),
    ]

    const { messages } = buildPromptBMessage({
      analyses,
      answeredQuestions: [],
      duration: '5m',
      captureCount: 3,
      captures,
    })

    const text = messages[0].content as string
    expect(text).toContain('[Apps: com.google.Chrome, com.microsoft.VSCode | URLs: https://github.com/org/repo]')
  })

  it('shows correct screenshot range from captures', () => {
    const captures = [
      makeCapture({ id: 'c-5', position: 5 }),
      makeCapture({ id: 'c-6', position: 6 }),
      makeCapture({ id: 'c-7', position: 7 }),
    ]
    const analyses = [
      makeAnalysis({ position: 7, captureIds: ['c-5', 'c-6', 'c-7'] }),
    ]

    const { messages } = buildPromptBMessage({
      analyses,
      answeredQuestions: [],
      duration: '5m',
      captureCount: 10,
      captures,
    })

    const text = messages[0].content as string
    expect(text).toContain('screenshots 5-7')
  })

  it('shows single screenshot when only one capture', () => {
    const captures = [
      makeCapture({ id: 'c-3', position: 3 }),
    ]
    const analyses = [
      makeAnalysis({ position: 3, captureIds: ['c-3'] }),
    ]

    const { messages } = buildPromptBMessage({
      analyses,
      answeredQuestions: [],
      duration: '5m',
      captureCount: 10,
      captures,
    })

    const text = messages[0].content as string
    expect(text).toContain('Analysis 1 (at 1:00, screenshot 3)')
  })

  it('omits annotation when no URLs on captures', () => {
    const captures = [
      makeCapture({ id: 'c-1', position: 1, activeApp: { bundleId: 'com.microsoft.VSCode', name: 'VS Code', windowTitle: '' } }),
    ]
    const analyses = [
      makeAnalysis({ position: 1, captureIds: ['c-1'] }),
    ]

    const { messages } = buildPromptBMessage({
      analyses,
      answeredQuestions: [],
      duration: '5m',
      captureCount: 1,
      captures,
    })

    const text = messages[0].content as string
    expect(text).toContain('[Apps: com.microsoft.VSCode]')
    expect(text).not.toContain('URLs:')
  })

  it('falls back gracefully when captures not provided', () => {
    const analyses = [
      makeAnalysis({ position: 5, captureIds: ['c-1', 'c-2'] }),
    ]

    const { messages } = buildPromptBMessage({
      analyses,
      answeredQuestions: [],
      duration: '5m',
      captureCount: 10,
    })

    const text = messages[0].content as string
    // Falls back to old behavior — first analysis uses totalCaptures range
    expect(text).toContain('covering screenshots 1-10')
    // No annotation line
    expect(text).not.toContain('[Apps:')
  })

  it('includes per-capture Screenshot Index when sessionStartedAt is provided', () => {
    const startedAt = 1000000
    const captures = [
      makeCapture({
        id: 'c-1',
        position: 1,
        timestamp: startedAt,
        activeApp: { bundleId: 'com.apple.Safari', name: 'Safari', windowTitle: 'Google' },
        activeUrl: 'https://google.com',
        triggerType: 'click',
      }),
      makeCapture({
        id: 'c-2',
        position: 2,
        timestamp: startedAt + 3000,
        activeApp: { bundleId: 'com.microsoft.VSCode', name: 'VS Code', windowTitle: 'main.ts' },
        triggerType: 'keypress',
      }),
    ]
    const analyses = [
      makeAnalysis({ position: 2, captureIds: ['c-1', 'c-2'] }),
    ]

    const { messages } = buildPromptBMessage({
      analyses,
      answeredQuestions: [],
      duration: '5m',
      captureCount: 2,
      captures,
      sessionStartedAt: startedAt,
    })

    const text = messages[0].content as string
    expect(text).toContain('Screenshot Index')
    expect(text).toContain('#1 [0:00] Safari (com.apple.Safari) "Google" | https://google.com | click')
    expect(text).toContain('#2 [0:03] VS Code (com.microsoft.VSCode) "main.ts" | keypress')
  })

  it('omits Screenshot Index when sessionStartedAt is not provided', () => {
    const captures = [
      makeCapture({ id: 'c-1', position: 1 }),
    ]
    const analyses = [
      makeAnalysis({ position: 1, captureIds: ['c-1'] }),
    ]

    const { messages } = buildPromptBMessage({
      analyses,
      answeredQuestions: [],
      duration: '5m',
      captureCount: 1,
      captures,
    })

    const text = messages[0].content as string
    expect(text).not.toContain('Screenshot Index')
  })

  it('places answered questions inline after the analysis that generated them', () => {
    const analyses = [
      makeAnalysis({ position: 1, captureIds: ['c-1'] }),
      makeAnalysis({ position: 2, captureIds: ['c-2'] }),
    ]

    const { messages } = buildPromptBMessage({
      analyses,
      answeredQuestions: [
        { questionId: 'q-1', questionText: 'What app is this?', answer: 'Slack', answeredAt: Date.now(), analysisId: 'a-1' },
      ],
      duration: '5m',
      captureCount: 2,
    })

    const text = messages[0].content as string
    const analysisIdx = text.indexOf('Analysis 1')
    const qaIdx = text.indexOf('Q (after analysis 1)')
    const analysis2Idx = text.indexOf('Analysis 2')
    expect(qaIdx).toBeGreaterThan(analysisIdx)
    expect(qaIdx).toBeLessThan(analysis2Idx)
    expect(text).toContain('What app is this?')
    expect(text).toContain('Slack')
  })

  it('places unmatched answered questions at the end', () => {
    const analyses = [
      makeAnalysis({ position: 1, captureIds: ['c-1'] }),
    ]

    const { messages } = buildPromptBMessage({
      analyses,
      answeredQuestions: [
        { questionId: 'q-1', questionText: 'What are you doing?', answer: 'Testing', answeredAt: Date.now() },
      ],
      duration: '5m',
      captureCount: 1,
    })

    const text = messages[0].content as string
    expect(text).toContain('Questions and answers during this session:')
    expect(text).toContain('What are you doing?')
    expect(text).toContain('Testing')
  })
})

describe('buildPromptASubsequentCall — inline Q&A', () => {
  function makeAnalysis(overrides: { id: string; position: number }): AnalysisRecord {
    return {
      id: overrides.id,
      captureId: `c-${overrides.position}`,
      position: overrides.position,
      rawResponse: '{"understanding":"test","confidence":0.8}',
      understanding: 'test',
      confidence: 0.8,
      understandingChanged: false,
      inputContext: { captureIds: [`c-${overrides.position}`], totalCaptures: 10, sessionElapsed: '1:00' },
      latencyMs: 200,
      tokensUsed: { input: 100, output: 50, total: 150 },
      createdAt: Date.now(),
    }
  }

  it('places answered questions inline after the matching analysis', () => {
    const { messages } = buildPromptASubsequentCall({
      recentCaptures: [],
      priorAnalyses: [
        makeAnalysis({ id: 'a-1', position: 1 }),
        makeAnalysis({ id: 'a-2', position: 2 }),
      ],
      answeredQuestions: [
        { questionId: 'q-1', questionText: 'Which project?', answer: 'Nimbus', answeredAt: Date.now(), analysisId: 'a-1' },
      ],
      sessionElapsed: '2:00',
    })

    const parts = messages[0].content as { type: string; text?: string }[]
    const textParts = parts.filter((p) => p.type === 'text').map((p) => p.text!)
    const fullText = textParts.join('')

    const analysis1Idx = fullText.indexOf('Analysis 1')
    const qaIdx = fullText.indexOf('You asked a question after this analysis')
    const analysis2Idx = fullText.indexOf('Analysis 2')
    expect(qaIdx).toBeGreaterThan(analysis1Idx)
    expect(qaIdx).toBeLessThan(analysis2Idx)
    expect(fullText).toContain('Which project?')
    expect(fullText).toContain('Nimbus')
  })

  it('places questions without analysisId at the end', () => {
    const { messages } = buildPromptASubsequentCall({
      recentCaptures: [],
      priorAnalyses: [
        makeAnalysis({ id: 'a-1', position: 1 }),
      ],
      answeredQuestions: [
        { questionId: 'q-1', questionText: 'What is this?', answer: 'A test', answeredAt: Date.now() },
      ],
      sessionElapsed: '2:00',
    })

    const parts = messages[0].content as { type: string; text?: string }[]
    const textParts = parts.filter((p) => p.type === 'text').map((p) => p.text!)
    const fullText = textParts.join('')

    expect(fullText).toContain('You previously asked: "What is this?"')
    expect(fullText).toContain('A test')
    // Should not use inline wording
    expect(fullText).not.toContain('You asked a question after this analysis')
  })

  it('handles no answered questions', () => {
    const { messages } = buildPromptASubsequentCall({
      recentCaptures: [],
      priorAnalyses: [
        makeAnalysis({ id: 'a-1', position: 1 }),
      ],
      sessionElapsed: '1:00',
    })

    const parts = messages[0].content as { type: string; text?: string }[]
    const textParts = parts.filter((p) => p.type === 'text').map((p) => p.text!)
    const fullText = textParts.join('')

    expect(fullText).not.toContain('question')
    expect(fullText).toContain('Analysis 1')
  })
})
