/**
 * Sync Service Tests
 *
 * Tests the retry logic, exponential backoff, and network state management
 * of the sync service. Reliability-critical — broken retry logic causes
 * data loss when uploads fail temporarily.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest'

// Mock all heavy dependencies to isolate the sync logic
vi.mock('electron', () => ({
  net: { isOnline: vi.fn(() => true), on: vi.fn(), off: vi.fn() },
  app: { getPath: vi.fn(() => '/tmp/nimbus-test') },
}))

vi.mock('./api-client', () => ({
  getSyncApiClient: vi.fn(() => ({
    prepareUpload: vi.fn(),
    confirmUploads: vi.fn(),
    syncWorkflow: vi.fn(),
    syncAnalysis: vi.fn(),
    submitSessionResults: vi.fn(async () => ({ success: true })),
    getPendingCloudQuestions: vi.fn(async () => ({ success: true, data: { questions: [] } })),
    getAgentNotes: vi.fn(async () => ({ success: true, data: { notes: [] } })),
  })),
}))

vi.mock('../workflow-recovery', () => ({
  runWorkflowRecovery: vi.fn(async () => {}),
}))

vi.mock('../lib/analytics', () => ({
  trackEvent: vi.fn(),
}))

vi.mock('../storage/database', () => ({
  getNextSyncBatch: vi.fn(() => ({ captures: [] })),
  markBatchAsPending: vi.fn(),
  markBatchAsSyncing: vi.fn(),
  markBatchAsSynced: vi.fn(),
  markBatchAsFailed: vi.fn(),
  getCapturesCount: vi.fn(() => 0),
  requeueFailedCaptures: vi.fn(() => 0),
  requeueInFlightCaptures: vi.fn(() => 0),
  getWorkflowsForSync: vi.fn(() => []),
  markWorkflowSynced: vi.fn(),
  getAnalysesForSync: vi.fn(() => []),
  markAnalysisSynced: vi.fn(),
  getApiUsagesForSync: vi.fn(() => []),
  markApiUsagesSynced: vi.fn(),
  getSessionResultsForSync: vi.fn(() => null),
  markSessionResultsSynced: vi.fn(),
  markSessionResultStepsFailed: vi.fn(),
  getTaskSessionById: vi.fn(() => null),
  getPendingAgentNotes: vi.fn(() => []),
  getPendingDeleteAgentNotes: vi.fn(() => []),
  markAgentNoteSynced: vi.fn(),
  hardDeleteAgentNote: vi.fn(),
  upsertLocalAgentNote: vi.fn(),
}))

vi.mock('../auth', () => ({
  isAuthenticated: vi.fn(async () => true),
  getAccessToken: vi.fn(async () => null),
}))

vi.mock('../questions/service', () => ({
  ingestCloudQuestion: vi.fn(() => false),
}))

vi.mock('../storage/encryption', () => ({
  decryptIfNeeded: vi.fn((v: string) => v),
}))

vi.mock('../lib/logger', () => ({
  createLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  }),
}))

vi.mock('p-limit', () => ({
  default: (_concurrency: number) => {
    return <T>(fn: () => Promise<T>) => fn()
  },
}))

// Import after mocks
import { SyncService } from './service'
import { DEFAULT_SYNC_CONFIG } from './types'

describe('SyncService', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  // =========================================================================
  // Exponential Backoff
  // =========================================================================

  describe('Exponential Backoff (calculateBackoff)', () => {
    it('calculates correct backoff delays', () => {
      // Access the private method via prototype trick
      const service = new SyncService({
        initialRetryDelayMs: 1000,
        maxRetryDelayMs: 60000,
        apiBaseUrl: 'http://localhost',
      })

      // Use calculateBackoff via the private method
      // Formula: min(initialDelay * 2^attempts, maxDelay) ± 10% jitter
      // We test by calling handleBatchFailure and checking retryQueue
      const calculateBackoff = (service as any).calculateBackoff.bind(service)

      // Attempt 1: 1000 * 2^1 = 2000 ± 200 jitter
      const delay1 = calculateBackoff(1)
      expect(delay1).toBeGreaterThanOrEqual(1800) // 2000 - 200
      expect(delay1).toBeLessThanOrEqual(2200)    // 2000 + 200

      // Attempt 2: 1000 * 2^2 = 4000 ± 400
      const delay2 = calculateBackoff(2)
      expect(delay2).toBeGreaterThanOrEqual(3600)
      expect(delay2).toBeLessThanOrEqual(4400)

      // Attempt 3: 1000 * 2^3 = 8000 ± 800
      const delay3 = calculateBackoff(3)
      expect(delay3).toBeGreaterThanOrEqual(7200)
      expect(delay3).toBeLessThanOrEqual(8800)

      // Attempt 4: 1000 * 2^4 = 16000 ± 1600
      const delay4 = calculateBackoff(4)
      expect(delay4).toBeGreaterThanOrEqual(14400)
      expect(delay4).toBeLessThanOrEqual(17600)
    })

    it('caps at maxRetryDelayMs', () => {
      const service = new SyncService({
        initialRetryDelayMs: 1000,
        maxRetryDelayMs: 10000,
        apiBaseUrl: 'http://localhost',
      })

      const calculateBackoff = (service as any).calculateBackoff.bind(service)

      // Attempt 10: 1000 * 2^10 = 1024000, but capped at 10000
      const delay = calculateBackoff(10)
      expect(delay).toBeLessThanOrEqual(11000) // 10000 + 10% jitter
      expect(delay).toBeGreaterThanOrEqual(9000) // 10000 - 10% jitter
    })

    it('uses default config values', () => {
      expect(DEFAULT_SYNC_CONFIG.initialRetryDelayMs).toBe(1000)
      expect(DEFAULT_SYNC_CONFIG.maxRetryDelayMs).toBe(60000)
      expect(DEFAULT_SYNC_CONFIG.maxRetries).toBe(5)
      expect(DEFAULT_SYNC_CONFIG.batchSize).toBe(50)
      expect(DEFAULT_SYNC_CONFIG.concurrentUploads).toBe(5)
      expect(DEFAULT_SYNC_CONFIG.syncIntervalMs).toBe(5000)
    })
  })

  // =========================================================================
  // Retry Queue (handleBatchFailure)
  // =========================================================================

  describe('Retry Queue (handleBatchFailure)', () => {
    it('tracks retry attempts per capture', () => {
      const service = new SyncService({
        maxRetries: 5,
        initialRetryDelayMs: 1000,
        maxRetryDelayMs: 60000,
        apiBaseUrl: 'http://localhost',
      })

      const handleBatchFailure = (service as any).handleBatchFailure.bind(service)
      const retryQueue = (service as any).retryQueue as Map<string, any>

      handleBatchFailure(['capture-1'], 'Network error')

      expect(retryQueue.has('capture-1')).toBe(true)
      expect(retryQueue.get('capture-1').attempts).toBe(1)
    })

    it('increments attempts on subsequent failures', () => {
      const service = new SyncService({
        maxRetries: 5,
        initialRetryDelayMs: 1000,
        maxRetryDelayMs: 60000,
        apiBaseUrl: 'http://localhost',
      })

      const handleBatchFailure = (service as any).handleBatchFailure.bind(service)
      const retryQueue = (service as any).retryQueue as Map<string, any>

      handleBatchFailure(['capture-1'], 'Error 1')
      handleBatchFailure(['capture-1'], 'Error 2')
      handleBatchFailure(['capture-1'], 'Error 3')

      expect(retryQueue.get('capture-1').attempts).toBe(3)
    })

    it('marks as failed after max retries exceeded', async () => {
      const { markBatchAsFailed } = await import('../storage/database')

      const service = new SyncService({
        maxRetries: 3,
        initialRetryDelayMs: 1000,
        maxRetryDelayMs: 60000,
        apiBaseUrl: 'http://localhost',
      })

      const handleBatchFailure = (service as any).handleBatchFailure.bind(service)
      const retryQueue = (service as any).retryQueue as Map<string, any>

      // Fail 3 times (= maxRetries)
      handleBatchFailure(['capture-1'], 'Error 1')
      handleBatchFailure(['capture-1'], 'Error 2')
      handleBatchFailure(['capture-1'], 'Error 3')

      // Should be marked as permanently failed and removed from queue
      expect(markBatchAsFailed).toHaveBeenCalledWith(['capture-1'])
      expect(retryQueue.has('capture-1')).toBe(false)
    })
  })

  // =========================================================================
  // Retryable HTTP Failures
  // =========================================================================

  describe('isRetryableHttpFailure', () => {
    let isRetryable: (statusCode: number, errorCode?: string) => boolean

    beforeEach(() => {
      const service = new SyncService({ apiBaseUrl: 'http://localhost' })
      isRetryable = (service as any).isRetryableHttpFailure.bind(service)
    })

    it('retries on network errors (status 0)', () => {
      expect(isRetryable(0)).toBe(true)
    })

    it('retries on 408 (timeout)', () => {
      expect(isRetryable(408)).toBe(true)
    })

    it('retries on 429 (rate limited)', () => {
      expect(isRetryable(429)).toBe(true)
    })

    it('retries on 500+ server errors', () => {
      expect(isRetryable(500)).toBe(true)
      expect(isRetryable(502)).toBe(true)
      expect(isRetryable(503)).toBe(true)
      expect(isRetryable(504)).toBe(true)
    })

    it('retries on 401 auth errors but not 403 permission errors', () => {
      expect(isRetryable(401)).toBe(true)
      expect(isRetryable(403)).toBe(false)
    })

    it('retries on SERVICE_UNAVAILABLE error code', () => {
      expect(isRetryable(200, 'SERVICE_UNAVAILABLE')).toBe(true)
    })

    it('retries on RATE_LIMITED error code', () => {
      expect(isRetryable(200, 'RATE_LIMITED')).toBe(true)
    })

    it('does NOT retry on 400 bad request', () => {
      expect(isRetryable(400)).toBe(false)
    })

    it('does NOT retry on 404 not found', () => {
      expect(isRetryable(404)).toBe(false)
    })

    it('does NOT retry on 200 success', () => {
      expect(isRetryable(200)).toBe(false)
    })
  })

  // =========================================================================
  // Service Lifecycle
  // =========================================================================

  describe('Service Lifecycle', () => {
    it('constructs with default config', () => {
      const service = new SyncService({ apiBaseUrl: 'http://localhost' })
      const status = service.getStatus()
      expect(status.isOnline).toBe(true)
      expect(status.syncedCount).toBe(0)
    })

    it('does not start without apiBaseUrl', () => {
      const service = new SyncService({ apiBaseUrl: '' })
      service.start()
      // Should not be running since apiBaseUrl is empty
      const status = service.getStatus()
      expect(status.state).not.toBe('syncing')
    })

    it('stops cleanly', () => {
      const service = new SyncService({ apiBaseUrl: 'http://localhost' })
      service.start()
      service.stop()
      // Should not throw
    })
  })

  describe('Session Results Sync', () => {
    it('fails invalid steps and only marks uploaded steps as synced', async () => {
      const db = await import('../storage/database')
      const service = new SyncService({ apiBaseUrl: 'http://localhost' })

      ;(db.getSessionResultsForSync as any).mockReturnValue({
        tasks: [],
        taskExecutions: [],
        steps: [
          { id: 'step-valid', task_execution_id: 'exec-1', capture_id: 'cap-1', position: 1, description: 'ok' },
          { id: 'step-invalid', task_execution_id: 'exec-1', capture_id: null, position: 2, description: 'bad' }
        ],
        platforms: [],
        taskPlatforms: [],
        executionPlatforms: []
      })

      await service.syncPendingSessionResults()

      expect(db.markSessionResultStepsFailed).toHaveBeenCalledWith(['step-invalid'])
      expect(db.markSessionResultsSynced).toHaveBeenCalledWith([], [], ['step-valid'], [])
    })

    it('does not call API when only invalid steps are pending', async () => {
      const db = await import('../storage/database')
      const service = new SyncService({ apiBaseUrl: 'http://localhost' })
      const submitSessionResults = vi.fn(async () => ({ success: true }))
      ;(service as any).apiClient.submitSessionResults = submitSessionResults

      ;(db.getSessionResultsForSync as any).mockReturnValue({
        tasks: [],
        taskExecutions: [],
        steps: [
          { id: 'step-invalid', task_execution_id: 'exec-1', capture_id: null, position: 2, description: 'bad' }
        ],
        platforms: [],
        taskPlatforms: [],
        executionPlatforms: []
      })

      await service.syncPendingSessionResults()

      expect(db.markSessionResultStepsFailed).toHaveBeenCalledWith(['step-invalid'])
      expect(submitSessionResults).not.toHaveBeenCalled()
      expect(db.markSessionResultsSynced).not.toHaveBeenCalled()
    })

    it('skips sync when still in deferred backoff period', async () => {
      const db = await import('../storage/database')
      const service = new SyncService({ apiBaseUrl: 'http://localhost' })

      // Force a deferred state by setting retryAfter to the future
      ;(service as any).sessionResultsRetryAfter = Date.now() + 60000

      ;(db.getSessionResultsForSync as any).mockReturnValue({
        tasks: [{ id: 't-1', name: 'T', description: '', confidence: 0.5, occurrence_count: 1, first_seen_at: 1000, last_seen_at: 2000 }],
        taskExecutions: [],
        steps: [],
        platforms: [],
        taskPlatforms: [],
        executionPlatforms: []
      })

      await service.syncPendingSessionResults()

      // Should not have called the API because retryAfter is in the future
      expect(db.markSessionResultsSynced).not.toHaveBeenCalled()
    })

    it('skips sync when getSessionResultsForSync returns null', async () => {
      const db = await import('../storage/database')
      const service = new SyncService({ apiBaseUrl: 'http://localhost' })

      ;(db.getSessionResultsForSync as any).mockReturnValue(null)

      await service.syncPendingSessionResults()

      expect(db.markSessionResultsSynced).not.toHaveBeenCalled()
    })
  })

  // =========================================================================
  // Workflow Sync
  // =========================================================================

  describe('Workflow Sync', () => {
    it('creates recording workflows via createWorkflow', async () => {
      const db = await import('../storage/database')
      const service = new SyncService({ apiBaseUrl: 'http://localhost' })

      const createWorkflow = vi.fn(async () => ({ success: true, data: { id: 'wf-1', status: 'recording' }, statusCode: 200 }))
      ;(service as any).apiClient.createWorkflow = createWorkflow
      ;(db.getTaskSessionById as any).mockReturnValue(null)

      ;(db.getWorkflowsForSync as any).mockReturnValue([{
        id: 'wf-1',
        status: 'recording',
        started_at: Date.now(),
        ended_at: null,
        capture_count: 0,
        analysis_count: 0,
        total_tokens_used: 0,
        summary: null,
        error_message: null,
        sync_status: 'pending',
      }])

      await service.syncWorkflows()

      expect(createWorkflow).toHaveBeenCalled()
      expect(db.markWorkflowSynced).toHaveBeenCalledWith('wf-1')
    })

    it('marks workflow synced on 409 conflict (already exists)', async () => {
      const db = await import('../storage/database')
      const service = new SyncService({ apiBaseUrl: 'http://localhost' })

      const createWorkflow = vi.fn(async () => ({ success: false, statusCode: 409, error: 'Conflict' }))
      ;(service as any).apiClient.createWorkflow = createWorkflow
      ;(db.getTaskSessionById as any).mockReturnValue(null)

      ;(db.getWorkflowsForSync as any).mockReturnValue([{
        id: 'wf-1',
        status: 'recording',
        started_at: Date.now(),
        ended_at: null,
        capture_count: 0,
        analysis_count: 0,
        total_tokens_used: 0,
        summary: null,
        error_message: null,
        sync_status: 'pending',
      }])

      await service.syncWorkflows()

      expect(db.markWorkflowSynced).toHaveBeenCalledWith('wf-1')
    })

    it('skips workflows already being synced (prevents concurrent sync)', async () => {
      const db = await import('../storage/database')
      const service = new SyncService({ apiBaseUrl: 'http://localhost' })

      const createWorkflow = vi.fn(async () => ({ success: true, data: { id: 'wf-1', status: 'recording' }, statusCode: 200 }))
      ;(service as any).apiClient.createWorkflow = createWorkflow
      ;(db.getTaskSessionById as any).mockReturnValue(null)

      // Pre-add workflow to in-sync set
      ;(service as any).workflowsInSync.add('wf-1')

      ;(db.getWorkflowsForSync as any).mockReturnValue([{
        id: 'wf-1',
        status: 'recording',
        started_at: Date.now(),
      }])

      await service.syncWorkflows()

      // Should not create since it's already in workflowsInSync
      expect(createWorkflow).not.toHaveBeenCalled()
    })

    it('skips syncWorkflows when offline', async () => {
      const db = await import('../storage/database')
      const service = new SyncService({ apiBaseUrl: 'http://localhost' })

      ;(service as any).isOnline = false

      await service.syncWorkflows()

      expect(db.getWorkflowsForSync).not.toHaveBeenCalled()
    })

    it('updates completed workflows via updateWorkflow', async () => {
      const db = await import('../storage/database')
      const service = new SyncService({ apiBaseUrl: 'http://localhost' })

      const updateWorkflow = vi.fn(async () => ({ success: true, statusCode: 200 }))
      ;(service as any).apiClient.updateWorkflow = updateWorkflow
      ;(db.getTaskSessionById as any).mockReturnValue({ name: 'My Session' })

      ;(db.getWorkflowsForSync as any).mockReturnValue([{
        id: 'wf-2',
        status: 'completed',
        started_at: Date.now() - 60000,
        ended_at: Date.now(),
        capture_count: 10,
        analysis_count: 5,
        total_tokens_used: 1000,
        summary: 'Session summary',
        error_message: null,
        sync_status: 'pending',
      }])

      await service.syncWorkflows()

      expect(updateWorkflow).toHaveBeenCalled()
      expect(db.markWorkflowSynced).toHaveBeenCalledWith('wf-2')
    })

    it('recovers from 404 by creating then updating', async () => {
      const db = await import('../storage/database')
      const service = new SyncService({ apiBaseUrl: 'http://localhost' })

      // First update returns 404, then create succeeds, then retry update succeeds
      const updateWorkflow = vi.fn()
        .mockResolvedValueOnce({ success: false, statusCode: 404, error: 'Not found' })
        .mockResolvedValueOnce({ success: true, statusCode: 200 })
      const createWorkflow = vi.fn(async () => ({ success: true, statusCode: 200 }))
      ;(service as any).apiClient.updateWorkflow = updateWorkflow
      ;(service as any).apiClient.createWorkflow = createWorkflow
      ;(db.getTaskSessionById as any).mockReturnValue(null)

      ;(db.getWorkflowsForSync as any).mockReturnValue([{
        id: 'wf-3',
        status: 'completed',
        started_at: Date.now() - 60000,
        ended_at: Date.now(),
        capture_count: 5,
        analysis_count: 2,
        total_tokens_used: 500,
        summary: null,
        error_message: null,
        sync_status: 'pending',
      }])

      await service.syncWorkflows()

      expect(createWorkflow).toHaveBeenCalled()
      expect(updateWorkflow).toHaveBeenCalledTimes(2) // initial + retry
      expect(db.markWorkflowSynced).toHaveBeenCalledWith('wf-3')
    })
  })

  // =========================================================================
  // Analysis Sync
  // =========================================================================

  describe('Analysis Sync', () => {
    it('skips sync when offline', async () => {
      const db = await import('../storage/database')
      const service = new SyncService({ apiBaseUrl: 'http://localhost' })

      ;(service as any).isOnline = false

      await service.syncAnalyses()

      expect(db.getAnalysesForSync).not.toHaveBeenCalled()
    })

    it('skips sync when no pending analyses', async () => {
      const db = await import('../storage/database')
      const service = new SyncService({ apiBaseUrl: 'http://localhost' })

      ;(db.getAnalysesForSync as any).mockReturnValue([])

      const submitAnalysesBatch = vi.fn()
      ;(service as any).apiClient.submitAnalysesBatch = submitAnalysesBatch

      await service.syncAnalyses()

      expect(submitAnalysesBatch).not.toHaveBeenCalled()
    })

    it('syncs pending analyses and marks them as synced', async () => {
      const db = await import('../storage/database')
      const service = new SyncService({ apiBaseUrl: 'http://localhost' })

      ;(db.getAnalysesForSync as any).mockReturnValue([{
        id: 'analysis-1',
        workflow_id: 'wf-1',
        capture_id: 'cap-1',
        position: 1,
        raw_response: '{}',
        understanding: 'User logged in',
        confidence: 0.9,
        understanding_changed: 1,
        input_context: '{"screenshots":1}',
        latency_ms: 500,
        tokens_used: '{"input":100,"output":50}',
        created_at: Date.now(),
      }])

      const submitAnalysesBatch = vi.fn(async () => ({ success: true, data: { created: 1 } }))
      ;(service as any).apiClient.submitAnalysesBatch = submitAnalysesBatch

      await service.syncAnalyses()

      expect(submitAnalysesBatch).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({ id: 'analysis-1', understandingChanged: true }),
        ])
      )
      expect(db.markAnalysisSynced).toHaveBeenCalledWith('analysis-1')
    })
  })

  // =========================================================================
  // API Usage Sync
  // =========================================================================

  describe('API Usage Sync', () => {
    it('skips sync when offline', async () => {
      const db = await import('../storage/database')
      const service = new SyncService({ apiBaseUrl: 'http://localhost' })

      ;(service as any).isOnline = false

      await service.syncApiUsages()

      expect(db.getApiUsagesForSync).not.toHaveBeenCalled()
    })

    it('skips sync when no pending usages', async () => {
      const db = await import('../storage/database')
      const service = new SyncService({ apiBaseUrl: 'http://localhost' })

      ;(db.getApiUsagesForSync as any).mockReturnValue([])

      const submitApiUsagesBatch = vi.fn()
      ;(service as any).apiClient.submitApiUsagesBatch = submitApiUsagesBatch

      await service.syncApiUsages()

      expect(submitApiUsagesBatch).not.toHaveBeenCalled()
    })

    it('syncs pending API usages and marks them as synced', async () => {
      const db = await import('../storage/database')
      const service = new SyncService({ apiBaseUrl: 'http://localhost' })

      ;(db.getApiUsagesForSync as any).mockReturnValue([{
        id: 'usage-1',
        service: 'gemini',
        operation: 'prompt-a',
        model: 'gemini-pro',
        input_tokens: 100,
        output_tokens: 50,
        total_tokens: 150,
        cost_cents: 0.5,
        workflow_id: 'wf-1',
        capture_count: 3,
        success: 1,
        error_message: null,
        latency_ms: 500,
        created_at: Date.now(),
      }])

      const submitApiUsagesBatch = vi.fn(async () => ({ success: true, data: { created: 1 } }))
      ;(service as any).apiClient.submitApiUsagesBatch = submitApiUsagesBatch

      await service.syncApiUsages()

      expect(submitApiUsagesBatch).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({ id: 'usage-1', service: 'gemini', success: true }),
        ])
      )
      expect(db.markApiUsagesSynced).toHaveBeenCalledWith(['usage-1'])
    })
  })

  // =========================================================================
  // Status
  // =========================================================================

  describe('Status Reporting', () => {
    it('getTimeSinceSync returns null when never synced', () => {
      const service = new SyncService({ apiBaseUrl: 'http://localhost' })
      expect(service.getTimeSinceSync()).toBeNull()
    })

    it('getTimeSinceSync returns "just now" for recent sync', () => {
      const service = new SyncService({ apiBaseUrl: 'http://localhost' })
      ;(service as any).lastSyncTime = Date.now() - 5000
      expect(service.getTimeSinceSync()).toBe('just now')
    })

    it('getTimeSinceSync returns minutes ago', () => {
      const service = new SyncService({ apiBaseUrl: 'http://localhost' })
      ;(service as any).lastSyncTime = Date.now() - 5 * 60 * 1000
      expect(service.getTimeSinceSync()).toBe('5 minutes ago')
    })

    it('getTimeSinceSync returns "1 minute ago" (singular)', () => {
      const service = new SyncService({ apiBaseUrl: 'http://localhost' })
      ;(service as any).lastSyncTime = Date.now() - 90 * 1000
      expect(service.getTimeSinceSync()).toBe('1 minute ago')
    })

    it('getTimeSinceSync returns hours ago', () => {
      const service = new SyncService({ apiBaseUrl: 'http://localhost' })
      ;(service as any).lastSyncTime = Date.now() - 2 * 60 * 60 * 1000
      expect(service.getTimeSinceSync()).toBe('2 hours ago')
    })

    it('getTimeSinceSync returns "more than a day ago"', () => {
      const service = new SyncService({ apiBaseUrl: 'http://localhost' })
      ;(service as any).lastSyncTime = Date.now() - 25 * 60 * 60 * 1000
      expect(service.getTimeSinceSync()).toBe('more than a day ago')
    })

    it('getStatus reports correct state when offline', () => {
      const service = new SyncService({ apiBaseUrl: 'http://localhost' })
      ;(service as any).isOnline = false
      const status = service.getStatus()
      expect(status.state).toBe('paused')
      expect(status.isOnline).toBe(false)
    })

    it('getStatus reports error state after sync failure', () => {
      const service = new SyncService({ apiBaseUrl: 'http://localhost' })
      ;(service as any).lastError = 'Something went wrong'
      const status = service.getStatus()
      expect(status.state).toBe('error')
      expect(status.error).toBe('Something went wrong')
    })
  })

  // =========================================================================
  // Adaptive Upload Loop
  // =========================================================================

  describe('Adaptive Upload Loop', () => {
    it('upload loop slows after empty ticks', async () => {
      const db = await import('../storage/database')

      // Ensure all push functions see empty data
      ;(db.getWorkflowsForSync as any).mockReturnValue([])
      ;(db.getNextSyncBatch as any).mockReturnValue({ captures: [] })
      ;(db.getAnalysesForSync as any).mockReturnValue([])
      ;(db.getSessionResultsForSync as any).mockReturnValue(null)
      ;(db.getApiUsagesForSync as any).mockReturnValue([])
      ;(db.getPendingAgentNotes as any).mockReturnValue([])
      ;(db.getPendingDeleteAgentNotes as any).mockReturnValue([])

      const service = new SyncService({ apiBaseUrl: 'http://localhost' })
      ;(service as any).isRunning = true
      ;(service as any).isOnline = true
      ;(service as any).isSyncing = false

      // Call uploadTick 3 times (EMPTY_TICKS_TO_IDLE = 3)
      await (service as any).uploadTick()
      await (service as any).uploadTick()
      await (service as any).uploadTick()

      expect((service as any).uploadIntervalMs).toBe(30000)
      expect((service as any).consecutiveEmptyUploadTicks).toBe(3)
    })

    it('notifyPendingData resets upload speed', async () => {
      const db = await import('../storage/database')

      // Ensure all push functions see empty data
      ;(db.getWorkflowsForSync as any).mockReturnValue([])
      ;(db.getNextSyncBatch as any).mockReturnValue({ captures: [] })
      ;(db.getAnalysesForSync as any).mockReturnValue([])
      ;(db.getSessionResultsForSync as any).mockReturnValue(null)
      ;(db.getApiUsagesForSync as any).mockReturnValue([])
      ;(db.getPendingAgentNotes as any).mockReturnValue([])
      ;(db.getPendingDeleteAgentNotes as any).mockReturnValue([])

      const service = new SyncService({ apiBaseUrl: 'http://localhost' })
      ;(service as any).isRunning = true
      ;(service as any).isOnline = true
      ;(service as any).isSyncing = false

      // Drive to idle mode first
      await (service as any).uploadTick()
      await (service as any).uploadTick()
      await (service as any).uploadTick()
      expect((service as any).uploadIntervalMs).toBe(30000)

      // Reset via notifyPendingData
      service.notifyPendingData()

      expect((service as any).uploadIntervalMs).toBe(5000)
      expect((service as any).consecutiveEmptyUploadTicks).toBe(0)
    })

    it('cloud poll tick calls syncCloudQuestions independently', async () => {
      const service = new SyncService({ apiBaseUrl: 'http://localhost' })
      ;(service as any).isRunning = true
      ;(service as any).isOnline = true

      // Spy on syncCloudQuestions
      const syncCloudQuestionsSpy = vi.spyOn(service as any, 'syncCloudQuestions')
      const syncAgentNotesDownloadSpy = vi.spyOn(service as any, 'syncAgentNotesDownload')

      await (service as any).cloudPollTick()

      expect(syncCloudQuestionsSpy).toHaveBeenCalled()
      expect(syncAgentNotesDownloadSpy).toHaveBeenCalled()
    })
  })
})
