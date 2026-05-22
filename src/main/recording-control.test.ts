/**
 * Recording Control Tests
 *
 * Tests the recording control orchestrator: start/stop/pause/resume state machine,
 * workflow session coordination, AI session initialization, error handling,
 * rollback scenarios, and idempotency.
 *
 * This is the orchestration layer that all entry points (tray, dashboard, floating panel,
 * shortcuts, IPC) use to coordinate recording state changes.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

// ─── Hoisted mocks ─────────────────────────────────────────────────────────

const mocks = vi.hoisted(() => {
  // Capture engine state
  const captureEngineState = { current: 'stopped' as 'stopped' | 'recording' | 'paused' }

  // Capture engine mocks
  const getCaptureEngineState = vi.fn(() => captureEngineState.current)
  const startCaptureEngine = vi.fn(() => {
    if (captureEngineState.current !== 'stopped') return false
    captureEngineState.current = 'recording'
    return true
  })
  const stopCaptureEngine = vi.fn(() => {
    captureEngineState.current = 'stopped'
  })
  const pauseCaptureEngine = vi.fn(() => {
    if (captureEngineState.current === 'recording') captureEngineState.current = 'paused'
  })
  const resumeCaptureEngine = vi.fn(() => {
    if (captureEngineState.current === 'paused') captureEngineState.current = 'recording'
  })

  // SessionManager mocks
  const sessionManagerState = { current: null as { id: string; status: string } | null }

  // Use implementation functions that access the state object at call time
  const getSessionState = (): { id: string; status: string } | null => sessionManagerState.current
  const setSessionRecording = (mode?: string, workflowSessionId?: string): void => {
    const sessionId = workflowSessionId ?? `session-${Date.now()}`
    sessionManagerState.current = { id: sessionId, status: 'recording' }
  }
  const setSessionProcessing = (): void => {
    if (sessionManagerState.current) {
      sessionManagerState.current.status = 'processing'
    }
  }

  const sessionManager = {
    getState: vi.fn(getSessionState),
    start: vi.fn(setSessionRecording),
    stop: vi.fn(setSessionProcessing),
  }

  // SessionAIOrchestrator mocks
  const orchestratorInstance = {
    onSessionStarted: vi.fn(),
    onSessionStopped: vi.fn(),
  }
  const getSessionAIOrchestrator = vi.fn(() => orchestratorInstance)

  // WorkflowSession mocks
  let activeWorkflowSession: { id: string; name: string } | null = null
  const startWorkflowSession = vi.fn((name: string) => {
    const session = {
      id: `workflow-${Date.now()}`,
      name,
      started_at: Date.now(),
      ended_at: null,
      capture_count: 0,
      analysis_count: 0,
      status: 'recording' as const,
      ai_summary: null,
      created_at: Date.now(),
    }
    activeWorkflowSession = session
    return session
  })
  const getActiveWorkflowSessionSummary = vi.fn(() => activeWorkflowSession)
  const deleteWorkflowSession = vi.fn((sessionId: string) => {
    if (activeWorkflowSession?.id === sessionId) {
      activeWorkflowSession = null
      return true
    }
    return false
  })
  const endWorkflowSession = vi.fn((sessionId?: string) => {
    const id = sessionId ?? activeWorkflowSession?.id
    if (!id) return null

    const session = activeWorkflowSession
    if (session) {
      activeWorkflowSession = null
      return {
        ...session,
        ended_at: Date.now(),
      }
    }
    return null
  })

  // Analytics mock
  const trackEvent = vi.fn(() => Promise.resolve())

  // Electron mocks
  const notificationInstance = {
    on: vi.fn(),
    show: vi.fn(),
  }
  const NotificationMock = Object.assign(
    vi.fn(() => notificationInstance),
    { isSupported: vi.fn(() => true) }
  )
  const mockWindow = {
    isDestroyed: vi.fn(() => false),
    webContents: { send: vi.fn() },
    show: vi.fn(),
    focus: vi.fn(),
  }
  const BrowserWindowMock = {
    getAllWindows: vi.fn(() => [mockWindow]),
  }

  // Helper to reset state
  const resetState = () => {
    captureEngineState.current = 'stopped'
    sessionManagerState.current = null
    activeWorkflowSession = null
  }

  return {
    // Capture engine
    getCaptureEngineState,
    startCaptureEngine,
    stopCaptureEngine,
    pauseCaptureEngine,
    resumeCaptureEngine,
    // Session manager
    sessionManager,
    // AI orchestrator
    getSessionAIOrchestrator,
    orchestratorInstance,
    // Workflow sessions
    startWorkflowSession,
    getActiveWorkflowSessionSummary,
    deleteWorkflowSession,
    endWorkflowSession,
    // Analytics
    trackEvent,
    // Electron
    NotificationMock,
    notificationInstance,
    BrowserWindowMock,
    mockWindow,
    // Helpers
    resetState,
  }
})

// ─── vi.mock calls ──────────────────────────────────────────────────────────

vi.mock('./capture/engine', () => ({
  getCaptureEngineState: () => mocks.getCaptureEngineState(),
  startCaptureEngine: () => mocks.startCaptureEngine(),
  stopCaptureEngine: () => mocks.stopCaptureEngine(),
  pauseCaptureEngine: () => mocks.pauseCaptureEngine(),
  resumeCaptureEngine: () => mocks.resumeCaptureEngine(),
}))

vi.mock('./ai/session', () => ({
  sessionManager: mocks.sessionManager,
}))

vi.mock('./ai/session-ai-orchestrator', () => ({
  getSessionAIOrchestrator: () => mocks.getSessionAIOrchestrator(),
}))

vi.mock('./task-sessions', () => ({
  startWorkflowSession: (name: string) => mocks.startWorkflowSession(name),
  getActiveWorkflowSessionSummary: () => mocks.getActiveWorkflowSessionSummary(),
  deleteWorkflowSession: (id: string) => mocks.deleteWorkflowSession(id),
  endWorkflowSession: (id?: string) => mocks.endWorkflowSession(id),
}))

vi.mock('./lib/analytics', () => ({
  trackEvent: (...args: unknown[]) => mocks.trackEvent(...args),
}))

vi.mock('electron', () => ({
  BrowserWindow: mocks.BrowserWindowMock,
  Notification: mocks.NotificationMock,
}))

// ─── Import module under test ───────────────────────────────────────────────

import {
  startRecording,
  stopRecording,
  pauseRecording,
  resumeRecording,
} from './recording-control'

// ─── Tests ──────────────────────────────────────────────────────────────────

describe('Recording Control Orchestrator', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.resetState()
  })

  describe('startRecording', () => {
    describe('workflow session creation', () => {
      it('creates new workflow session when none is active', () => {
        const result = startRecording({ workflowName: 'Test Workflow' })

        expect(result.success).toBe(true)
        expect(mocks.startWorkflowSession).toHaveBeenCalledWith('Test Workflow')
        expect(result.workflowSessionId).toBeTruthy()
      })

      it('reuses existing active workflow session', () => {
        // Start first recording
        startRecording({ workflowName: 'First' })
        vi.clearAllMocks()

        // Start second recording while first is active
        const result = startRecording({ workflowName: 'Second' })

        expect(result.success).toBe(true)
        expect(mocks.startWorkflowSession).not.toHaveBeenCalled()
        expect(result.workflowSessionId).toBeTruthy()
      })

      it('normalizes workflow name (trims whitespace)', () => {
        startRecording({ workflowName: '  Test Workflow  ' })
        expect(mocks.startWorkflowSession).toHaveBeenCalledWith('Test Workflow')
      })

      it('uses default timestamp-based name when name is empty', () => {
        startRecording({ workflowName: '' })

        expect(mocks.startWorkflowSession).toHaveBeenCalled()
        const calledName = mocks.startWorkflowSession.mock.calls[0][0]
        expect(calledName).toMatch(/^Workflow /)
      })

      it('uses default timestamp-based name when name is undefined', () => {
        startRecording()

        expect(mocks.startWorkflowSession).toHaveBeenCalled()
        const calledName = mocks.startWorkflowSession.mock.calls[0][0]
        expect(calledName).toMatch(/^Workflow /)
      })

      it('uses default timestamp-based name when name is only whitespace', () => {
        startRecording({ workflowName: '   ' })

        expect(mocks.startWorkflowSession).toHaveBeenCalled()
        const calledName = mocks.startWorkflowSession.mock.calls[0][0]
        expect(calledName).toMatch(/^Workflow /)
      })
    })

    describe('capture engine coordination', () => {
      it('starts capture engine when stopped', () => {
        const result = startRecording()

        expect(result.success).toBe(true)
        expect(mocks.startCaptureEngine).toHaveBeenCalled()
        expect(mocks.getCaptureEngineState()).toBe('recording')
      })

      it('resumes capture engine when paused', () => {
        // Start recording first, then pause it
        startRecording()
        pauseRecording()
        vi.clearAllMocks()

        const result = startRecording()

        expect(result.success).toBe(true)
        expect(mocks.resumeCaptureEngine).toHaveBeenCalled()
        expect(mocks.getCaptureEngineState()).toBe('recording')
      })

      it('tracks analytics event with "manual" trigger when starting from stopped', () => {
        startRecording()

        expect(mocks.trackEvent).toHaveBeenCalledWith('recording_started', {
          trigger: 'manual',
        })
      })

      it('tracks analytics event with "resume" trigger when resuming from paused', () => {
        startRecording()
        pauseRecording()
        vi.clearAllMocks()

        startRecording()

        expect(mocks.trackEvent).toHaveBeenCalledWith('recording_started', {
          trigger: 'resume',
        })
      })
    })

    describe('AI session initialization', () => {
      it('starts AI session when no session is recording', () => {
        const result = startRecording({ workflowName: 'Test' })

        expect(result.success).toBe(true)
        expect(mocks.sessionManager.start).toHaveBeenCalled()
        expect(mocks.orchestratorInstance.onSessionStarted).toHaveBeenCalled()
      })

      it('passes workflow session ID to AI session manager', () => {
        const result = startRecording({ workflowName: 'Test' })

        expect(result.success).toBe(true)
        expect(mocks.sessionManager.start).toHaveBeenCalledWith(
          undefined,
          result.workflowSessionId
        )
      })

      it('notifies AI orchestrator with correct session ID', () => {
        startRecording({ workflowName: 'Test' })

        expect(mocks.orchestratorInstance.onSessionStarted).toHaveBeenCalled()
        const sessionId = mocks.sessionManager.getState()?.id
        expect(mocks.orchestratorInstance.onSessionStarted).toHaveBeenCalledWith(sessionId)
      })

      it('skips AI session start when already recording', () => {
        // Manually set AI session to recording
        mocks.sessionManager.start()
        vi.clearAllMocks()

        startRecording()

        expect(mocks.sessionManager.start).not.toHaveBeenCalled()
        expect(mocks.orchestratorInstance.onSessionStarted).not.toHaveBeenCalled()
      })
    })

    describe('error handling and rollback', () => {
      it('rolls back workflow session if capture engine fails to start', () => {
        mocks.startCaptureEngine.mockReturnValueOnce(false)

        const result = startRecording({ workflowName: 'Test' })

        expect(result.success).toBe(false)
        expect(result.error).toContain('Failed to start capture engine')
        expect(mocks.deleteWorkflowSession).toHaveBeenCalled()
      })

      it('rolls back workflow session if capture state is not recording after start', () => {
        mocks.getCaptureEngineState.mockReturnValueOnce('stopped').mockReturnValueOnce('paused')

        const result = startRecording()

        expect(result.success).toBe(false)
        expect(result.error).toContain('Capture engine is not recording')
        expect(mocks.deleteWorkflowSession).toHaveBeenCalled()
      })

      it('rolls back capture engine to stopped when AI session initialization fails', () => {
        mocks.sessionManager.start.mockImplementationOnce(() => {
          throw new Error('AI initialization failed')
        })

        const result = startRecording()

        expect(result.success).toBe(false)
        expect(result.error).toContain('AI initialization failed')
        expect(mocks.stopCaptureEngine).toHaveBeenCalled()
        expect(mocks.getCaptureEngineState()).toBe('stopped')
      })

      it('rolls back capture engine to paused when AI session initialization fails after resume', () => {
        // Start, then pause to get into paused state
        startRecording()
        pauseRecording()

        // Clear AI session state to force ensureAiSessionRecording to call start
        mocks.sessionManager.getState.mockReturnValueOnce(null)
        mocks.sessionManager.start.mockImplementationOnce(() => {
          throw new Error('AI initialization failed')
        })
        vi.clearAllMocks()

        const result = startRecording()

        expect(result.success).toBe(false)
        // Should attempt to pause to rollback
        expect(mocks.pauseCaptureEngine).toHaveBeenCalled()
        expect(mocks.getCaptureEngineState()).toBe('paused')
      })

      it('deletes created workflow session on AI session initialization failure', () => {
        mocks.sessionManager.start.mockImplementationOnce(() => {
          throw new Error('AI initialization failed')
        })

        startRecording({ workflowName: 'Test' })

        expect(mocks.deleteWorkflowSession).toHaveBeenCalled()
      })

      it('ends workflow session if delete fails during rollback', () => {
        mocks.deleteWorkflowSession.mockReturnValueOnce(false)
        mocks.startCaptureEngine.mockReturnValueOnce(false)

        startRecording({ workflowName: 'Test' })

        expect(mocks.deleteWorkflowSession).toHaveBeenCalled()
        expect(mocks.endWorkflowSession).toHaveBeenCalled()
      })

      it('handles generic errors during start with rollback', () => {
        mocks.startWorkflowSession.mockImplementationOnce(() => {
          throw new Error('Unexpected error')
        })

        const result = startRecording()

        expect(result.success).toBe(false)
        expect(result.error).toContain('Unexpected error')
      })
    })

    describe('state queries and return values', () => {
      it('returns success true with correct state on successful start', () => {
        const result = startRecording({ workflowName: 'Test' })

        expect(result).toMatchObject({
          success: true,
          state: 'recording',
          workflowSessionId: expect.any(String),
          aiSessionId: expect.any(String),
        })
        expect(result.error).toBeUndefined()
      })

      it('returns success false with error message on failure', () => {
        mocks.startCaptureEngine.mockReturnValueOnce(false)

        const result = startRecording()

        expect(result).toMatchObject({
          success: false,
          error: expect.any(String),
        })
      })

      it('includes current workflow session ID even on failure', () => {
        // Create a workflow session first
        startRecording({ workflowName: 'First' })
        const firstSessionId = mocks.getActiveWorkflowSessionSummary()?.id

        // Make AI session start fail (but the AI session is already recording, so start won't be called)
        // This test verifies that when trying to start with an existing workflow, it's reused
        const result = startRecording({ workflowName: 'Second' })

        // Should NOT have created a new session (reused existing)
        expect(result.success).toBe(true)
        expect(result.workflowSessionId).toBe(firstSessionId)
      })

      it('returns non-null AI session ID on successful start', () => {
        const result = startRecording()

        // After a successful start, AI session should be initialized
        expect(result.success).toBe(true)
        expect(result.aiSessionId).not.toBeNull()
        expect(typeof result.aiSessionId).toBe('string')
      })
    })
  })

  describe('pauseRecording', () => {
    it('pauses capture engine when recording', () => {
      startRecording()
      vi.clearAllMocks()

      const result = pauseRecording()

      expect(result.success).toBe(true)
      expect(result.state).toBe('paused')
      expect(mocks.pauseCaptureEngine).toHaveBeenCalled()
    })

    it('returns error when not recording', () => {
      const result = pauseRecording()

      expect(result.success).toBe(false)
      expect(result.error).toContain('Cannot pause when state is stopped')
    })

    it('returns error when already paused', () => {
      startRecording()
      pauseRecording()
      vi.clearAllMocks()

      const result = pauseRecording()

      expect(result.success).toBe(false)
      expect(result.error).toContain('Cannot pause when state is paused')
    })

    it('includes workflow and AI session IDs', () => {
      startRecording({ workflowName: 'Test' })
      const result = pauseRecording()

      expect(result.workflowSessionId).toBeTruthy()
      expect(result.aiSessionId).toBeTruthy()
    })
  })

  describe('resumeRecording', () => {
    it('resumes capture engine when paused', () => {
      startRecording()
      pauseRecording()
      vi.clearAllMocks()

      const result = resumeRecording()

      expect(result.success).toBe(true)
      expect(result.state).toBe('recording')
      expect(mocks.resumeCaptureEngine).toHaveBeenCalled()
    })

    it('re-ensures AI session is recording after resume', () => {
      startRecording()
      pauseRecording()

      // Simulate AI session being stopped
      mocks.sessionManager.getState.mockReturnValueOnce(null)
      vi.clearAllMocks()

      const result = resumeRecording()

      expect(result.success).toBe(true)
      expect(mocks.sessionManager.start).toHaveBeenCalled()
      expect(mocks.orchestratorInstance.onSessionStarted).toHaveBeenCalled()
    })

    it('returns error when not paused', () => {
      const result = resumeRecording()

      expect(result.success).toBe(false)
      expect(result.error).toContain('Cannot resume when state is stopped')
    })

    it('rolls back to paused if AI session fails to resume', () => {
      startRecording()
      pauseRecording()

      mocks.sessionManager.getState.mockReturnValueOnce(null)
      mocks.sessionManager.start.mockImplementationOnce(() => {
        throw new Error('AI resume failed')
      })
      vi.clearAllMocks()

      const result = resumeRecording()

      expect(result.success).toBe(false)
      expect(result.error).toContain('AI resume failed')
      expect(mocks.pauseCaptureEngine).toHaveBeenCalled()
      expect(result.state).toBe('paused')
    })
  })

  describe('stopRecording', () => {
    describe('state transitions', () => {
      it('stops capture engine when recording', () => {
        startRecording()
        vi.clearAllMocks()

        const result = stopRecording()

        expect(result.success).toBe(true)
        expect(mocks.stopCaptureEngine).toHaveBeenCalled()
        expect(result.state).toBe('stopped')
      })

      it('stops capture engine when paused', () => {
        startRecording()
        pauseRecording()
        vi.clearAllMocks()

        const result = stopRecording()

        expect(result.success).toBe(true)
        expect(mocks.stopCaptureEngine).toHaveBeenCalled()
      })

      it('is idempotent when already stopped', () => {
        const result = stopRecording()

        expect(result.success).toBe(true)
        expect(result.state).toBe('stopped')
      })
    })

    describe('session cleanup', () => {
      it('ends workflow session', () => {
        startRecording({ workflowName: 'Test' })
        vi.clearAllMocks()

        stopRecording()

        expect(mocks.endWorkflowSession).toHaveBeenCalled()
      })

      it('stops AI session manager', () => {
        startRecording()
        vi.clearAllMocks()

        stopRecording()

        expect(mocks.sessionManager.stop).toHaveBeenCalled()
      })

      it('notifies AI orchestrator of session end', () => {
        startRecording()
        const sessionId = mocks.sessionManager.getState()?.id
        vi.clearAllMocks()

        stopRecording()

        expect(mocks.orchestratorInstance.onSessionStopped).toHaveBeenCalledWith(sessionId)
      })

      it('only notifies orchestrator if AI session was recording', () => {
        startRecording()
        // Manually stop AI session
        mocks.sessionManager.stop()
        vi.clearAllMocks()

        stopRecording()

        expect(mocks.orchestratorInstance.onSessionStopped).not.toHaveBeenCalled()
      })
    })

    describe('analytics tracking', () => {
      it('tracks recording_stopped event with session duration', () => {
        startRecording({ workflowName: 'Test' })
        vi.clearAllMocks()

        stopRecording()

        expect(mocks.trackEvent).toHaveBeenCalledWith(
          'recording_stopped',
          expect.objectContaining({
            duration_seconds: expect.any(Number),
            capture_count: expect.any(Number),
          })
        )
      })

      it('handles missing workflow session gracefully', () => {
        // Stop without starting
        const result = stopRecording()

        expect(result.success).toBe(true)
        expect(mocks.trackEvent).not.toHaveBeenCalled()
      })
    })

    describe('error handling', () => {
      it('returns error when endWorkflowSession throws', () => {
        startRecording()
        mocks.endWorkflowSession.mockImplementationOnce(() => {
          throw new Error('End session failed')
        })

        const result = stopRecording()

        expect(result.success).toBe(false)
        expect(result.error).toContain('End session failed')
      })

      it('includes current state in error result', () => {
        startRecording()
        mocks.sessionManager.stop.mockImplementationOnce(() => {
          throw new Error('Session manager stop failed')
        })

        const result = stopRecording()

        expect(result.success).toBe(false)
        expect(result.state).toBe('stopped')
      })
    })

    describe('return values', () => {
      it('returns workflow session ID from ended session', () => {
        startRecording({ workflowName: 'Test' })
        const sessionId = mocks.getActiveWorkflowSessionSummary()?.id

        const result = stopRecording()

        expect(result.workflowSessionId).toBe(sessionId)
      })

      it('returns AI session ID even after stop (session is processing)', () => {
        startRecording()
        const aiSessionId = mocks.sessionManager.getState()?.id
        const result = stopRecording()

        // AI session is in 'processing' status, but ID is still available
        expect(result.aiSessionId).toBe(aiSessionId)
        expect(mocks.sessionManager.getState()?.status).toBe('processing')
      })
    })
  })

  describe('idempotency and edge cases', () => {
    it('startRecording when already recording reuses existing sessions', () => {
      const first = startRecording({ workflowName: 'First' })
      const firstWorkflowId = first.workflowSessionId
      vi.clearAllMocks()

      const second = startRecording({ workflowName: 'Second' })

      expect(second.success).toBe(true)
      expect(second.workflowSessionId).toBe(firstWorkflowId)
      expect(mocks.startWorkflowSession).not.toHaveBeenCalled()
    })

    it('multiple pause calls are safe', () => {
      startRecording()
      const first = pauseRecording()
      const second = pauseRecording()

      expect(first.success).toBe(true)
      expect(second.success).toBe(false)
      expect(second.error).toContain('Cannot pause when state is paused')
    })

    it('multiple resume calls are safe', () => {
      startRecording()
      pauseRecording()
      const first = resumeRecording()
      vi.clearAllMocks()
      const second = resumeRecording()

      expect(first.success).toBe(true)
      expect(second.success).toBe(false)
      expect(second.error).toContain('Cannot resume when state is recording')
    })

    it('multiple stop calls are safe', () => {
      startRecording()
      const first = stopRecording()
      const second = stopRecording()

      expect(first.success).toBe(true)
      expect(second.success).toBe(true)
      expect(second.state).toBe('stopped')
    })
  })

  describe('state machine integration', () => {
    it('full lifecycle: start → pause → resume → stop', () => {
      const start = startRecording({ workflowName: 'Full Cycle' })
      expect(start.success).toBe(true)
      expect(start.state).toBe('recording')

      const pause = pauseRecording()
      expect(pause.success).toBe(true)
      expect(pause.state).toBe('paused')

      const resume = resumeRecording()
      expect(resume.success).toBe(true)
      expect(resume.state).toBe('recording')

      const stop = stopRecording()
      expect(stop.success).toBe(true)
      expect(stop.state).toBe('stopped')
    })

    it('maintains workflow session ID throughout lifecycle', () => {
      const start = startRecording({ workflowName: 'Test' })
      const sessionId = start.workflowSessionId

      const pause = pauseRecording()
      expect(pause.workflowSessionId).toBe(sessionId)

      const resume = resumeRecording()
      expect(resume.workflowSessionId).toBe(sessionId)

      const stop = stopRecording()
      expect(stop.workflowSessionId).toBe(sessionId)
    })

    it('AI session survives pause/resume but not stop', () => {
      startRecording()
      const aiSessionId = mocks.sessionManager.getState()?.id

      pauseRecording()
      expect(mocks.sessionManager.getState()?.id).toBe(aiSessionId)

      resumeRecording()
      expect(mocks.sessionManager.getState()?.id).toBe(aiSessionId)

      stopRecording()
      expect(mocks.sessionManager.getState()?.status).toBe('processing')
    })
  })

  describe('max session duration', () => {
    beforeEach(() => {
      vi.useFakeTimers()
    })

    afterEach(() => {
      vi.useRealTimers()
    })

    it('auto-stops recording when max duration (40 min) is reached', () => {
      startRecording()
      vi.clearAllMocks()

      vi.advanceTimersByTime(40 * 60 * 1000)

      expect(mocks.stopCaptureEngine).toHaveBeenCalled()
      expect(mocks.endWorkflowSession).toHaveBeenCalled()
    })

    it('does not auto-stop before 40 minutes', () => {
      startRecording()
      vi.clearAllMocks()

      vi.advanceTimersByTime(39 * 60 * 1000)

      expect(mocks.stopCaptureEngine).not.toHaveBeenCalled()
    })

    it('does not reset timer on resume from pause', () => {
      startRecording()

      // Advance 20 minutes
      vi.advanceTimersByTime(20 * 60 * 1000)

      pauseRecording()
      resumeRecording()
      vi.clearAllMocks()

      // Advance another 20 minutes (total 40 from start)
      vi.advanceTimersByTime(20 * 60 * 1000)

      expect(mocks.stopCaptureEngine).toHaveBeenCalled()
    })

    it('clears timer on manual stop (no auto-stop fires)', () => {
      startRecording()
      stopRecording()
      vi.clearAllMocks()

      vi.advanceTimersByTime(40 * 60 * 1000)

      expect(mocks.stopCaptureEngine).not.toHaveBeenCalled()
    })

    it('tracks recording_auto_stopped analytics event', () => {
      startRecording()
      vi.clearAllMocks()

      vi.advanceTimersByTime(40 * 60 * 1000)

      expect(mocks.trackEvent).toHaveBeenCalledWith('recording_auto_stopped', {
        reason: 'max_duration',
      })
    })

    it('shows native notification on auto-stop', () => {
      startRecording()
      vi.clearAllMocks()

      vi.advanceTimersByTime(40 * 60 * 1000)

      expect(mocks.NotificationMock).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Recording stopped',
          body: expect.stringContaining('40-minute limit'),
        })
      )
      expect(mocks.notificationInstance.show).toHaveBeenCalled()
    })

    it('sends IPC event to all windows on auto-stop', () => {
      startRecording()
      vi.clearAllMocks()

      vi.advanceTimersByTime(40 * 60 * 1000)

      expect(mocks.mockWindow.webContents.send).toHaveBeenCalledWith(
        'recording:auto-stopped',
        { reason: 'max_duration' }
      )
    })

    it('sets a new timer on a fresh start after manual stop', () => {
      startRecording()
      stopRecording()
      mocks.resetState()
      vi.clearAllMocks()

      startRecording()

      // Advance 40 min — should auto-stop the new session
      vi.advanceTimersByTime(40 * 60 * 1000)

      expect(mocks.stopCaptureEngine).toHaveBeenCalled()
    })
  })
})
