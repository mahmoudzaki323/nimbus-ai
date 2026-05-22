/**
 * Session Manager Tests
 *
 * Tests the SessionManager singleton: session lifecycle (start→stop→complete/error),
 * capture/analysis accumulation, processing session archival, and DB persistence.
 * Reliability-critical — state corruption can lose session data.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest'

// Mock Electron
const mockSend = vi.fn()
vi.mock('electron', () => ({
  BrowserWindow: {
    getAllWindows: vi.fn(() => [
      { webContents: { send: mockSend }, isDestroyed: () => false },
    ]),
  },
}))

// Mock database
const mockDb = {
  createWorkflow: vi.fn(),
  getWorkflow: vi.fn(() => ({ id: 'test' })),
  updateWorkflow: vi.fn(),
  createAnalysis: vi.fn(),
  getSetting: vi.fn(() => null),
}

vi.mock('../storage/database', () => mockDb)

import type { CaptureReference, AnalysisRecord, AnsweredQuestion } from '../../shared/types'

// We need to re-import sessionManager fresh each test
// Since it's a singleton, we access it via the module
let sessionManager: typeof import('./session')['sessionManager']

// ============================================================================
// Helpers
// ============================================================================

function makeCapture(overrides: Partial<CaptureReference> = {}): CaptureReference {
  return {
    id: `cap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    position: 1,
    timestamp: Date.now(),
    screenshotPath: '/tmp/test.webp',
    activeApp: { bundleId: 'com.test', name: 'Test', windowTitle: 'Test Window' },
    triggerType: 'periodic',
    screenDimensions: { width: 1920, height: 1080, scale: 2 },
    screenshotHash: 'hash123',
    ...overrides,
  }
}

function makeAnalysis(overrides: Partial<AnalysisRecord> = {}): AnalysisRecord {
  return {
    id: `analysis-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    captureId: 'cap-1',
    position: 1,
    rawResponse: '{}',
    understanding: 'User is testing',
    confidence: 0.8,
    understandingChanged: true,
    inputContext: { captureIds: ['cap-1'], totalCaptures: 1, sessionElapsed: '30s' },
    latencyMs: 500,
    tokensUsed: { input: 100, output: 50, total: 150 },
    createdAt: Date.now(),
    ...overrides,
  }
}

// ============================================================================
// Tests
// ============================================================================

describe('SessionManager', () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    mockDb.getWorkflow.mockReturnValue({ id: 'test' })
    // Re-import to get a fresh module (singleton resets)
    vi.resetModules()
    // Re-setup mocks after resetModules
    vi.doMock('electron', () => ({
      BrowserWindow: {
        getAllWindows: vi.fn(() => [
          { webContents: { send: mockSend }, isDestroyed: () => false },
        ]),
      },
    }))
    vi.doMock('../storage/database', () => mockDb)
    const mod = await import('./session')
    sessionManager = mod.sessionManager
  })

  describe('start', () => {
    it('creates a new session in recording state', () => {
      const state = sessionManager.start('curious')
      expect(state.status).toBe('recording')
      expect(state.captureCount).toBe(0)
      expect(state.analysisCount).toBe(0)
      expect(state.captures).toEqual([])
      expect(state.analyses).toEqual([])
      expect(state.questionMode).toBe('curious')
    })

    it('persists workflow to database', () => {
      sessionManager.start('curious')
      expect(mockDb.createWorkflow).toHaveBeenCalledTimes(1)
      expect(mockDb.createWorkflow).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'recording',
        })
      )
    })

    it('sends session:started IPC event', () => {
      const state = sessionManager.start('curious')
      expect(mockSend).toHaveBeenCalledWith('session:started', { sessionId: state.id })
    })

    it('throws when starting while recording is active', () => {
      sessionManager.start('curious')
      expect(() => sessionManager.start('curious')).toThrow(
        'A recording session is already active'
      )
    })

    it('uses provided workflowSessionId', () => {
      const state = sessionManager.start('curious', 'custom-id-123')
      expect(state.id).toBe('custom-id-123')
    })

    it('reads question mode from settings when not provided', () => {
      mockDb.getSetting.mockReturnValueOnce('interactive')
      const state = sessionManager.start()
      expect(state.questionMode).toBe('interactive')
    })

    it('defaults to curious when setting is invalid', () => {
      mockDb.getSetting.mockReturnValueOnce('invalid')
      const state = sessionManager.start()
      expect(state.questionMode).toBe('curious')
    })

    it('throws if workflow creation fails', () => {
      mockDb.createWorkflow.mockImplementationOnce(() => {
        throw new Error('DB write error')
      })
      expect(() => sessionManager.start('curious')).toThrow('Cannot start session')
    })

    it('throws if workflow verification fails', () => {
      mockDb.getWorkflow.mockReturnValueOnce(null)
      expect(() => sessionManager.start('curious')).toThrow('Cannot start session')
    })
  })

  describe('addCapture', () => {
    it('adds capture and increments count', () => {
      sessionManager.start('curious')
      const capture = makeCapture()
      sessionManager.addCapture(capture)

      const state = sessionManager.getState()
      expect(state?.captureCount).toBe(1)
      expect(state?.captures).toHaveLength(1)
    })

    it('updates workflow in database', () => {
      sessionManager.start('curious')
      sessionManager.addCapture(makeCapture())
      expect(mockDb.updateWorkflow).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ capture_count: 1 })
      )
    })

    it('does nothing when no active recording session', () => {
      sessionManager.addCapture(makeCapture())
      // Should not throw, just warn
      expect(mockDb.updateWorkflow).not.toHaveBeenCalled()
    })

    it('skips if workflow not found in DB', () => {
      sessionManager.start('curious')
      vi.clearAllMocks()
      mockDb.getWorkflow.mockReturnValueOnce(null)
      sessionManager.addCapture(makeCapture())
      expect(mockDb.updateWorkflow).not.toHaveBeenCalled()
    })
  })

  describe('addAnalysis', () => {
    it('adds analysis and updates counts', () => {
      sessionManager.start('curious')
      const analysis = makeAnalysis()
      sessionManager.addAnalysis(analysis)

      const state = sessionManager.getState()
      expect(state?.analysisCount).toBe(1)
      expect(state?.analyses).toHaveLength(1)
      expect(state?.totalTokensUsed).toBe(150)
    })

    it('persists analysis to database', () => {
      sessionManager.start('curious')
      sessionManager.addAnalysis(makeAnalysis({ id: 'a-1' }))
      expect(mockDb.createAnalysis).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'a-1' })
      )
    })

    it('sends ai:newAnalysis IPC event', () => {
      sessionManager.start('curious')
      const analysis = makeAnalysis()
      sessionManager.addAnalysis(analysis)
      expect(mockSend).toHaveBeenCalledWith('ai:newAnalysis', analysis)
    })

    it('does nothing without active session', () => {
      sessionManager.addAnalysis(makeAnalysis())
      expect(mockDb.createAnalysis).not.toHaveBeenCalled()
    })
  })

  describe('addAnsweredQuestion', () => {
    it('adds answered question to session state', () => {
      sessionManager.start('curious')
      const question: AnsweredQuestion = {
        questionId: 'q-1',
        questionText: 'What are you doing?',
        answer: 'Testing',
        answeredAt: Date.now(),
      }
      sessionManager.addAnsweredQuestion(question)

      const state = sessionManager.getState()
      expect(state?.answeredQuestions).toHaveLength(1)
      expect(state?.answeredQuestions[0].answer).toBe('Testing')
    })
  })

  describe('stop', () => {
    it('sets status to processing', () => {
      sessionManager.start('curious')
      sessionManager.stop()

      const state = sessionManager.getState()
      expect(state?.status).toBe('processing')
      expect(state?.endedAt).toBeDefined()
    })

    it('updates workflow status in database', () => {
      sessionManager.start('curious')
      sessionManager.stop()
      expect(mockDb.updateWorkflow).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ status: 'processing' })
      )
    })

    it('sends session:processing IPC event', () => {
      sessionManager.start('curious')
      sessionManager.stop()
      expect(mockSend).toHaveBeenCalledWith(
        'session:processing',
        expect.objectContaining({ sessionId: expect.any(String) })
      )
    })

    it('does nothing when no active recording session', () => {
      sessionManager.stop()
      // Should not throw
      expect(mockDb.updateWorkflow).not.toHaveBeenCalled()
    })
  })

  describe('complete', () => {
    it('sets status to completed with summary', () => {
      sessionManager.start('curious')
      sessionManager.stop()
      sessionManager.complete({
        summary: 'Session completed',
        taskCount: 2,
        platformCount: 1,
      })

      const state = sessionManager.getState()
      expect(state?.status).toBe('completed')
    })

    it('persists summary to database', () => {
      sessionManager.start('curious')
      sessionManager.stop()
      sessionManager.complete({
        summary: 'Done',
        taskCount: 1,
        platformCount: 1,
      })
      expect(mockDb.updateWorkflow).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          status: 'completed',
          summary: 'Done',
        })
      )
    })

    it('sends session:completed IPC event', () => {
      sessionManager.start('curious')
      const state = sessionManager.getState()!
      sessionManager.stop()
      sessionManager.complete({
        summary: 'Done',
        taskCount: 1,
        platformCount: 1,
      })
      expect(mockSend).toHaveBeenCalledWith(
        'session:completed',
        expect.objectContaining({ sessionId: state.id })
      )
    })
  })

  describe('error', () => {
    it('sets status to error with message', () => {
      sessionManager.start('curious')
      sessionManager.stop()
      sessionManager.error('Something went wrong')

      const state = sessionManager.getState()
      expect(state?.status).toBe('error')
      expect(state?.errorMessage).toBe('Something went wrong')
    })

    it('persists error to database', () => {
      sessionManager.start('curious')
      sessionManager.stop()
      sessionManager.error('AI failed')
      expect(mockDb.updateWorkflow).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          status: 'error',
          error_message: 'AI failed',
        })
      )
    })
  })

  describe('getState / isActive', () => {
    it('returns null when no session', () => {
      expect(sessionManager.getState()).toBeNull()
    })

    it('returns a copy (not reference) of state', () => {
      sessionManager.start('curious')
      const state1 = sessionManager.getState()
      const state2 = sessionManager.getState()
      expect(state1).not.toBe(state2)
      expect(state1).toEqual(state2)
    })

    it('isActive returns true only during recording', () => {
      expect(sessionManager.isActive()).toBe(false)

      sessionManager.start('curious')
      expect(sessionManager.isActive()).toBe(true)

      sessionManager.stop()
      expect(sessionManager.isActive()).toBe(false)
    })
  })

  describe('getLatestAnalysis', () => {
    it('returns null when no session', () => {
      expect(sessionManager.getLatestAnalysis()).toBeNull()
    })

    it('returns null when no analyses', () => {
      sessionManager.start('curious')
      expect(sessionManager.getLatestAnalysis()).toBeNull()
    })

    it('returns the last analysis added', () => {
      sessionManager.start('curious')
      sessionManager.addAnalysis(makeAnalysis({ id: 'a-1', understanding: 'first' }))
      sessionManager.addAnalysis(makeAnalysis({ id: 'a-2', understanding: 'second' }))

      const latest = sessionManager.getLatestAnalysis()
      expect(latest?.understanding).toBe('second')
    })
  })

  describe('getSessionState', () => {
    it('returns active session by id', () => {
      const state = sessionManager.start('curious')
      const retrieved = sessionManager.getSessionState(state.id)
      expect(retrieved?.id).toBe(state.id)
    })

    it('returns null for unknown session id', () => {
      sessionManager.start('curious')
      expect(sessionManager.getSessionState('non-existent')).toBeNull()
    })
  })

  describe('restoreWorkflow', () => {
    it('restores a workflow as active session', () => {
      const restored = sessionManager.restoreWorkflow({
        id: 'restored-1',
        started_at: Date.now() - 60000,
        capture_count: 10,
        analysis_count: 3,
      })

      expect(restored).not.toBeNull()
      expect(restored?.id).toBe('restored-1')
      expect(restored?.captureCount).toBe(10)
    })

    it('returns existing state if already active', () => {
      const state = sessionManager.start('curious')
      const restored = sessionManager.restoreWorkflow({
        id: state.id,
        started_at: Date.now(),
      })
      expect(restored?.id).toBe(state.id)
    })
  })

  describe('setSessionRuntimeData', () => {
    it('hydrates captures and analyses for active session', () => {
      const state = sessionManager.start('curious')
      const captures = [makeCapture(), makeCapture()]
      const analyses = [makeAnalysis()]

      sessionManager.setSessionRuntimeData(state.id, {
        captures,
        analyses,
      })

      const updated = sessionManager.getState()
      expect(updated?.captureCount).toBe(2)
      expect(updated?.analysisCount).toBe(1)
    })
  })

  describe('processing session archival', () => {
    it('allows new session to start when previous is processing', () => {
      sessionManager.start('curious')
      sessionManager.stop()
      // Previous session is now "processing"
      // Starting a new session should archive the old one
      const state2 = sessionManager.start('curious')
      expect(state2.status).toBe('recording')
    })
  })
})
