import { describe, it, expect, beforeEach } from 'vitest'
import { useWorkflowStore } from './workflow-store'

describe('Workflow Store', () => {
  beforeEach(() => {
    useWorkflowStore.getState().reset()
    vi.clearAllMocks()
  })

  describe('initial state', () => {
    it('has no active workflow', () => {
      expect(useWorkflowStore.getState().activeWorkflow).toBeNull()
    })

    it('has empty recent workflows', () => {
      expect(useWorkflowStore.getState().recentWorkflows).toEqual([])
    })

    it('is not loading', () => {
      expect(useWorkflowStore.getState().isLoading).toBe(false)
    })

    it('has no error', () => {
      expect(useWorkflowStore.getState().error).toBeNull()
    })
  })

  describe('startWorkflow', () => {
    it('calls recording.start on the API', async () => {
      ;(window.api.recording.start as ReturnType<typeof vi.fn>).mockResolvedValue({
        success: true,
      })
      ;(window.api.storage.workflowSessions.list as ReturnType<typeof vi.fn>).mockResolvedValue([])
      ;(window.api.storage.workflowSessions.getActive as ReturnType<typeof vi.fn>).mockResolvedValue(null)

      const result = await useWorkflowStore.getState().startWorkflow('My Workflow')

      expect(result).toBe(true)
      expect(window.api.recording.start).toHaveBeenCalledWith({ workflowName: 'My Workflow' })
    })

    it('returns false and sets error on failure', async () => {
      ;(window.api.recording.start as ReturnType<typeof vi.fn>).mockResolvedValue({
        success: false,
        error: 'No screen recording permission',
      })

      const result = await useWorkflowStore.getState().startWorkflow()

      expect(result).toBe(false)
      expect(useWorkflowStore.getState().error).toBe('No screen recording permission')
    })

    it('handles exceptions', async () => {
      ;(window.api.recording.start as ReturnType<typeof vi.fn>).mockRejectedValue(
        new Error('API crashed')
      )

      const result = await useWorkflowStore.getState().startWorkflow()

      expect(result).toBe(false)
      expect(useWorkflowStore.getState().error).toBe('API crashed')
    })
  })

  describe('stopWorkflow', () => {
    it('calls recording.stop on the API', async () => {
      ;(window.api.recording.stop as ReturnType<typeof vi.fn>).mockResolvedValue({
        success: true,
      })
      ;(window.api.storage.workflowSessions.list as ReturnType<typeof vi.fn>).mockResolvedValue([])
      ;(window.api.storage.workflowSessions.getActive as ReturnType<typeof vi.fn>).mockResolvedValue(null)

      const result = await useWorkflowStore.getState().stopWorkflow()

      expect(result).toBe(true)
      expect(window.api.recording.stop).toHaveBeenCalled()
    })

    it('returns false on failure', async () => {
      ;(window.api.recording.stop as ReturnType<typeof vi.fn>).mockResolvedValue({
        success: false,
        error: 'Not recording',
      })

      const result = await useWorkflowStore.getState().stopWorkflow()

      expect(result).toBe(false)
      expect(useWorkflowStore.getState().error).toBe('Not recording')
    })
  })

  describe('event handlers', () => {
    it('handleNewAnalysis increments analysis count', () => {
      useWorkflowStore.setState({
        activeWorkflow: {
          id: 'wf-1',
          name: 'Test',
          status: 'recording',
          startedAt: Date.now(),
          captureCount: 0,
          analysisCount: 2,
          aiStatus: 'idle',
        },
      })

      useWorkflowStore.getState().handleNewAnalysis({
        id: 'a-1',
        captureId: 'c-1',
        position: 1,
        rawResponse: '{}',
        understanding: 'test',
        confidence: 0.9,
        understandingChanged: true,
        inputContext: { captureIds: [], totalCaptures: 1, sessionElapsed: '10s' },
        latencyMs: 500,
        tokensUsed: { input: 100, output: 50, total: 150 },
        createdAt: Date.now(),
      })

      expect(useWorkflowStore.getState().activeWorkflow?.analysisCount).toBe(3)
    })

    it('handleAiStatusChange updates active workflow AI status', () => {
      useWorkflowStore.setState({
        activeWorkflow: {
          id: 'wf-1',
          name: 'Test',
          status: 'recording',
          startedAt: Date.now(),
          captureCount: 0,
          analysisCount: 0,
          aiStatus: 'idle',
        },
      })

      useWorkflowStore.getState().handleAiStatusChange('analyzing')

      expect(useWorkflowStore.getState().activeWorkflow?.aiStatus).toBe('analyzing')
    })

    it('handleSessionError sets error and resets AI status', () => {
      useWorkflowStore.setState({
        activeWorkflow: {
          id: 'wf-1',
          name: 'Test',
          status: 'recording',
          startedAt: Date.now(),
          captureCount: 0,
          analysisCount: 0,
          aiStatus: 'analyzing',
        },
      })

      useWorkflowStore.getState().handleSessionError({
        sessionId: 'wf-1',
        error: 'AI processing failed',
      })

      expect(useWorkflowStore.getState().activeWorkflow?.aiStatus).toBe('idle')
      expect(useWorkflowStore.getState().error).toBe('AI processing failed')
    })

    it('handleNewAnalysis returns null when no active workflow', () => {
      useWorkflowStore.getState().handleNewAnalysis({
        id: 'a-1',
        captureId: 'c-1',
        position: 1,
        rawResponse: '{}',
        understanding: 'test',
        confidence: 0.9,
        understandingChanged: true,
        inputContext: { captureIds: [], totalCaptures: 1, sessionElapsed: '10s' },
        latencyMs: 500,
        tokensUsed: { input: 100, output: 50, total: 150 },
        createdAt: Date.now(),
      })

      expect(useWorkflowStore.getState().activeWorkflow).toBeNull()
    })
  })

  describe('clearError', () => {
    it('clears the error message', () => {
      useWorkflowStore.setState({ error: 'Some error' })
      useWorkflowStore.getState().clearError()
      expect(useWorkflowStore.getState().error).toBeNull()
    })
  })

  describe('reset', () => {
    it('resets all state to defaults', () => {
      useWorkflowStore.setState({
        activeWorkflow: {
          id: 'wf-1',
          name: 'Test',
          status: 'recording',
          startedAt: Date.now(),
          captureCount: 5,
          analysisCount: 3,
          aiStatus: 'analyzing',
        },
        recentWorkflows: [
          {
            id: 'wf-2',
            name: 'Old',
            status: 'completed',
            startedAt: Date.now(),
            captureCount: 10,
            analysisCount: 5,
          },
        ],
        isLoading: true,
        error: 'some error',
      })

      useWorkflowStore.getState().reset()

      expect(useWorkflowStore.getState().activeWorkflow).toBeNull()
      expect(useWorkflowStore.getState().recentWorkflows).toEqual([])
      expect(useWorkflowStore.getState().isLoading).toBe(false)
      expect(useWorkflowStore.getState().error).toBeNull()
    })
  })
})
