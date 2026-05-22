/**
 * Session AI Orchestrator Tests
 *
 * Tests the orchestrator lifecycle: initialize, session start/stop,
 * capture and question forwarding, concurrent session prevention, shutdown.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest'

// Use vi.hoisted to define mocks that vi.mock factories can reference
const { mockSessionManager, mockService } = vi.hoisted(() => {
  return {
    mockSessionManager: {
      getSessionState: vi.fn(),
      error: vi.fn(),
    },
    mockService: {
      initializeApiKey: vi.fn().mockResolvedValue(undefined),
      start: vi.fn().mockResolvedValue(undefined),
      onCapture: vi.fn(),
      onQuestionAnswered: vi.fn(),
      processSessionEnd: vi.fn().mockResolvedValue(undefined),
      rerunPromptBForWorkflow: vi.fn().mockResolvedValue(undefined),
      stop: vi.fn(),
      destroyApiKey: vi.fn(),
    },
  }
})

vi.mock('./session', () => ({
  sessionManager: mockSessionManager,
}))

vi.mock('./session-ai-service', () => ({
  getSessionAIService: vi.fn(() => mockService),
}))

import { getSessionAIOrchestrator } from './session-ai-orchestrator'

describe('SessionAIOrchestrator', () => {
  let orchestrator: ReturnType<typeof getSessionAIOrchestrator>

  beforeEach(() => {
    vi.clearAllMocks()
    mockSessionManager.getSessionState.mockReturnValue({ questionMode: 'curious' })
    orchestrator = getSessionAIOrchestrator()
    // Reset the singleton state by calling shutdown
    orchestrator.shutdown()
  })

  describe('initialize', () => {
    it('initializes the API key', async () => {
      await orchestrator.initialize()
      expect(mockService.initializeApiKey).toHaveBeenCalledTimes(1)
    })

    it('only initializes once', async () => {
      await orchestrator.initialize()
      await orchestrator.initialize()
      expect(mockService.initializeApiKey).toHaveBeenCalledTimes(1)
    })
  })

  describe('onSessionStarted', () => {
    it('starts the AI service with question mode', () => {
      mockSessionManager.getSessionState.mockReturnValue({ questionMode: 'interactive' })
      orchestrator.onSessionStarted('session-1')
      expect(mockService.start).toHaveBeenCalledWith('interactive')
    })

    it('defaults to curious when session state is null', () => {
      mockSessionManager.getSessionState.mockReturnValue(null)
      orchestrator.onSessionStarted('session-1')
      expect(mockService.start).toHaveBeenCalledWith('curious')
    })
  })

  describe('onCapturePersisted', () => {
    it('forwards capture to AI service', () => {
      const capture = { id: 'cap-1' } as any
      orchestrator.onCapturePersisted(capture)
      expect(mockService.onCapture).toHaveBeenCalledWith(capture)
    })
  })

  describe('onQuestionAnswered', () => {
    it('forwards answered question to AI service', () => {
      const question = { questionId: 'q-1', answer: 'yes' } as any
      orchestrator.onQuestionAnswered(question)
      expect(mockService.onQuestionAnswered).toHaveBeenCalledWith(question)
    })
  })

  describe('onSessionStopped', () => {
    it('calls processSessionEnd on AI service', () => {
      orchestrator.onSessionStopped('session-1')
      expect(mockService.processSessionEnd).toHaveBeenCalledTimes(1)
    })

    it('prevents duplicate session-end processing', () => {
      // Make processSessionEnd hang
      mockService.processSessionEnd.mockReturnValue(new Promise(() => {}))

      orchestrator.onSessionStopped('session-1')
      orchestrator.onSessionStopped('session-1')

      // Should only call once since the same sessionId is in-flight
      expect(mockService.processSessionEnd).toHaveBeenCalledTimes(1)
    })

    it('allows different sessions to process concurrently', () => {
      mockService.processSessionEnd.mockReturnValue(new Promise(() => {}))

      orchestrator.onSessionStopped('session-1')
      orchestrator.onSessionStopped('session-2')

      expect(mockService.processSessionEnd).toHaveBeenCalledTimes(2)
    })

    it('calls sessionManager.error on processSessionEnd failure', async () => {
      mockService.processSessionEnd.mockRejectedValueOnce(new Error('AI crashed'))

      orchestrator.onSessionStopped('session-fail')

      // Wait for the promise to settle
      await vi.waitFor(() => {
        expect(mockSessionManager.error).toHaveBeenCalledWith(
          'AI crashed',
          'session-fail'
        )
      })
    })
  })

  describe('rerunPromptB', () => {
    it('delegates to the AI service', async () => {
      const questions = [{ questionId: 'q-1', questionText: 'What?', answer: 'Yes', answeredAt: Date.now() }]
      await orchestrator.rerunPromptB('workflow-1', questions)
      expect(mockService.rerunPromptBForWorkflow).toHaveBeenCalledWith('workflow-1', questions)
    })
  })

  describe('awaitSessionEnd', () => {
    it('returns true immediately when no in-flight Prompt B', async () => {
      const result = await orchestrator.awaitSessionEnd('no-session', 5000)
      expect(result).toBe(true)
    })

    it('returns true when Prompt B completes before timeout', async () => {
      let resolveFn: () => void
      mockService.processSessionEnd.mockImplementation(
        () => new Promise<void>((resolve) => { resolveFn = resolve })
      )

      orchestrator.onSessionStopped('session-1')
      const promise = orchestrator.awaitSessionEnd('session-1', 5000)

      // Resolve Prompt B
      resolveFn!()
      const result = await promise
      expect(result).toBe(true)
    })

    it('returns false when Prompt B does not complete before timeout', async () => {
      // Make processSessionEnd hang forever
      mockService.processSessionEnd.mockReturnValue(new Promise(() => {}))

      orchestrator.onSessionStopped('session-1')
      const result = await orchestrator.awaitSessionEnd('session-1', 50)
      expect(result).toBe(false)
    })

    it('cleans up after Prompt B completes', async () => {
      mockService.processSessionEnd.mockResolvedValue(undefined)

      orchestrator.onSessionStopped('session-1')

      // Wait for the fire-and-forget promise to settle
      await vi.waitFor(async () => {
        const result = await orchestrator.awaitSessionEnd('session-1', 100)
        expect(result).toBe(true)
      })

      // Calling again should return true immediately (promise cleaned up)
      const result = await orchestrator.awaitSessionEnd('session-1', 100)
      expect(result).toBe(true)
    })
  })

  describe('shutdown', () => {
    it('stops and destroys API key', async () => {
      await orchestrator.initialize()
      orchestrator.shutdown()
      expect(mockService.stop).toHaveBeenCalled()
      expect(mockService.destroyApiKey).toHaveBeenCalled()
    })

    it('allows re-initialization after shutdown', async () => {
      await orchestrator.initialize()
      orchestrator.shutdown()
      await orchestrator.initialize()
      // initializeApiKey called twice total (once per initialize)
      expect(mockService.initializeApiKey).toHaveBeenCalledTimes(2)
    })
  })
})
