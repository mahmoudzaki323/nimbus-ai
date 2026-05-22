/**
 * Workflow Recovery Tests
 *
 * Tests the workflow recovery state machine that handles stuck workflows after crashes.
 * Covers all 8+ decision paths in `detectRecoveryState` and 3 recovery actions.
 * Reliability-critical — incorrect recovery can corrupt task data or lose session work.
 */

import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest'
import type { LocalWorkflow } from './storage/types'

// ============================================================================
// Mocks
// ============================================================================

// Mock storage/database
vi.mock('./storage/database', () => ({
  getCaptureCountForWorkflow: vi.fn(),
  getAnalysisCountForWorkflow: vi.fn(),
  getProcessingWorkflows: vi.fn(),
  getRecordingWorkflows: vi.fn(),
  endTaskSessionIfOpen: vi.fn(),
  updateWorkflow: vi.fn(),
  getDatabase: vi.fn(),
  getCapturesForWorkflow: vi.fn(),
  getAnalysesForWorkflow: vi.fn(),
  getQuestionsForWorkflow: vi.fn(),
}))

// Mock AI session
vi.mock('./ai/session', () => ({
  sessionManager: {
    restoreWorkflow: vi.fn(),
    setSessionRuntimeData: vi.fn(),
    isActive: vi.fn(() => false),
  },
}))

// Mock AI service
vi.mock('./ai/session-ai-service', () => ({
  getSessionAIService: vi.fn(() => ({
    initializeApiKey: vi.fn(),
    start: vi.fn(),
    processSessionEnd: vi.fn(),
  })),
}))

// Mock fs/promises
vi.mock('fs/promises', () => ({
  readFile: vi.fn(),
}))

// Mock screen capture
vi.mock('./capture/screen-capture', () => ({
  calculateFrameHash: vi.fn(),
  getScreenDimensions: vi.fn(),
}))

// Mock encryption
vi.mock('./storage/encryption', () => ({
  decryptIfNeeded: vi.fn((data) => data),
}))

// ============================================================================
// Import module under test (AFTER mocks)
// ============================================================================

import {
  detectRecoveryState,
  recoverWorkflow,
  runWorkflowRecovery,
  isWorkflowRecovered,
  getRecoveryInProgress,
  type RecoveryAction,
  type RecoveryState,
} from './workflow-recovery'

// Import mocked modules to get mock functions
import * as database from './storage/database'
import { sessionManager } from './ai/session'
import { getSessionAIService } from './ai/session-ai-service'
import { readFile } from 'fs/promises'
import { calculateFrameHash, getScreenDimensions } from './capture/screen-capture'
import { decryptIfNeeded } from './storage/encryption'

// Get mock functions
const mockGetCaptureCount = vi.mocked(database.getCaptureCountForWorkflow)
const mockGetAnalysisCount = vi.mocked(database.getAnalysisCountForWorkflow)
const mockGetProcessingWorkflows = vi.mocked(database.getProcessingWorkflows)
const mockGetRecordingWorkflows = vi.mocked(database.getRecordingWorkflows)
const mockEndTaskSessionIfOpen = vi.mocked(database.endTaskSessionIfOpen)
const mockUpdateWorkflow = vi.mocked(database.updateWorkflow)
const mockGetDatabase = vi.mocked(database.getDatabase)
const mockGetCapturesForWorkflow = vi.mocked(database.getCapturesForWorkflow)
const mockGetAnalysesForWorkflow = vi.mocked(database.getAnalysesForWorkflow)
const mockGetQuestionsForWorkflow = vi.mocked(database.getQuestionsForWorkflow)

const mockSessionManager = vi.mocked(sessionManager)
const mockGetSessionAIService = vi.mocked(getSessionAIService)
const mockReadFile = vi.mocked(readFile)
const mockCalculateFrameHash = vi.mocked(calculateFrameHash)
const mockGetScreenDimensions = vi.mocked(getScreenDimensions)
const mockDecryptIfNeeded = vi.mocked(decryptIfNeeded)

// ============================================================================
// Test Helpers
// ============================================================================

function makeWorkflow(overrides: Partial<LocalWorkflow> = {}): LocalWorkflow {
  return {
    id: `workflow-${Math.random().toString(36).slice(2, 8)}`,
    status: 'processing',
    started_at: Date.now() - 60000, // 1 min ago
    ended_at: Date.now() - 30000, // 30s ago
    capture_count: 10,
    analysis_count: 5,
    total_tokens_used: 1000,
    summary: null,
    error_message: null,
    sync_status: 'pending',
    created_at: Date.now() - 60000,
    prompt_b_rerun: 0,
    ...overrides,
  }
}

function expectAction(state: RecoveryState, action: RecoveryAction, reasonMatch?: string) {
  expect(state.action).toBe(action)
  if (reasonMatch) {
    expect(state.reason).toContain(reasonMatch)
  }
}

// ============================================================================
// Tests
// ============================================================================

describe('WorkflowRecovery', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()

    // Default mocks
    mockGetCaptureCount.mockReturnValue(10)
    mockGetAnalysisCount.mockReturnValue(5)
    mockGetScreenDimensions.mockReturnValue({ width: 1920, height: 1080, scale: 2 })
    mockCalculateFrameHash.mockReturnValue('hash123')
    mockReadFile.mockResolvedValue(Buffer.from('fake-image'))
    mockGetCapturesForWorkflow.mockReturnValue([])
    mockGetAnalysesForWorkflow.mockReturnValue([])
    mockGetQuestionsForWorkflow.mockReturnValue([])

    mockGetRecordingWorkflows.mockReturnValue([])
    mockSessionManager.isActive.mockReturnValue(false)

    // Mock database prepare/get for task_executions check
    const mockPrepare = vi.fn(() => ({
      get: vi.fn(() => ({ count: 0 })),
    }))
    mockGetDatabase.mockReturnValue({
      prepare: mockPrepare,
    } as any)

    // Mock session restoration
    mockSessionManager.restoreWorkflow.mockReturnValue({
      id: 'test-workflow',
      questionMode: 'curious',
    })

    // Mock AI service
    const mockAiService = {
      initializeApiKey: vi.fn().mockResolvedValue(undefined),
      start: vi.fn().mockResolvedValue(undefined),
      processSessionEnd: vi.fn().mockResolvedValue(undefined),
    }
    mockGetSessionAIService.mockReturnValue(mockAiService as any)
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.clearAllTimers()
  })

  // ==========================================================================
  // State Detection Tests
  // ==========================================================================

  describe('detectRecoveryState', () => {
    describe('data corruption detection', () => {
      it('detects workflow stuck with 0 captures but DB reports captures exist', () => {
        const workflow = makeWorkflow({ capture_count: 10 })
        mockGetCaptureCount.mockReturnValue(0)
        mockGetAnalysisCount.mockReturnValue(5)

        const state = detectRecoveryState(workflow)

        expectAction(state, 'mark_error', 'data corruption')
        expect(state.details).toEqual({
          expectedCaptures: 10,
          actualCaptures: 0,
        })
      })

      it('detects workflow with captures but 0 analyses', () => {
        const workflow = makeWorkflow({ capture_count: 10 })
        mockGetCaptureCount.mockReturnValue(10)
        mockGetAnalysisCount.mockReturnValue(0)

        const state = detectRecoveryState(workflow)

        expectAction(state, 'mark_error', 'Missing analyses')
        expect(state.captureCount).toBe(10)
        expect(state.analysisCount).toBe(0)
        expect(state.details).toEqual({ missingAnalyses: 10 })
      })
    })

    describe('staleness detection', () => {
      it('detects stale workflow ready for Prompt B (analyses complete, bypasses staleness check)', () => {
        // NOTE: When a workflow has enough analyses, it triggers "prompt_b_complete"
        // BEFORE checking staleness. Staleness only matters if there's corruption.
        const thirtyOneMinAgo = Date.now() - 31 * 60 * 1000
        const workflow = makeWorkflow({
          started_at: thirtyOneMinAgo,
          ended_at: thirtyOneMinAgo,
          analysis_count: 5,
        })
        mockGetCaptureCount.mockReturnValue(10)
        mockGetAnalysisCount.mockReturnValue(5)

        const state = detectRecoveryState(workflow)

        // Priority is Prompt B readiness, not staleness
        expectAction(state, 'prompt_b_complete', 'Need to run Prompt B')
      })

      it('marks stale workflow with no captures as error (corruption check first)', () => {
        const thirtyOneMinAgo = Date.now() - 31 * 60 * 1000
        const workflow = makeWorkflow({
          started_at: thirtyOneMinAgo,
          ended_at: thirtyOneMinAgo,
          capture_count: 10, // workflow thinks it has captures
        })
        mockGetCaptureCount.mockReturnValue(0) // but DB has none
        mockGetAnalysisCount.mockReturnValue(0)

        const state = detectRecoveryState(workflow)

        // Corruption check happens before staleness
        expectAction(state, 'mark_error', 'data corruption')
      })

      it('marks stale workflow with captures but no analyses as error', () => {
        const thirtyOneMinAgo = Date.now() - 31 * 60 * 1000
        const workflow = makeWorkflow({
          started_at: thirtyOneMinAgo,
          ended_at: thirtyOneMinAgo,
          capture_count: 10,
        })
        mockGetCaptureCount.mockReturnValue(10)
        mockGetAnalysisCount.mockReturnValue(0)

        const state = detectRecoveryState(workflow)

        // Missing analyses check happens before staleness
        expectAction(state, 'mark_error', 'Missing analyses')
      })

      it('detects truly stale workflow ready for Prompt B (has >= MIN_ANALYSES but stale)', () => {
        const thirtyOneMinAgo = Date.now() - 31 * 60 * 1000
        const workflow = makeWorkflow({
          started_at: thirtyOneMinAgo,
          ended_at: thirtyOneMinAgo,
          capture_count: 10,
          analysis_count: 10, // workflow expects 10 analyses
        })
        mockGetCaptureCount.mockReturnValue(10)
        mockGetAnalysisCount.mockReturnValue(3) // but only 3 exist (still >= MIN=1)

        const state = detectRecoveryState(workflow)

        // Stale with incomplete analyses triggers staleness path
        expectAction(state, 'prompt_b_complete', 'Stale processing workflow')
        expect(state.reason).toContain('31min old')
      })
    })

    describe('Prompt B readiness', () => {
      it('detects workflow ready for Prompt B (analyses >= minimum)', () => {
        const workflow = makeWorkflow({
          capture_count: 10,
          analysis_count: 5,
        })
        mockGetCaptureCount.mockReturnValue(10)
        mockGetAnalysisCount.mockReturnValue(5)

        const state = detectRecoveryState(workflow)

        expectAction(state, 'prompt_b_complete', 'Need to run Prompt B')
        expect(state.analysisCount).toBe(5)
      })

      it('detects workflow ready when analysis_count exceeds workflow.analysis_count', () => {
        const workflow = makeWorkflow({
          capture_count: 10,
          analysis_count: 3, // workflow thinks it has 3
        })
        mockGetCaptureCount.mockReturnValue(10)
        mockGetAnalysisCount.mockReturnValue(5) // DB has 5

        const state = detectRecoveryState(workflow)

        expectAction(state, 'prompt_b_complete', 'Need to run Prompt B')
      })

      it('requires minimum 1 analysis for Prompt B', () => {
        const workflow = makeWorkflow({
          capture_count: 1,
          analysis_count: 0,
        })
        mockGetCaptureCount.mockReturnValue(1)
        mockGetAnalysisCount.mockReturnValue(0)

        const state = detectRecoveryState(workflow)

        expectAction(state, 'mark_error', 'Missing analyses')
      })
    })

    describe('normal workflows (no recovery needed)', () => {
      it('marks actively recording workflow with captures but no analyses as error', () => {
        // Even actively recording workflows need analyses if they have captures
        const workflow = makeWorkflow({
          started_at: Date.now() - 5000, // 5s ago
          ended_at: null, // still recording
          capture_count: 3,
        })
        mockGetCaptureCount.mockReturnValue(3)
        mockGetAnalysisCount.mockReturnValue(0) // analyses in progress

        const state = detectRecoveryState(workflow)

        // Missing analyses triggers error, not no_action
        expectAction(state, 'mark_error', 'Missing analyses')
      })

      it('returns no_action for recent workflow with incomplete analyses', () => {
        const workflow = makeWorkflow({
          capture_count: 10,
          analysis_count: 5,
          started_at: Date.now() - 60000, // 1 min ago
          ended_at: Date.now() - 30000, // 30s ago
        })
        mockGetCaptureCount.mockReturnValue(10)
        mockGetAnalysisCount.mockReturnValue(3) // Still processing

        const state = detectRecoveryState(workflow)

        expectAction(state, 'no_action', 'processing normally')
      })
    })

    describe('deduplication guards', () => {
      it('prevents concurrent recovery via recoveryInProgress flag', async () => {
        const workflow = makeWorkflow()
        mockGetCaptureCount.mockReturnValue(10)
        mockGetAnalysisCount.mockReturnValue(5)

        // Start first recovery (don't await)
        const promise1 = recoverWorkflow(workflow)

        // Immediate second call should be blocked
        const state = detectRecoveryState(workflow)
        expectAction(state, 'no_action', 'Recovery already in progress')

        // Clean up
        await promise1
      })

      it('prevents duplicate session recovery via recoveredThisSession flag', async () => {
        const workflow = makeWorkflow()
        mockGetCaptureCount.mockReturnValue(10)
        mockGetAnalysisCount.mockReturnValue(5)

        // First recovery
        await recoverWorkflow(workflow)

        // Second call should be blocked
        const state = detectRecoveryState(workflow)
        expectAction(state, 'no_action', 'Already recovered this session')

        expect(isWorkflowRecovered(workflow.id)).toBe(true)
      })
    })

    describe('edge cases', () => {
      it('handles workflow with ended_at = null (uses started_at for age)', () => {
        const thirtyOneMinAgo = Date.now() - 31 * 60 * 1000
        const workflow = makeWorkflow({
          started_at: thirtyOneMinAgo,
          ended_at: null, // Still "recording"
          analysis_count: 5,
        })
        mockGetCaptureCount.mockReturnValue(10)
        mockGetAnalysisCount.mockReturnValue(5)

        const state = detectRecoveryState(workflow)

        // With enough analyses, Prompt B readiness takes priority
        expectAction(state, 'prompt_b_complete', 'Need to run Prompt B')
      })

      it('handles boundary: exactly MIN_ANALYSES_FOR_PROMPT_B (1)', () => {
        const workflow = makeWorkflow({
          capture_count: 1,
          analysis_count: 1,
        })
        mockGetCaptureCount.mockReturnValue(1)
        mockGetAnalysisCount.mockReturnValue(1)

        const state = detectRecoveryState(workflow)

        expectAction(state, 'prompt_b_complete')
      })

      it('handles boundary: exactly MIN_CAPTURES_FOR_PROMPT_B (1)', () => {
        const workflow = makeWorkflow({
          capture_count: 1,
          analysis_count: 1,
        })
        mockGetCaptureCount.mockReturnValue(1)
        mockGetAnalysisCount.mockReturnValue(1)

        const state = detectRecoveryState(workflow)

        expectAction(state, 'prompt_b_complete')
      })
    })
  })

  // ==========================================================================
  // Recovery Action Tests
  // ==========================================================================

  describe('recoverWorkflow', () => {
    describe('Prompt B completion', () => {
      it('successfully runs Prompt B for ready workflow', async () => {
        const workflow = makeWorkflow()
        mockGetCaptureCount.mockReturnValue(10)
        mockGetAnalysisCount.mockReturnValue(5)

        const result = await recoverWorkflow(workflow)

        expect(result.action).toBe('prompt_b_complete')
        expect(result.success).toBe(true)
        expect(result.message).toContain('completed successfully')
        expect(mockSessionManager.restoreWorkflow).toHaveBeenCalledWith(workflow)

        const aiService = mockGetSessionAIService()
        expect(aiService.processSessionEnd).toHaveBeenCalled()
        expect(isWorkflowRecovered(workflow.id)).toBe(true)
      })

      it('blocks Prompt B if task_executions already exist', async () => {
        const workflow = makeWorkflow()
        mockGetCaptureCount.mockReturnValue(10)
        mockGetAnalysisCount.mockReturnValue(5)

        // Mock existing task executions
        const mockPrepare = vi.fn(() => ({
          get: vi.fn(() => ({ count: 3 })),
        }))
        mockGetDatabase.mockReturnValue({
          prepare: mockPrepare,
        } as any)

        const result = await recoverWorkflow(workflow)

        expect(result.action).toBe('mark_error')
        expect(result.success).toBe(false)
        expect(result.message).toContain('existing task execution row(s)')
        expect(mockUpdateWorkflow).toHaveBeenCalledWith(
          workflow.id,
          expect.objectContaining({
            status: 'error',
          })
        )

        const aiService = mockGetSessionAIService()
        expect(aiService.processSessionEnd).not.toHaveBeenCalled()
      })

      it('is idempotent - safe to call multiple times', async () => {
        const workflow = makeWorkflow({ id: 'idempotent-test' })
        mockGetCaptureCount.mockReturnValue(10)
        mockGetAnalysisCount.mockReturnValue(5)

        // First call
        const result1 = await recoverWorkflow(workflow)
        expect(result1.success).toBe(true)
        expect(result1.action).toBe('prompt_b_complete')

        // Second call blocked by recoveredThisSession
        const result2 = await recoverWorkflow(workflow)
        expect(result2.success).toBe(true)
        expect(result2.action).toBe('no_action')
        expect(result2.message).toContain('Already recovered this session')
      })

      it('handles Prompt B failure gracefully', async () => {
        const workflow = makeWorkflow()
        mockGetCaptureCount.mockReturnValue(10)
        mockGetAnalysisCount.mockReturnValue(5)

        // Make Prompt B fail
        const mockAiService = {
          initializeApiKey: vi.fn().mockResolvedValue(undefined),
          start: vi.fn().mockResolvedValue(undefined),
          processSessionEnd: vi.fn().mockRejectedValue(new Error('AI service error')),
        }
        mockGetSessionAIService.mockReturnValue(mockAiService as any)

        const result = await recoverWorkflow(workflow)

        expect(result.action).toBe('prompt_b_complete')
        expect(result.success).toBe(false)
        expect(result.error).toContain('AI service error')
        expect(mockUpdateWorkflow).toHaveBeenCalledWith(
          workflow.id,
          expect.objectContaining({
            status: 'error',
            error_message: expect.stringContaining('AI service error'),
          })
        )
      })

      it('handles session restoration failure', async () => {
        const workflow = makeWorkflow()
        mockGetCaptureCount.mockReturnValue(10)
        mockGetAnalysisCount.mockReturnValue(5)

        mockSessionManager.restoreWorkflow.mockReturnValue(null)

        const result = await recoverWorkflow(workflow)

        expect(result.success).toBe(false)
        expect(result.error).toContain('Failed to restore workflow')
        expect(mockUpdateWorkflow).toHaveBeenCalledWith(
          workflow.id,
          expect.objectContaining({ status: 'error' })
        )
      })

      it('defers when a recording is active', async () => {
        const workflow = makeWorkflow()
        mockGetCaptureCount.mockReturnValue(10)
        mockGetAnalysisCount.mockReturnValue(5)

        mockSessionManager.isActive.mockReturnValue(true)

        const result = await recoverWorkflow(workflow)

        expect(result.action).toBe('no_action')
        expect(result.message).toContain('recording in progress')

        const aiService = mockGetSessionAIService()
        expect(aiService.processSessionEnd).not.toHaveBeenCalled()
        expect(mockSessionManager.restoreWorkflow).not.toHaveBeenCalled()
      })
    })

    describe('mark error action', () => {
      it('marks corrupted workflow as error', async () => {
        const workflow = makeWorkflow({ capture_count: 10 })
        mockGetCaptureCount.mockReturnValue(0) // Corruption
        mockGetAnalysisCount.mockReturnValue(5)

        const result = await recoverWorkflow(workflow)

        expect(result.action).toBe('mark_error')
        expect(result.success).toBe(true)
        expect(mockUpdateWorkflow).toHaveBeenCalledWith(
          workflow.id,
          expect.objectContaining({
            status: 'error',
            error_message: expect.stringContaining('data corruption'),
          })
        )
      })

      it('marks stale workflow with no captures as error', async () => {
        const thirtyOneMinAgo = Date.now() - 31 * 60 * 1000
        const workflow = makeWorkflow({
          id: 'stale-no-captures',
          started_at: thirtyOneMinAgo,
          ended_at: thirtyOneMinAgo,
          capture_count: 10, // workflow thinks it has captures
        })
        mockGetCaptureCount.mockReturnValue(0) // but DB has none
        mockGetAnalysisCount.mockReturnValue(0)

        const result = await recoverWorkflow(workflow)

        expect(result.action).toBe('mark_error')
        expect(result.success).toBe(true)
        expect(result.message).toContain('data corruption')
      })
    })

    describe('no action cases', () => {
      it('marks workflow with captures but no analyses as error', async () => {
        // Even actively processing workflows are marked as error if they have captures but zero analyses
        const workflow = makeWorkflow({
          id: 'no-analyses-error',
          started_at: Date.now() - 5000,
          ended_at: null,
          capture_count: 3,
        })
        mockGetCaptureCount.mockReturnValue(3)
        mockGetAnalysisCount.mockReturnValue(0)

        const result = await recoverWorkflow(workflow)

        expect(result.action).toBe('mark_error')
        expect(result.success).toBe(true)
        expect(result.message).toContain('Missing analyses')
      })
    })

    describe('recoveryInProgress cleanup', () => {
      it('clears recoveryInProgress flag after success', async () => {
        const workflow = makeWorkflow()
        mockGetCaptureCount.mockReturnValue(10)
        mockGetAnalysisCount.mockReturnValue(5)

        const promise = recoverWorkflow(workflow)
        expect(getRecoveryInProgress().has(workflow.id)).toBe(true)

        await promise
        expect(getRecoveryInProgress().has(workflow.id)).toBe(false)
      })

      it('clears recoveryInProgress flag after failure', async () => {
        const workflow = makeWorkflow()
        mockGetCaptureCount.mockReturnValue(10)
        mockGetAnalysisCount.mockReturnValue(5)

        const mockAiService = {
          initializeApiKey: vi.fn().mockResolvedValue(undefined),
          start: vi.fn().mockResolvedValue(undefined),
          processSessionEnd: vi.fn().mockRejectedValue(new Error('Fail')),
        }
        mockGetSessionAIService.mockReturnValue(mockAiService as any)

        const promise = recoverWorkflow(workflow)
        expect(getRecoveryInProgress().has(workflow.id)).toBe(true)

        await promise
        expect(getRecoveryInProgress().has(workflow.id)).toBe(false)
      })
    })
  })

  // ==========================================================================
  // Main Recovery Function Tests
  // ==========================================================================

  describe('runWorkflowRecovery', () => {
    it('returns empty array when no stuck workflows', async () => {
      mockGetRecordingWorkflows.mockReturnValue([])
      mockGetProcessingWorkflows.mockReturnValue([])

      const results = await runWorkflowRecovery()

      expect(results).toEqual([])
      expect(mockGetRecordingWorkflows).toHaveBeenCalled()
      expect(mockGetProcessingWorkflows).toHaveBeenCalled()
    })

    it('transitions recording workflows to processing before recovery', async () => {
      const stuckWorkflow = makeWorkflow({ id: 'stuck-rec', status: 'recording' as any, ended_at: null })
      mockGetRecordingWorkflows.mockReturnValue([stuckWorkflow])
      // After transition, it appears in processing query
      mockGetProcessingWorkflows.mockReturnValue([
        makeWorkflow({ id: 'stuck-rec', status: 'processing' })
      ])
      mockGetCaptureCount.mockReturnValue(10)
      mockGetAnalysisCount.mockReturnValue(5)

      await runWorkflowRecovery()

      expect(mockUpdateWorkflow).toHaveBeenCalledWith('stuck-rec', expect.objectContaining({
        status: 'processing',
        ended_at: expect.any(Number)
      }))
      expect(mockEndTaskSessionIfOpen).toHaveBeenCalledWith('stuck-rec')
    })

    it('preserves existing ended_at when transitioning recording workflows', async () => {
      const endedAt = Date.now() - 5000
      const stuckWorkflow = makeWorkflow({ id: 'has-end', status: 'recording' as any, ended_at: endedAt })
      mockGetRecordingWorkflows.mockReturnValue([stuckWorkflow])
      mockGetProcessingWorkflows.mockReturnValue([])

      await runWorkflowRecovery()

      expect(mockUpdateWorkflow).toHaveBeenCalledWith('has-end', expect.objectContaining({
        status: 'processing',
        ended_at: endedAt
      }))
    })

    it('recovers multiple workflows sequentially', async () => {
      const workflow1 = makeWorkflow({ id: 'wf-1' })
      const workflow2 = makeWorkflow({ id: 'wf-2' })
      mockGetProcessingWorkflows.mockReturnValue([workflow1, workflow2])
      mockGetCaptureCount.mockReturnValue(10)
      mockGetAnalysisCount.mockReturnValue(5)

      const results = await runWorkflowRecovery()

      expect(results).toHaveLength(2)
      expect(results[0].workflowId).toBe('wf-1')
      expect(results[1].workflowId).toBe('wf-2')
      expect(results.every((r) => r.success)).toBe(true)
    })

    it('continues recovery even if one workflow fails', async () => {
      const workflow1 = makeWorkflow({ id: 'wf-fail', analysis_count: 5 })
      const workflow2 = makeWorkflow({ id: 'wf-success', analysis_count: 5 })
      mockGetProcessingWorkflows.mockReturnValue([workflow1, workflow2])
      mockGetCaptureCount.mockReturnValue(10)
      mockGetAnalysisCount.mockReturnValue(5)

      // Make first workflow fail, second succeed
      // getSessionAIService is called fresh for each workflow
      let callCount = 0
      mockGetSessionAIService.mockImplementation(() => {
        callCount++
        if (callCount === 1) {
          // First workflow fails
          return {
            initializeApiKey: vi.fn().mockResolvedValue(undefined),
            start: vi.fn().mockResolvedValue(undefined),
            processSessionEnd: vi.fn().mockRejectedValue(new Error('Fail')),
          } as any
        } else {
          // Second workflow succeeds
          return {
            initializeApiKey: vi.fn().mockResolvedValue(undefined),
            start: vi.fn().mockResolvedValue(undefined),
            processSessionEnd: vi.fn().mockResolvedValue(undefined),
          } as any
        }
      })

      const results = await runWorkflowRecovery()

      expect(results).toHaveLength(2)
      expect(results[0].success).toBe(false)
      expect(results[1].success).toBe(true)
    })

    it('handles mix of recovery actions', async () => {
      const workflowReady = makeWorkflow({ id: 'ready', analysis_count: 5 })
      const workflowCorrupt = makeWorkflow({ id: 'corrupt', capture_count: 10 })
      const workflowNormal = makeWorkflow({
        id: 'normal',
        started_at: Date.now() - 5000,
        ended_at: null,
        capture_count: 10,
        analysis_count: 3, // Still processing
      })

      mockGetProcessingWorkflows.mockReturnValue([
        workflowReady,
        workflowCorrupt,
        workflowNormal,
      ])

      // Setup counts
      mockGetCaptureCount.mockImplementation((id) => {
        if (id === 'corrupt') return 0 // Corruption
        return 10
      })
      mockGetAnalysisCount.mockImplementation((id) => {
        if (id === 'normal') return 3 // Still processing
        return 5
      })

      const results = await runWorkflowRecovery()

      expect(results).toHaveLength(3)
      expect(results.find((r) => r.workflowId === 'ready')?.action).toBe('prompt_b_complete')
      expect(results.find((r) => r.workflowId === 'corrupt')?.action).toBe('mark_error')
      expect(results.find((r) => r.workflowId === 'normal')?.action).toBe('prompt_b_complete') // Has enough analyses
    })
  })

  // ==========================================================================
  // Utility Function Tests
  // ==========================================================================

  describe('isWorkflowRecovered', () => {
    it('returns false for unrecovered workflow', () => {
      expect(isWorkflowRecovered('never-recovered')).toBe(false)
    })

    it('returns true after successful recovery', async () => {
      const workflow = makeWorkflow({ id: 'test-recovery' })
      mockGetCaptureCount.mockReturnValue(10)
      mockGetAnalysisCount.mockReturnValue(5)

      await recoverWorkflow(workflow)

      expect(isWorkflowRecovered('test-recovery')).toBe(true)
    })
  })

  describe('getRecoveryInProgress', () => {
    it('returns empty set when no recovery in progress', () => {
      const inProgress = getRecoveryInProgress()
      expect(inProgress.size).toBe(0)
    })

    it('tracks workflow during recovery', async () => {
      const workflow = makeWorkflow({ id: 'in-progress', analysis_count: 5 })
      mockGetCaptureCount.mockReturnValue(10)
      mockGetAnalysisCount.mockReturnValue(5)

      // Make recovery slow using a real promise that resolves after microtask
      let resolveFn: () => void
      const delayPromise = new Promise<void>((resolve) => {
        resolveFn = resolve
      })

      const mockAiService = {
        initializeApiKey: vi.fn().mockResolvedValue(undefined),
        start: vi.fn().mockResolvedValue(undefined),
        processSessionEnd: vi.fn().mockImplementation(() => delayPromise),
      }
      mockGetSessionAIService.mockReturnValue(mockAiService as any)

      const promise = recoverWorkflow(workflow)

      // Check immediately - should be in progress
      expect(getRecoveryInProgress().has('in-progress')).toBe(true)

      // Resolve the delay
      resolveFn!()
      await promise

      expect(getRecoveryInProgress().has('in-progress')).toBe(false)
    })
  })
})
