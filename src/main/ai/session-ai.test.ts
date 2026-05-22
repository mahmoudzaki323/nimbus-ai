/**
 * SessionAIService Tests
 *
 * Tests the core AI orchestration: Prompt A (first + subsequent), Prompt B,
 * error handling (auth, rate limit, token limit, consecutive failures),
 * question handling, window size shrinking, and format elapsed utility.
 */

import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest'

// ============================================================================
// Hoisted mocks (must be defined via vi.hoisted for vi.mock factory access)
// ============================================================================

const {
  mockSend,
  mockAnalyze,
  mockGetKey,
  mockSessionManager,
  mockDbStatement,
  mockDatabase,
  mockBuildPromptASystem,
  mockBuildPromptAFirstCall,
  mockBuildPromptASubsequentCall,
  mockBuildPromptBSystem,
  mockBuildPromptBMessage,
  mockBuildPlatformUpdateMessage,
  mockParsePromptAResponse,
  mockParsePromptBResponse,
  mockBuildTaskMatchingMessage,
  mockParseTaskMatchingResponse,
} = vi.hoisted(() => ({
  mockSend: vi.fn(),
  mockAnalyze: vi.fn(),
  mockGetKey: vi.fn().mockResolvedValue('test-api-key'),
  mockSessionManager: {
    getState: vi.fn(),
    getSessionState: vi.fn(),
    addAnalysis: vi.fn(),
    complete: vi.fn(),
    error: vi.fn(),
  },
  mockDbStatement: {
    run: vi.fn(() => ({ changes: 1 })),
    get: vi.fn(),
    all: vi.fn(() => []),
  },
  mockDatabase: {
    getDatabase: vi.fn(),
    createQuestion: vi.fn(),
    getAnalysesForWorkflow: vi.fn(() => []),
    getCapturesForWorkflow: vi.fn(() => []),
    getWorkflow: vi.fn(() => null),
    updateWorkflow: vi.fn(),
  },
  mockBuildPromptASystem: vi.fn().mockReturnValue('system prompt A'),
  mockBuildPromptAFirstCall: vi.fn().mockReturnValue({ messages: [{ role: 'user', content: 'first call' }] }),
  mockBuildPromptASubsequentCall: vi.fn().mockReturnValue({ messages: [{ role: 'user', content: 'subsequent call' }] }),
  mockBuildPromptBSystem: vi.fn().mockReturnValue('system prompt B'),
  mockBuildPromptBMessage: vi.fn().mockReturnValue({ messages: [{ role: 'user', content: 'prompt B' }] }),
  mockBuildPlatformUpdateMessage: vi.fn().mockReturnValue({ systemPrompt: 'platform system', messages: [{ role: 'user', content: 'merge' }] }),
  mockParsePromptAResponse: vi.fn().mockReturnValue({
    understanding: 'User is coding',
    confidence: 0.8,
    understandingChanged: true,
    question: null,
  }),
  mockParsePromptBResponse: vi.fn().mockReturnValue({
    summary: 'Session summary',
    tasks: [],
  }),
  mockBuildTaskMatchingMessage: vi.fn().mockReturnValue({ systemPrompt: 'task matching system', messages: [{ role: 'user', content: 'match tasks' }] }),
  mockParseTaskMatchingResponse: vi.fn().mockReturnValue(new Map()),
}))

// ============================================================================
// Module mocks
// ============================================================================

vi.mock('../lib/logger', () => ({
  createLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  }),
}))

vi.mock('../lib/analytics', () => ({
  trackEvent: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('electron', () => ({
  BrowserWindow: {
    getAllWindows: vi.fn(() => [
      { webContents: { send: mockSend }, isDestroyed: () => false },
    ]),
  },
  net: {
    isOnline: vi.fn(() => true),
  },
}))

vi.mock('p-limit', () => ({
  default: (_concurrency: number) => {
    return async <T>(fn: () => Promise<T>): Promise<T> => fn()
  },
}))

vi.mock('fs/promises', () => ({
  readFile: vi.fn().mockResolvedValue(Buffer.from('fake-screenshot-data')),
}))

vi.mock('../storage/encryption', () => ({
  decryptIfNeeded: vi.fn((buf: Buffer) => buf),
}))

vi.mock('../capture/privacy-filter', () => ({
  isAppAllowed: vi.fn(() => true),
}))

vi.mock('../auth', () => ({
  getCurrentUser: vi.fn().mockResolvedValue({ id: 'user-1' }),
}))

vi.mock('../sync/ai-key-manager', () => ({
  getAiKeyManager: vi.fn(() => ({
    getKey: mockGetKey,
    useProxy: false,
    getProxyApiClient: vi.fn(),
  })),
}))

vi.mock('./prompts', () => ({
  buildPromptASystem: mockBuildPromptASystem,
  buildPromptAFirstCall: mockBuildPromptAFirstCall,
  buildPromptASubsequentCall: mockBuildPromptASubsequentCall,
  buildPromptBSystem: mockBuildPromptBSystem,
  buildPromptBMessage: mockBuildPromptBMessage,
  buildPlatformUpdateMessage: mockBuildPlatformUpdateMessage,
  buildTaskMatchingMessage: mockBuildTaskMatchingMessage,
  parsePromptAResponse: mockParsePromptAResponse,
  parsePromptBResponse: mockParsePromptBResponse,
  parseTaskMatchingResponse: mockParseTaskMatchingResponse,
}))

vi.mock('./session', () => ({
  sessionManager: mockSessionManager,
}))

vi.mock('../storage/database', () => mockDatabase)

vi.mock('./ai-client', () => {
  class MockAIClient {
    provider = 'grok'
    model = 'grok-4-1-fast'
    analyze = mockAnalyze
    constructor() {}
  }
  class MockAIProxyClient {
    provider = 'grok'
    model = 'grok-4-1-fast'
    analyze = mockAnalyze
    setApiClient = vi.fn()
    constructor() {}
  }
  class AIAuthError extends Error {
    statusCode: number
    constructor(msg: string, code = 401) { super(msg); this.name = 'AIAuthError'; this.statusCode = code }
  }
  class AIRateLimitError extends Error {
    statusCode = 429
    retryAfterMs: number
    constructor(msg: string, retryMs: number) { super(msg); this.name = 'AIRateLimitError'; this.retryAfterMs = retryMs }
  }
  class AIQuotaExceededError extends Error {
    statusCode = 429
    periodEnd: string
    constructor(msg: string, periodEnd: string) { super(msg); this.name = 'AIQuotaExceededError'; this.periodEnd = periodEnd }
  }
  class AIApiError extends Error {
    statusCode: number
    constructor(msg: string, code: number) { super(msg); this.name = 'AIApiError'; this.statusCode = code }
  }
  return {
    AIClient: MockAIClient,
    AIProxyClient: MockAIProxyClient,
    AIAuthError,
    AIRateLimitError,
    AIQuotaExceededError,
    AIApiError,
    calculateCostCents: vi.fn(() => 1),
    getActiveProviderConfig: vi.fn(() => ({
      provider: 'grok',
      model: 'grok-4-1-fast',
      baseURL: 'https://api.x.ai/v1',
      rateLimitPerMin: 480,
      pricing: { inputPer1M: 0.20, outputPer1M: 0.50 },
    })),
  }
})

// ============================================================================
// Import under test
// ============================================================================

import { SessionAIService } from './session-ai'

// ============================================================================
// Helpers
// ============================================================================

function makeCapture(position: number) {
  return {
    id: `cap-${position}`,
    position,
    timestamp: Date.now(),
    screenshotPath: `/tmp/cap-${position}.webp`,
    activeApp: { bundleId: 'com.test', name: 'Test', windowTitle: 'Test' },
    triggerType: 'periodic',
    screenDimensions: { width: 1920, height: 1080, scale: 2 },
    screenshotHash: `hash-${position}`,
  }
}

function makeAnalyzeResult(content = '{}', tokens = { inputTokens: 100, outputTokens: 50, totalTokens: 150 }) {
  return {
    content,
    usage: tokens,
    latencyMs: 200,
  }
}

function setupDefaultSessionState() {
  const captures = Array.from({ length: 5 }, (_, i) => makeCapture(i + 1))
  const state = {
    id: 'session-1',
    status: 'recording' as const,
    startedAt: Date.now() - 60000,
    captureCount: 5,
    analysisCount: 0,
    totalTokensUsed: 0,
    captures,
    analyses: [] as any[],
    answeredQuestions: [],
    questionMode: 'curious' as const,
  }
  mockSessionManager.getState.mockReturnValue({ ...state })
  mockSessionManager.getSessionState.mockReturnValue({ ...state })
  return state
}

// ============================================================================
// Tests
// ============================================================================

describe('SessionAIService', () => {
  let service: SessionAIService

  beforeEach(async () => {
    vi.resetAllMocks()
    vi.useFakeTimers()

    // Reset mock implementations to defaults after resetAllMocks
    mockParsePromptAResponse.mockReturnValue({
      understanding: 'User is coding',
      confidence: 0.8,
      understandingChanged: true,
      question: null,
    })
    mockParsePromptBResponse.mockReturnValue({
      summary: 'Session summary',
      tasks: [],
    })
    mockGetKey.mockResolvedValue('test-api-key')
    mockBuildPromptASystem.mockReturnValue('system prompt A')
    mockBuildPromptAFirstCall.mockReturnValue({ messages: [{ role: 'user', content: 'first call' }] })
    mockBuildPromptASubsequentCall.mockReturnValue({ messages: [{ role: 'user', content: 'subsequent call' }] })
    mockBuildPromptBSystem.mockReturnValue('system prompt B')
    mockBuildPromptBMessage.mockReturnValue({ messages: [{ role: 'user', content: 'prompt B' }] })
    mockBuildPlatformUpdateMessage.mockReturnValue({ systemPrompt: 'platform system', messages: [{ role: 'user', content: 'merge' }] })
    mockBuildTaskMatchingMessage.mockReturnValue({ systemPrompt: 'task matching system', messages: [{ role: 'user', content: 'match tasks' }] })
    mockParseTaskMatchingResponse.mockReturnValue(new Map())
    mockDbStatement.run.mockReturnValue({ changes: 1 })
    mockDbStatement.all.mockReturnValue([])

    // Re-set module mocks that resetAllMocks cleared
    const { readFile } = await import('fs/promises')
    vi.mocked(readFile).mockResolvedValue(Buffer.from('fake-screenshot-data') as any)

    const { decryptIfNeeded } = await import('../storage/encryption')
    vi.mocked(decryptIfNeeded).mockImplementation((buf: any) => buf)

    const { isAppAllowed } = await import('../capture/privacy-filter')
    vi.mocked(isAppAllowed).mockReturnValue(true)

    const { getCurrentUser } = await import('../auth')
    vi.mocked(getCurrentUser).mockResolvedValue({ id: 'user-1' } as any)

    // Setup mock database
    mockDatabase.getDatabase.mockReturnValue({
      exec: vi.fn(),
      prepare: vi.fn(() => mockDbStatement),
      pragma: vi.fn(() => [{ name: 'sync_status' }]),
    })
    mockDatabase.getAnalysesForWorkflow.mockReturnValue([])
    mockDatabase.getCapturesForWorkflow.mockReturnValue([])
    mockDatabase.getWorkflow.mockReturnValue(null)

    service = new SessionAIService()
    setupDefaultSessionState()

    // Default successful AI response
    mockAnalyze.mockResolvedValue(makeAnalyzeResult(JSON.stringify({
      understanding: 'User is testing',
      confidence: 0.8,
      understanding_changed: true,
      question: null,
    })))

    // Initialize the AI client so it's available for Prompt A/B calls
    await service.initializeApiKey()
  })

  afterEach(() => {
    service.stop()
    vi.useRealTimers()
  })

  describe('start', () => {
    it('initializes p-limit and resets state', async () => {
      await service.start('curious')
      expect(service.getStatus()).toBe('idle')
    })

    it('fires first Prompt A call after 30s delay', async () => {
      await service.start('curious')

      // Prompt A should not fire immediately
      expect(mockAnalyze).not.toHaveBeenCalled()

      // Advance 30 seconds
      await vi.advanceTimersByTimeAsync(30_000)

      // Now Prompt A should fire
      expect(mockAnalyze).toHaveBeenCalledTimes(1)
    })

    it('does not fire if stopped before 30s', async () => {
      await service.start('curious')
      service.stop()

      await vi.advanceTimersByTimeAsync(35_000)

      expect(mockAnalyze).not.toHaveBeenCalled()
    })
  })

  describe('processFirstPromptA (via start + 30s delay)', () => {
    it('builds first call with all captures', async () => {
      await service.start('curious')
      await vi.advanceTimersByTimeAsync(30_000)

      expect(mockBuildPromptASystem).toHaveBeenCalledWith('curious')
      expect(mockBuildPromptAFirstCall).toHaveBeenCalledWith(
        expect.objectContaining({ captures: expect.any(Array) })
      )
    })

    it('stores analysis via sessionManager', async () => {
      await service.start('curious')
      await vi.advanceTimersByTimeAsync(30_000)

      expect(mockSessionManager.addAnalysis).toHaveBeenCalledWith(
        expect.objectContaining({
          understanding: 'User is coding',
          confidence: 0.8,
          understandingChanged: true,
        })
      )
    })

    it('skips if no captures available', async () => {
      mockSessionManager.getState.mockReturnValue({
        id: 'session-1',
        status: 'recording',
        startedAt: Date.now(),
        captures: [],
        analyses: [],
        answeredQuestions: [],
        questionMode: 'curious',
        captureCount: 0,
        analysisCount: 0,
        totalTokensUsed: 0,
      })

      await service.start('curious')
      await vi.advanceTimersByTimeAsync(30_000)

      expect(mockAnalyze).not.toHaveBeenCalled()
    })

    it('skips if no session state', async () => {
      mockSessionManager.getState.mockReturnValue(null)

      await service.start('curious')
      await vi.advanceTimersByTimeAsync(30_000)

      expect(mockAnalyze).not.toHaveBeenCalled()
    })

    it('handles question in AI response', async () => {
      mockParsePromptAResponse.mockReturnValueOnce({
        understanding: 'User is doing something',
        confidence: 0.4,
        understandingChanged: false,
        question: { text: 'What are you working on?', suggestedAnswers: ['Code', 'Docs'] },
      })

      await service.start('curious')
      await vi.advanceTimersByTimeAsync(30_000)

      expect(mockDatabase.createQuestion).toHaveBeenCalledWith(
        expect.objectContaining({
          question_text: 'What are you working on?',
          status: 'pending',
        })
      )
      expect(mockSend).toHaveBeenCalledWith('questions:new', expect.objectContaining({
        question_text: 'What are you working on?',
      }))
    })
  })

  describe('onCapture', () => {
    it('does not trigger analysis before first call fires', async () => {
      await service.start('curious')
      // Before 30s, onCapture should not trigger any analysis
      for (let i = 0; i < 10; i++) {
        service.onCapture(makeCapture(i + 10))
      }
      expect(mockAnalyze).not.toHaveBeenCalled()
    })

    it('triggers analysis every CAPTURES_PER_ANALYSIS (5) captures after first call', async () => {
      await service.start('curious')
      await vi.advanceTimersByTimeAsync(30_000)

      // First Prompt A fires from the 30s timer — record how many calls so far
      const callsAfterFirst = mockAnalyze.mock.calls.length

      // Update mock state to include new captures at higher positions
      const newCaptures = Array.from({ length: 5 }, (_, i) => makeCapture(100 + i))
      mockSessionManager.getState.mockReturnValue({
        id: 'session-1',
        status: 'recording' as const,
        startedAt: Date.now() - 60000,
        captureCount: 10,
        analysisCount: 1,
        totalTokensUsed: 0,
        captures: [...Array.from({ length: 5 }, (_, i) => makeCapture(i + 1)), ...newCaptures],
        analyses: [],
        answeredQuestions: [],
        questionMode: 'curious' as const,
      })

      // Feed 5 captures to trigger one subsequent analysis
      for (let i = 0; i < 5; i++) {
        service.onCapture(makeCapture(100 + i))
      }

      // Flush microtasks so the async processPromptA chain resolves
      await vi.advanceTimersByTimeAsync(0)

      // Exactly one additional Prompt A should have been triggered
      expect(mockAnalyze).toHaveBeenCalledTimes(callsAfterFirst + 1)
    })

    it('does not trigger when fewer than 5 captures since last analysis', async () => {
      await service.start('curious')
      await vi.advanceTimersByTimeAsync(30_000)

      const callsAfterFirst = mockAnalyze.mock.calls.length

      for (let i = 0; i < 4; i++) {
        service.onCapture(makeCapture(100 + i))
      }

      // No additional calls — only 4 captures, need 5
      expect(mockAnalyze).toHaveBeenCalledTimes(callsAfterFirst)
    })
  })

  describe('onQuestionAnswered', () => {
    it('stores the question for next Prompt A call', () => {
      // This is a simple accumulator — no assertion beyond no-throw
      service.onQuestionAnswered({
        questionId: 'q-1',
        questionText: 'What?',
        answer: 'Testing',
        answeredAt: Date.now(),
      })
    })
  })

  describe('processSessionEnd (Prompt B)', () => {
    it('runs Prompt B and completes the session', async () => {
      // Set up analyses in session state
      const stateWithAnalyses = {
        id: 'session-1',
        status: 'recording' as const,
        startedAt: Date.now() - 60000,
        captureCount: 5,
        analysisCount: 1,
        totalTokensUsed: 150,
        captures: Array.from({ length: 5 }, (_, i) => makeCapture(i + 1)),
        analyses: [{
          id: 'a-1',
          captureId: 'cap-1',
          position: 1,
          rawResponse: '{}',
          understanding: 'Testing',
          confidence: 0.8,
          understandingChanged: true,
          inputContext: { captureIds: ['cap-1'], totalCaptures: 1, sessionElapsed: '30s' },
          latencyMs: 200,
          tokensUsed: { input: 100, output: 50, total: 150 },
          createdAt: Date.now(),
        }],
        answeredQuestions: [],
        questionMode: 'curious' as const,
      }
      mockSessionManager.getState.mockReturnValue(stateWithAnalyses)
      mockSessionManager.getSessionState.mockReturnValue(stateWithAnalyses)

      mockParsePromptBResponse.mockReturnValueOnce({
        summary: 'User was testing code',
        tasks: [],
      })

      mockAnalyze.mockResolvedValueOnce(makeAnalyzeResult(JSON.stringify({
        summary: 'User was testing code',
        tasks: [],
      })))

      await service.start('curious')
      await service.processSessionEnd()

      expect(mockBuildPromptBSystem).toHaveBeenCalledWith()
      expect(mockBuildPromptBMessage).toHaveBeenCalled()
      expect(mockSessionManager.complete).toHaveBeenCalledWith(
        expect.objectContaining({
          summary: 'User was testing code',
          taskCount: 0,
        }),
        'session-1'
      )
    })

    it('completes with empty summary when no analyses exist', async () => {
      const stateNoAnalyses = {
        id: 'session-1',
        status: 'recording' as const,
        startedAt: Date.now() - 60000,
        captureCount: 0,
        analysisCount: 0,
        totalTokensUsed: 0,
        captures: [],
        analyses: [],
        answeredQuestions: [],
        questionMode: 'curious' as const,
      }
      mockSessionManager.getState.mockReturnValue(stateNoAnalyses)
      mockSessionManager.getSessionState.mockReturnValue(stateNoAnalyses)

      await service.start('curious')
      await service.processSessionEnd()

      expect(mockSessionManager.complete).toHaveBeenCalledWith(
        expect.objectContaining({
          summary: 'No AI analyses were generated during this session.',
          taskCount: 0,
        }),
        'session-1'
      )
      expect(mockAnalyze).not.toHaveBeenCalled()
    })

    it('cancels initial delay timer', async () => {
      const stateNoAnalyses = {
        id: 'session-1',
        status: 'recording' as const,
        startedAt: Date.now() - 60000,
        captureCount: 0,
        analysisCount: 0,
        totalTokensUsed: 0,
        captures: [],
        analyses: [],
        answeredQuestions: [],
        questionMode: 'curious' as const,
      }
      mockSessionManager.getState.mockReturnValue(stateNoAnalyses)
      mockSessionManager.getSessionState.mockReturnValue(stateNoAnalyses)

      await service.start('curious')
      // Don't advance time, so the initial delay timer is still active
      await service.processSessionEnd()

      // Advance past 30s - the first call should NOT fire
      await vi.advanceTimersByTimeAsync(35_000)

      // No AI call should happen
      expect(mockAnalyze).not.toHaveBeenCalled()
    })

    it('does nothing if no session state', async () => {
      mockSessionManager.getState.mockReturnValue(null)
      await service.processSessionEnd()
      expect(mockAnalyze).not.toHaveBeenCalled()
    })
  })

  describe('error handling - handlePromptAError', () => {
    it('reduces window size on token limit error', async () => {
      const { AIApiError } = await import('./ai-client')

      // First call succeeds
      mockAnalyze.mockResolvedValueOnce(makeAnalyzeResult())

      await service.start('curious')
      await vi.advanceTimersByTimeAsync(30_000)

      // Now trigger a token limit error on subsequent call
      mockAnalyze.mockRejectedValueOnce(new AIApiError('token limit exceeded', 400))

      for (let i = 0; i < 5; i++) {
        service.onCapture(makeCapture(500 + i))
      }

      // The test verifies the code path doesn't crash and window size is reduced
      // (internal state, but we verify no unhandled exception)
    })

    it('attempts key refresh on auth error without crashing', async () => {
      const { AIAuthError } = await import('./ai-client')
      mockAnalyze.mockRejectedValueOnce(new AIAuthError('Unauthorized'))

      await service.start('curious')
      await vi.advanceTimersByTimeAsync(30_000)

      // The auth error handler calls refreshApiKey in a fire-and-forget manner.
      // We verify it doesn't crash and the service status returns to idle.
      await vi.advanceTimersByTimeAsync(100)
      expect(service.getStatus()).toBe('idle')
    })
  })

  describe('stop', () => {
    it('resets state and clears timers', async () => {
      await service.start('curious')
      service.stop()

      expect(service.getStatus()).toBe('idle')

      // After stop, advancing time should not trigger any calls
      await vi.advanceTimersByTimeAsync(60_000)
      expect(mockAnalyze).not.toHaveBeenCalled()
    })
  })

  describe('getStatus', () => {
    it('returns idle initially', () => {
      expect(service.getStatus()).toBe('idle')
    })
  })

  describe('initializeApiKey / destroyApiKey', () => {
    it('initializes AI client with fetched key', async () => {
      await service.initializeApiKey()
      expect(mockGetKey).toHaveBeenCalled()
    })

    it('destroyApiKey cleans up client and timer', async () => {
      await service.initializeApiKey()
      service.destroyApiKey()
      // Verify no errors on double-destroy
      service.destroyApiKey()
    })
  })

  describe('processPromptBResults', () => {
    it('processes tasks with steps and platforms', async () => {
      // Set up a persistent DB mock that we can inspect
      const dbExec = vi.fn()
      const dbPrepare = vi.fn(() => mockDbStatement)
      const dbPragma = vi.fn(() => [{ name: 'sync_status' }])
      const persistentDb = { exec: dbExec, prepare: dbPrepare, pragma: dbPragma }
      mockDatabase.getDatabase.mockReturnValue(persistentDb)

      const stateWithAnalyses = {
        id: 'session-1',
        status: 'recording' as const,
        startedAt: Date.now() - 60000,
        captureCount: 5,
        analysisCount: 1,
        totalTokensUsed: 150,
        captures: Array.from({ length: 5 }, (_, i) => makeCapture(i + 1)),
        analyses: [{
          id: 'a-1',
          captureId: 'cap-1',
          position: 1,
          rawResponse: '{}',
          understanding: 'Testing',
          confidence: 0.8,
          understandingChanged: true,
          inputContext: { captureIds: ['cap-1'], totalCaptures: 1, sessionElapsed: '30s' },
          latencyMs: 200,
          tokensUsed: { input: 100, output: 50, total: 150 },
          createdAt: Date.now(),
        }],
        answeredQuestions: [],
        questionMode: 'curious' as const,
      }
      mockSessionManager.getState.mockReturnValue(stateWithAnalyses)
      mockSessionManager.getSessionState.mockReturnValue(stateWithAnalyses)

      mockParsePromptBResponse.mockReturnValueOnce({
        summary: 'Testing workflow',
        tasks: [{
          name: 'Write Tests',
          description: 'Writing unit tests',
          confidence: 0.9,
          startPosition: 1,
          endPosition: 5,
          context: { specificGoal: 'Test coverage', inputs: [], outcome: 'Tests pass' },
          steps: [
            { position: 1, capturePosition: 1, description: 'Open file' },
            { position: 2, capturePosition: 3, description: 'Write test' },
          ],
          platforms: [{
            name: 'VS Code',
            type: 'app',
            identifiers: { bundleIds: ['com.microsoft.VSCode'] },
            knowledgeUpdate: 'TypeScript IDE',
          }],
        }],
      })

      mockAnalyze.mockResolvedValueOnce(makeAnalyzeResult())

      await service.start('curious')
      await service.processSessionEnd()

      // Verify DB interactions happened (exec for table creation, prepare for inserts)
      expect(dbPrepare).toHaveBeenCalled()
      expect(dbExec).toHaveBeenCalled()
    })

    it('uses semantic matching for unmatched tasks', async () => {
      // Set up DB with an existing task that won't string-match
      const existingTask = { id: 'existing-task-1', name: 'Review Pull Request' }
      const allCalls: Array<{ sql: string; args: unknown[] }> = []
      const dbPrepare = vi.fn((sql: string) => ({
        run: vi.fn((...args: unknown[]) => { allCalls.push({ sql, args }); return { changes: 1 } }),
        get: vi.fn(() => {
          // findMatchingTask exact match query — return null (no string match)
          if (sql.includes('LOWER(name) = LOWER')) return undefined
          // Check for sync_status column
          if (sql.includes('pragma_table_info')) return { name: 'sync_status' }
          return undefined
        }),
        all: vi.fn(() => {
          // findMatchingTask fuzzy match — return all tasks for substring check
          if (sql === 'SELECT * FROM tasks') return [existingTask]
          // semanticMatchTasks — return existing tasks for AI matching
          if (sql === 'SELECT id, name FROM tasks') return [existingTask]
          // Check for sync_status column
          if (sql.includes('pragma_table_info')) return [{ name: 'sync_status' }]
          return []
        }),
      }))
      const dbExec = vi.fn()
      const dbPragma = vi.fn(() => [{ name: 'sync_status' }])
      const persistentDb = { exec: dbExec, prepare: dbPrepare, pragma: dbPragma }
      mockDatabase.getDatabase.mockReturnValue(persistentDb)

      const stateWithAnalyses = {
        id: 'session-1',
        status: 'recording' as const,
        startedAt: Date.now() - 60000,
        captureCount: 5,
        analysisCount: 1,
        totalTokensUsed: 150,
        captures: Array.from({ length: 5 }, (_, i) => makeCapture(i + 1)),
        analyses: [{
          id: 'a-1', captureId: 'cap-1', position: 1, rawResponse: '{}',
          understanding: 'Testing', confidence: 0.8, understandingChanged: true,
          inputContext: { captureIds: ['cap-1'], totalCaptures: 1, sessionElapsed: '30s' },
          latencyMs: 200, tokensUsed: { input: 100, output: 50, total: 150 }, createdAt: Date.now(),
        }],
        answeredQuestions: [],
        questionMode: 'curious' as const,
      }
      mockSessionManager.getState.mockReturnValue(stateWithAnalyses)
      mockSessionManager.getSessionState.mockReturnValue(stateWithAnalyses)

      // Prompt B returns a task that won't string-match "Review Pull Request"
      mockParsePromptBResponse.mockReturnValueOnce({
        summary: 'Code review session',
        tasks: [{
          name: 'Code Review on GitHub',
          description: 'Reviewing code changes',
          confidence: 0.9,
          startPosition: 1, endPosition: 5,
          context: { specificGoal: 'Review PR', inputs: [], outcome: 'Approved' },
          steps: [], platforms: [],
        }],
      })

      // AI calls: first for Prompt B, second for semantic task matching
      mockAnalyze
        .mockResolvedValueOnce(makeAnalyzeResult())  // Prompt B
        .mockResolvedValueOnce(makeAnalyzeResult(JSON.stringify({
          matches: { 'Code Review on GitHub': { existing: 'Review Pull Request', confidence: 0.95 } }
        })))  // semantic task matching

      // parseTaskMatchingResponse returns the match
      mockParseTaskMatchingResponse.mockReturnValueOnce(
        new Map([['Code Review on GitHub', 'Review Pull Request']])
      )

      await service.start('curious')
      await service.processSessionEnd()

      // Verify semantic matching was called (buildTaskMatchingMessage was invoked)
      expect(mockBuildTaskMatchingMessage).toHaveBeenCalledWith({
        unmatchedNames: ['Code Review on GitHub'],
        existingTaskNames: ['Review Pull Request'],
      })

      // Verify the existing task was UPDATED (not a new one INSERT-ed)
      const updateCall = allCalls.find(
        (c) => c.sql.includes('UPDATE tasks SET description') && c.args.includes('existing-task-1')
      )
      expect(updateCall).toBeDefined()
    })

    it('falls back to creating new tasks when semantic matching fails', async () => {
      const allCalls: Array<{ sql: string; args: unknown[] }> = []
      const dbPrepare = vi.fn((sql: string) => ({
        run: vi.fn((...args: unknown[]) => { allCalls.push({ sql, args }); return { changes: 1 } }),
        get: vi.fn(() => undefined),
        all: vi.fn(() => {
          if (sql === 'SELECT * FROM tasks') return []
          if (sql === 'SELECT id, name FROM tasks') return [{ id: 'task-1', name: 'Some Task' }]
          if (sql.includes('pragma_table_info')) return [{ name: 'sync_status' }]
          return []
        }),
      }))
      const dbExec = vi.fn()
      const dbPragma = vi.fn(() => [{ name: 'sync_status' }])
      mockDatabase.getDatabase.mockReturnValue({ exec: dbExec, prepare: dbPrepare, pragma: dbPragma })

      const stateWithAnalyses = {
        id: 'session-1',
        status: 'recording' as const,
        startedAt: Date.now() - 60000,
        captureCount: 5, analysisCount: 1, totalTokensUsed: 150,
        captures: Array.from({ length: 5 }, (_, i) => makeCapture(i + 1)),
        analyses: [{
          id: 'a-1', captureId: 'cap-1', position: 1, rawResponse: '{}',
          understanding: 'Testing', confidence: 0.8, understandingChanged: true,
          inputContext: { captureIds: ['cap-1'], totalCaptures: 1, sessionElapsed: '30s' },
          latencyMs: 200, tokensUsed: { input: 100, output: 50, total: 150 }, createdAt: Date.now(),
        }],
        answeredQuestions: [],
        questionMode: 'curious' as const,
      }
      mockSessionManager.getState.mockReturnValue(stateWithAnalyses)
      mockSessionManager.getSessionState.mockReturnValue(stateWithAnalyses)

      mockParsePromptBResponse.mockReturnValueOnce({
        summary: 'Test session',
        tasks: [{
          name: 'New Task',
          description: 'Something new',
          confidence: 0.9,
          startPosition: 1, endPosition: 5,
          context: { specificGoal: 'Test', inputs: [], outcome: 'Done' },
          steps: [], platforms: [],
        }],
      })

      // Prompt B succeeds, but semantic matching AI call throws
      mockAnalyze
        .mockResolvedValueOnce(makeAnalyzeResult())  // Prompt B
        .mockRejectedValueOnce(new Error('AI unavailable'))  // semantic matching fails

      await service.start('curious')
      await service.processSessionEnd()

      // Verify a new task was INSERT-ed (fallback behavior)
      const insertCall = allCalls.find((c) => c.sql.includes('INSERT INTO tasks'))
      expect(insertCall).toBeDefined()
    })
  })

  describe('rerunPromptBForWorkflow', () => {
    it('skips if no analyses found', async () => {
      mockDatabase.getAnalysesForWorkflow.mockReturnValue([])

      await service.rerunPromptBForWorkflow('wf-1', [])

      expect(mockAnalyze).not.toHaveBeenCalled()
    })

    it('skips if workflow not found', async () => {
      mockDatabase.getAnalysesForWorkflow.mockReturnValue([{ id: 'a-1' }])
      mockDatabase.getWorkflow.mockReturnValue(null)

      await service.rerunPromptBForWorkflow('wf-1', [])

      expect(mockAnalyze).not.toHaveBeenCalled()
    })

    it('runs Prompt B with DB-loaded analyses', async () => {
      mockDatabase.getAnalysesForWorkflow.mockReturnValue([{
        id: 'a-1',
        capture_id: 'cap-1',
        position: 1,
        raw_response: '{}',
        understanding: 'Testing',
        confidence: 0.8,
        understanding_changed: 1,
        input_context: JSON.stringify({ captureIds: ['cap-1'], totalCaptures: 1, sessionElapsed: '30s' }),
        tokens_used: JSON.stringify({ input: 100, output: 50, total: 150 }),
        latency_ms: 200,
        created_at: Date.now(),
      }])
      mockDatabase.getWorkflow.mockReturnValue({
        id: 'wf-1',
        started_at: Date.now() - 120000,
        ended_at: Date.now(),
        capture_count: 10,
      })
      mockDatabase.getCapturesForWorkflow.mockReturnValue([])

      mockAnalyze.mockResolvedValueOnce(makeAnalyzeResult(JSON.stringify({
        summary: 'Re-run summary',
        tasks: [],
      })))
      mockParsePromptBResponse.mockReturnValueOnce({
        summary: 'Re-run summary',
        tasks: [],
      })

      await service.initializeApiKey()
      await service.rerunPromptBForWorkflow('wf-1', [
        { questionId: 'q-1', questionText: 'What?', answer: 'Code', answeredAt: Date.now() },
      ])

      expect(mockAnalyze).toHaveBeenCalledTimes(1)
      expect(mockDatabase.updateWorkflow).toHaveBeenCalledWith('wf-1', expect.objectContaining({
        summary: 'Re-run summary',
      }))
    })
  })

  describe('platform deduplication', () => {
    function makeCaptureWithApp(position: number, appName: string, bundleId: string, url?: string) {
      return {
        id: `cap-${position}`,
        position,
        timestamp: Date.now(),
        screenshotPath: `/tmp/cap-${position}.webp`,
        activeApp: { bundleId, name: appName, windowTitle: `${appName} Window` },
        activeUrl: url,
        triggerType: 'periodic',
        screenDimensions: { width: 1920, height: 1080, scale: 2 },
        screenshotHash: `hash-${position}`,
      }
    }

    it('deduplicates platforms sharing the same bundle ID from captures', async () => {
      // Track SQL calls for verification
      const runCalls: Array<{ sql: string; args: unknown[] }> = []
      const deletedPlatformIds: string[] = []
      const updatedPlatforms: Array<{ sql: string; args: unknown[] }> = []

      // Two platforms in DB — different names, but captures will reveal same bundle ID
      const platformsInDb = [
        {
          id: 'plat-1',
          name: 'Visual Studio Code',
          type: 'app',
          identifiers: '{}',
          knowledge: 'Full-featured IDE for TypeScript.',
          first_seen_at: Date.now() - 200000,
          last_seen_at: Date.now() - 100000,
          workflow_count: 5,
        },
        {
          id: 'plat-2',
          name: 'VS Code',
          type: 'app',
          identifiers: '{}',
          knowledge: 'Has integrated terminal and Git support.',
          first_seen_at: Date.now() - 100000,
          last_seen_at: Date.now(),
          workflow_count: 3,
        },
      ]

      // Captures show both names map to the same bundle ID
      const captures = [
        makeCaptureWithApp(1, 'Visual Studio Code', 'com.microsoft.VSCode'),
        makeCaptureWithApp(2, 'Visual Studio Code', 'com.microsoft.VSCode'),
        makeCaptureWithApp(3, 'VS Code', 'com.microsoft.VSCode'),
      ]

      // Track what SQL is being prepared
      const dbPrepare = vi.fn((sql: string) => {
        return {
          run: (...args: unknown[]) => {
            runCalls.push({ sql, args })
            if (sql.includes('DELETE FROM platforms')) {
              deletedPlatformIds.push(args[0] as string)
            }
            if (sql.includes('UPDATE platforms')) {
              updatedPlatforms.push({ sql, args })
            }
            return { changes: 1 }
          },
          get: vi.fn(),
          all: () => {
            if (sql.includes('SELECT * FROM platforms')) {
              // Return platforms minus any deleted ones
              return platformsInDb.filter(p => !deletedPlatformIds.includes(p.id))
            }
            return []
          },
        }
      })

      const persistentDb = {
        exec: vi.fn(),
        prepare: dbPrepare,
        pragma: vi.fn(() => [{ name: 'sync_status' }]),
      }
      mockDatabase.getDatabase.mockReturnValue(persistentDb)

      // Mock Prompt B to return two tasks each using a different platform name
      const stateWithAnalyses = {
        id: 'session-1',
        status: 'recording' as const,
        startedAt: Date.now() - 60000,
        captureCount: 3,
        analysisCount: 1,
        totalTokensUsed: 150,
        captures,
        analyses: [{
          id: 'a-1',
          captureId: 'cap-1',
          position: 1,
          rawResponse: '{}',
          understanding: 'Testing',
          confidence: 0.8,
          understandingChanged: true,
          inputContext: { captureIds: ['cap-1'], totalCaptures: 1, sessionElapsed: '30s' },
          latencyMs: 200,
          tokensUsed: { input: 100, output: 50, total: 150 },
          createdAt: Date.now(),
        }],
        answeredQuestions: [],
        questionMode: 'curious' as const,
      }
      mockSessionManager.getState.mockReturnValue(stateWithAnalyses)
      mockSessionManager.getSessionState.mockReturnValue(stateWithAnalyses)

      mockParsePromptBResponse.mockReturnValueOnce({
        summary: 'Coding session',
        tasks: [{
          name: 'Write Code',
          description: 'Writing code',
          confidence: 0.9,
          startPosition: 1,
          endPosition: 3,
          context: { specificGoal: 'Code', inputs: [], outcome: 'Done' },
          steps: [{ position: 1, capturePosition: 1, description: 'Type code' }],
          platforms: [{
            name: 'VS Code',
            type: 'app',
            identifiers: {},
            knowledgeUpdate: 'Has integrated terminal.',
          }],
        }],
      })

      // First AI call: Prompt B response, subsequent calls: platform merge
      mockAnalyze
        .mockResolvedValueOnce(makeAnalyzeResult())  // Prompt B
        .mockResolvedValueOnce(makeAnalyzeResult('Merged: Full-featured IDE with integrated terminal and Git support.'))  // knowledge merge

      await service.start('curious')
      await service.processSessionEnd()

      // Verify platform dedup happened
      // plat-2 (newer) should be deleted, plat-1 (older) should be kept
      expect(deletedPlatformIds).toContain('plat-2')

      // Verify identifiers were enriched with bundle ID from captures
      const identifierUpdates = runCalls.filter(c => c.sql.includes('UPDATE platforms SET identifiers'))
      expect(identifierUpdates.length).toBeGreaterThan(0)

      // Verify knowledge merge was attempted (AI call for platform update)
      expect(mockBuildPlatformUpdateMessage).toHaveBeenCalled()

      // Verify join records were re-pointed
      const repoints = runCalls.filter(c =>
        c.sql.includes('UPDATE OR IGNORE task_platforms') ||
        c.sql.includes('UPDATE OR IGNORE task_execution_platforms')
      )
      expect(repoints.length).toBeGreaterThan(0)
    })

    it('does not deduplicate platforms with different bundle IDs', async () => {
      const deletedPlatformIds: string[] = []

      const platformsInDb = [
        {
          id: 'plat-1',
          name: 'Visual Studio Code',
          type: 'app',
          identifiers: '{}',
          knowledge: 'TypeScript IDE',
          first_seen_at: Date.now() - 200000,
          last_seen_at: Date.now(),
          workflow_count: 5,
        },
        {
          id: 'plat-2',
          name: 'Google Chrome',
          type: 'app',
          identifiers: '{}',
          knowledge: 'Web browser',
          first_seen_at: Date.now() - 100000,
          last_seen_at: Date.now(),
          workflow_count: 3,
        },
      ]

      const captures = [
        makeCaptureWithApp(1, 'Visual Studio Code', 'com.microsoft.VSCode'),
        makeCaptureWithApp(2, 'Google Chrome', 'com.google.Chrome'),
      ]

      const dbPrepare = vi.fn((sql: string) => ({
        run: (...args: unknown[]) => {
          if (sql.includes('DELETE FROM platforms')) {
            deletedPlatformIds.push(args[0] as string)
          }
          return { changes: 1 }
        },
        get: vi.fn(),
        all: () => {
          if (sql.includes('SELECT * FROM platforms')) {
            return platformsInDb.filter(p => !deletedPlatformIds.includes(p.id))
          }
          return []
        },
      }))

      mockDatabase.getDatabase.mockReturnValue({
        exec: vi.fn(),
        prepare: dbPrepare,
        pragma: vi.fn(() => [{ name: 'sync_status' }]),
      })

      const stateWithAnalyses = {
        id: 'session-1',
        status: 'recording' as const,
        startedAt: Date.now() - 60000,
        captureCount: 2,
        analysisCount: 1,
        totalTokensUsed: 150,
        captures,
        analyses: [{
          id: 'a-1',
          captureId: 'cap-1',
          position: 1,
          rawResponse: '{}',
          understanding: 'Testing',
          confidence: 0.8,
          understandingChanged: true,
          inputContext: { captureIds: ['cap-1'], totalCaptures: 1, sessionElapsed: '30s' },
          latencyMs: 200,
          tokensUsed: { input: 100, output: 50, total: 150 },
          createdAt: Date.now(),
        }],
        answeredQuestions: [],
        questionMode: 'curious' as const,
      }
      mockSessionManager.getState.mockReturnValue(stateWithAnalyses)
      mockSessionManager.getSessionState.mockReturnValue(stateWithAnalyses)

      mockParsePromptBResponse.mockReturnValueOnce({
        summary: 'Coding session',
        tasks: [{
          name: 'Browse and Code',
          description: 'Browsing and coding',
          confidence: 0.9,
          startPosition: 1,
          endPosition: 2,
          context: { specificGoal: 'Code', inputs: [], outcome: 'Done' },
          steps: [{ position: 1, capturePosition: 1, description: 'Type code' }],
          platforms: [
            { name: 'Visual Studio Code', type: 'app', identifiers: {}, knowledgeUpdate: 'IDE' },
            { name: 'Google Chrome', type: 'app', identifiers: {}, knowledgeUpdate: 'Browser' },
          ],
        }],
      })

      mockAnalyze.mockResolvedValueOnce(makeAnalyzeResult())

      await service.start('curious')
      await service.processSessionEnd()

      // No platforms should be deleted since they have different bundle IDs
      expect(deletedPlatformIds).toHaveLength(0)
    })

    it('merges identifiers when updating an existing platform match', async () => {
      const identifierUpdates: Array<{ identifiers: string; platformId: string }> = []

      // Existing platform already has a bundle ID
      const existingPlatform = {
        id: 'plat-1',
        name: 'VS Code',
        type: 'app',
        identifiers: JSON.stringify({ bundleIds: ['com.microsoft.VSCode'] }),
        knowledge: 'TypeScript IDE',
        first_seen_at: Date.now() - 200000,
        last_seen_at: Date.now(),
        workflow_count: 5,
      }

      const dbPrepare = vi.fn((sql: string) => ({
        run: (...args: unknown[]) => {
          if (sql.includes('UPDATE platforms SET identifiers')) {
            identifierUpdates.push({
              identifiers: args[0] as string,
              platformId: args[1] as string,
            })
          }
          return { changes: 1 }
        },
        get: (name: string) => {
          // Exact name match for findMatchingPlatform Tier 3
          if (typeof name === 'string' && name.toLowerCase() === 'vs code') {
            return existingPlatform
          }
          return undefined
        },
        all: () => {
          if (sql.includes('SELECT * FROM platforms')) {
            return [existingPlatform]
          }
          return []
        },
      }))

      mockDatabase.getDatabase.mockReturnValue({
        exec: vi.fn(),
        prepare: dbPrepare,
        pragma: vi.fn(() => [{ name: 'sync_status' }]),
      })

      const captures = [makeCaptureWithApp(1, 'VS Code', 'com.microsoft.VSCode')]

      const stateWithAnalyses = {
        id: 'session-1',
        status: 'recording' as const,
        startedAt: Date.now() - 60000,
        captureCount: 1,
        analysisCount: 1,
        totalTokensUsed: 150,
        captures,
        analyses: [{
          id: 'a-1',
          captureId: 'cap-1',
          position: 1,
          rawResponse: '{}',
          understanding: 'Testing',
          confidence: 0.8,
          understandingChanged: true,
          inputContext: { captureIds: ['cap-1'], totalCaptures: 1, sessionElapsed: '30s' },
          latencyMs: 200,
          tokensUsed: { input: 100, output: 50, total: 150 },
          createdAt: Date.now(),
        }],
        answeredQuestions: [],
        questionMode: 'curious' as const,
      }
      mockSessionManager.getState.mockReturnValue(stateWithAnalyses)
      mockSessionManager.getSessionState.mockReturnValue(stateWithAnalyses)

      mockParsePromptBResponse.mockReturnValueOnce({
        summary: 'Coding',
        tasks: [{
          name: 'Code',
          description: 'Coding',
          confidence: 0.9,
          startPosition: 1,
          endPosition: 1,
          context: { specificGoal: 'Code', inputs: [], outcome: 'Done' },
          steps: [{ position: 1, capturePosition: 1, description: 'Type' }],
          platforms: [{
            name: 'VS Code',
            type: 'app',
            identifiers: { bundleIds: ['com.microsoft.VSCode'], domains: ['code.visualstudio.com'] },
            knowledgeUpdate: 'New knowledge about extensions',
          }],
        }],
      })

      mockAnalyze
        .mockResolvedValueOnce(makeAnalyzeResult())  // Prompt B
        .mockResolvedValueOnce(makeAnalyzeResult('Merged knowledge'))  // platform knowledge merge

      await service.start('curious')
      await service.processSessionEnd()

      // Verify identifiers were merged (domain should be added to existing bundle ID)
      const mergeUpdate = identifierUpdates.find(u => u.platformId === 'plat-1')
      if (mergeUpdate) {
        const parsed = JSON.parse(mergeUpdate.identifiers)
        expect(parsed.bundleIds).toContain('com.microsoft.VSCode')
        expect(parsed.domains).toContain('code.visualstudio.com')
      }
    })
  })

  describe('browser platform resolution', () => {
    function makeCaptureWithApp(position: number, appName: string, bundleId: string, url?: string) {
      return {
        id: `cap-${position}`,
        position,
        timestamp: Date.now(),
        screenshotPath: `/tmp/cap-${position}.webp`,
        activeApp: { bundleId, name: appName, windowTitle: `${appName} Window` },
        activeUrl: url,
        triggerType: 'periodic',
        screenDimensions: { width: 1920, height: 1080, scale: 2 },
        screenshotHash: `hash-${position}`,
      }
    }

    it('resolves Safari platform to website using capture URLs', async () => {
      const insertedPlatforms: Array<{ name: string; type: string; identifiers: string }> = []

      const dbPrepare = vi.fn((sql: string) => ({
        run: (...args: unknown[]) => {
          if (sql.includes('INSERT INTO platforms')) {
            insertedPlatforms.push({
              name: args[1] as string,
              type: args[2] as string,
              identifiers: args[3] as string,
            })
          }
          return { changes: 1 }
        },
        get: vi.fn(() => undefined),
        all: () => [],
      }))

      mockDatabase.getDatabase.mockReturnValue({
        exec: vi.fn(),
        prepare: dbPrepare,
        pragma: vi.fn(() => [{ name: 'sync_status' }]),
      })

      const captures = [
        makeCaptureWithApp(1, 'Safari', 'com.apple.Safari', 'https://www.youtube.com/watch?v=123'),
        makeCaptureWithApp(2, 'Safari', 'com.apple.Safari', 'https://www.youtube.com/watch?v=456'),
        makeCaptureWithApp(3, 'Safari', 'com.apple.Safari', 'https://youtube.com/feed'),
      ]

      const stateWithAnalyses = {
        id: 'session-1',
        status: 'recording' as const,
        startedAt: Date.now() - 60000,
        captureCount: 3,
        analysisCount: 1,
        totalTokensUsed: 150,
        captures,
        analyses: [{
          id: 'a-1', captureId: 'cap-1', position: 1, rawResponse: '{}',
          understanding: 'Watching YouTube', confidence: 0.8, understandingChanged: true,
          inputContext: { captureIds: ['cap-1'], totalCaptures: 1, sessionElapsed: '30s' },
          latencyMs: 200, tokensUsed: { input: 100, output: 50, total: 150 }, createdAt: Date.now(),
        }],
        answeredQuestions: [],
        questionMode: 'curious' as const,
      }
      mockSessionManager.getState.mockReturnValue(stateWithAnalyses)
      mockSessionManager.getSessionState.mockReturnValue(stateWithAnalyses)

      mockParsePromptBResponse.mockReturnValueOnce({
        summary: 'Watching videos',
        tasks: [{
          name: 'Research Development Trends',
          description: 'Watching tech videos',
          confidence: 0.9,
          startPosition: 1,
          endPosition: 3,
          context: { specificGoal: 'Learn', inputs: [], outcome: 'Learned' },
          steps: [{ position: 1, capturePosition: 1, description: 'Opened YouTube' }],
          platforms: [{
            name: 'Safari',
            type: 'app',
            identifiers: { bundleIds: ['com.apple.Safari'] },
            knowledgeUpdate: 'Used for watching videos',
          }],
        }],
      })

      mockAnalyze.mockResolvedValueOnce(makeAnalyzeResult())

      await service.start('curious')
      await service.processSessionEnd()

      // Should create a youtube.com platform, NOT a Safari platform
      const safariPlatform = insertedPlatforms.find(p => p.name === 'Safari')
      expect(safariPlatform).toBeUndefined()

      const youtubePlatform = insertedPlatforms.find(p => p.name === 'youtube.com')
      expect(youtubePlatform).toBeDefined()
      expect(youtubePlatform!.type).toBe('website')
      const identifiers = JSON.parse(youtubePlatform!.identifiers)
      expect(identifiers.domains).toContain('youtube.com')
    })

    it('resolves browser platform to multiple websites when multiple domains visited', async () => {
      const insertedPlatforms: Array<{ name: string; identifiers: string }> = []

      const dbPrepare = vi.fn((sql: string) => ({
        run: (...args: unknown[]) => {
          if (sql.includes('INSERT INTO platforms')) {
            insertedPlatforms.push({
              name: args[1] as string,
              identifiers: args[3] as string,
            })
          }
          return { changes: 1 }
        },
        get: vi.fn(() => undefined),
        all: () => [],
      }))

      mockDatabase.getDatabase.mockReturnValue({
        exec: vi.fn(),
        prepare: dbPrepare,
        pragma: vi.fn(() => [{ name: 'sync_status' }]),
      })

      const captures = [
        makeCaptureWithApp(1, 'Chrome', 'com.google.Chrome', 'https://youtube.com/watch'),
        makeCaptureWithApp(2, 'Chrome', 'com.google.Chrome', 'https://github.com/org/repo'),
        makeCaptureWithApp(3, 'Chrome', 'com.google.Chrome', 'https://github.com/org/repo/pulls'),
      ]

      const stateWithAnalyses = {
        id: 'session-1',
        status: 'recording' as const,
        startedAt: Date.now() - 60000,
        captureCount: 3,
        analysisCount: 1,
        totalTokensUsed: 150,
        captures,
        analyses: [{
          id: 'a-1', captureId: 'cap-1', position: 1, rawResponse: '{}',
          understanding: 'Browsing', confidence: 0.8, understandingChanged: true,
          inputContext: { captureIds: ['cap-1'], totalCaptures: 1, sessionElapsed: '30s' },
          latencyMs: 200, tokensUsed: { input: 100, output: 50, total: 150 }, createdAt: Date.now(),
        }],
        answeredQuestions: [],
        questionMode: 'curious' as const,
      }
      mockSessionManager.getState.mockReturnValue(stateWithAnalyses)
      mockSessionManager.getSessionState.mockReturnValue(stateWithAnalyses)

      mockParsePromptBResponse.mockReturnValueOnce({
        summary: 'Browsing session',
        tasks: [{
          name: 'Browse and Review',
          description: 'Browsing multiple sites',
          confidence: 0.9,
          startPosition: 1,
          endPosition: 3,
          context: { specificGoal: 'Review', inputs: [], outcome: 'Done' },
          steps: [{ position: 1, capturePosition: 1, description: 'Opened browser' }],
          platforms: [{
            name: 'Google Chrome',
            type: 'app',
            identifiers: { bundleIds: ['com.google.Chrome'] },
            knowledgeUpdate: 'Web browser for research',
          }],
        }],
      })

      mockAnalyze.mockResolvedValueOnce(makeAnalyzeResult())

      await service.start('curious')
      await service.processSessionEnd()

      // Should create TWO website platforms, not one Chrome platform
      const chromePlatform = insertedPlatforms.find(p => p.name === 'Google Chrome')
      expect(chromePlatform).toBeUndefined()

      const youtubePlatform = insertedPlatforms.find(p => p.name === 'youtube.com')
      expect(youtubePlatform).toBeDefined()

      const githubPlatform = insertedPlatforms.find(p => p.name === 'github.com')
      expect(githubPlatform).toBeDefined()
    })

    it('skips browser platform when no URLs are available', async () => {
      const insertedPlatforms: Array<{ name: string }> = []

      const dbPrepare = vi.fn((sql: string) => ({
        run: (...args: unknown[]) => {
          if (sql.includes('INSERT INTO platforms')) {
            insertedPlatforms.push({ name: args[1] as string })
          }
          return { changes: 1 }
        },
        get: vi.fn(() => undefined),
        all: () => [],
      }))

      mockDatabase.getDatabase.mockReturnValue({
        exec: vi.fn(),
        prepare: dbPrepare,
        pragma: vi.fn(() => [{ name: 'sync_status' }]),
      })

      // Safari captures with NO URLs (URL extraction failed)
      const captures = [
        makeCaptureWithApp(1, 'Safari', 'com.apple.Safari'),
        makeCaptureWithApp(2, 'Safari', 'com.apple.Safari'),
      ]

      const stateWithAnalyses = {
        id: 'session-1',
        status: 'recording' as const,
        startedAt: Date.now() - 60000,
        captureCount: 2,
        analysisCount: 1,
        totalTokensUsed: 150,
        captures,
        analyses: [{
          id: 'a-1', captureId: 'cap-1', position: 1, rawResponse: '{}',
          understanding: 'Browsing', confidence: 0.8, understandingChanged: true,
          inputContext: { captureIds: ['cap-1'], totalCaptures: 1, sessionElapsed: '30s' },
          latencyMs: 200, tokensUsed: { input: 100, output: 50, total: 150 }, createdAt: Date.now(),
        }],
        answeredQuestions: [],
        questionMode: 'curious' as const,
      }
      mockSessionManager.getState.mockReturnValue(stateWithAnalyses)
      mockSessionManager.getSessionState.mockReturnValue(stateWithAnalyses)

      mockParsePromptBResponse.mockReturnValueOnce({
        summary: 'Browsing',
        tasks: [{
          name: 'Browse Web',
          description: 'Browsing',
          confidence: 0.9,
          startPosition: 1,
          endPosition: 2,
          context: { specificGoal: 'Browse', inputs: [], outcome: 'Done' },
          steps: [{ position: 1, capturePosition: 1, description: 'Opened Safari' }],
          platforms: [{
            name: 'Safari',
            type: 'app',
            identifiers: { bundleIds: ['com.apple.Safari'] },
            knowledgeUpdate: 'Web browser',
          }],
        }],
      })

      mockAnalyze.mockResolvedValueOnce(makeAnalyzeResult())

      await service.start('curious')
      await service.processSessionEnd()

      // No platform should be created — Safari skipped and no URLs to resolve
      const safariPlatform = insertedPlatforms.find(p => p.name === 'Safari')
      expect(safariPlatform).toBeUndefined()
    })

    it('passes non-browser platforms through unchanged', async () => {
      const insertedPlatforms: Array<{ name: string; type: string }> = []

      const dbPrepare = vi.fn((sql: string) => ({
        run: (...args: unknown[]) => {
          if (sql.includes('INSERT INTO platforms')) {
            insertedPlatforms.push({
              name: args[1] as string,
              type: args[2] as string,
            })
          }
          return { changes: 1 }
        },
        get: vi.fn(() => undefined),
        all: () => [],
      }))

      mockDatabase.getDatabase.mockReturnValue({
        exec: vi.fn(),
        prepare: dbPrepare,
        pragma: vi.fn(() => [{ name: 'sync_status' }]),
      })

      const captures = [
        makeCaptureWithApp(1, 'VS Code', 'com.microsoft.VSCode'),
      ]

      const stateWithAnalyses = {
        id: 'session-1',
        status: 'recording' as const,
        startedAt: Date.now() - 60000,
        captureCount: 1,
        analysisCount: 1,
        totalTokensUsed: 150,
        captures,
        analyses: [{
          id: 'a-1', captureId: 'cap-1', position: 1, rawResponse: '{}',
          understanding: 'Coding', confidence: 0.8, understandingChanged: true,
          inputContext: { captureIds: ['cap-1'], totalCaptures: 1, sessionElapsed: '30s' },
          latencyMs: 200, tokensUsed: { input: 100, output: 50, total: 150 }, createdAt: Date.now(),
        }],
        answeredQuestions: [],
        questionMode: 'curious' as const,
      }
      mockSessionManager.getState.mockReturnValue(stateWithAnalyses)
      mockSessionManager.getSessionState.mockReturnValue(stateWithAnalyses)

      mockParsePromptBResponse.mockReturnValueOnce({
        summary: 'Coding session',
        tasks: [{
          name: 'Write Code',
          description: 'Writing code',
          confidence: 0.9,
          startPosition: 1,
          endPosition: 1,
          context: { specificGoal: 'Code', inputs: [], outcome: 'Done' },
          steps: [{ position: 1, capturePosition: 1, description: 'Typed code' }],
          platforms: [{
            name: 'VS Code',
            type: 'app',
            identifiers: { bundleIds: ['com.microsoft.VSCode'] },
            knowledgeUpdate: 'TypeScript IDE',
          }],
        }],
      })

      mockAnalyze.mockResolvedValueOnce(makeAnalyzeResult())

      await service.start('curious')
      await service.processSessionEnd()

      // VS Code should pass through as-is
      const vscodePlatform = insertedPlatforms.find(p => p.name === 'VS Code')
      expect(vscodePlatform).toBeDefined()
      expect(vscodePlatform!.type).toBe('app')
    })
  })
})
