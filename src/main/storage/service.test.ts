/**
 * Storage Service Tests
 *
 * Tests the high-level storage service that coordinates database,
 * filesystem, and compression modules. Covers initialization, shutdown,
 * metrics, limit enforcement, cleanup, and CRUD delegation.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// ============================================================================
// Mocks
// ============================================================================

// Mock Electron
vi.mock('electron', () => ({
  app: {
    getPath: vi.fn(() => '/tmp/nimbus-test'),
    getVersion: vi.fn(() => '0.1.0'),
  },
  safeStorage: {
    isEncryptionAvailable: vi.fn(() => true),
    encryptString: vi.fn((str: string) => Buffer.from(`enc:${str}`)),
    decryptString: vi.fn((buf: Buffer) => buf.toString().replace(/^enc:/, '')),
  },
  BrowserWindow: {
    getAllWindows: vi.fn(() => []),
  },
}))

// Mock logger
vi.mock('../lib/logger', () => ({
  createLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  }),
}))

// Mock UUID
vi.mock('../lib/uuid', () => ({
  generateUUID: vi.fn(async () => 'test-uuid-123'),
}))

// Mock session manager and AI orchestrator
vi.mock('../ai/session', () => ({
  sessionManager: {
    getState: vi.fn(() => null),
    addCapture: vi.fn(),
  },
}))

vi.mock('../ai/session-ai-orchestrator', () => ({
  getSessionAIOrchestrator: vi.fn(() => ({
    onCapturePersisted: vi.fn(),
  })),
}))

// Mock screen capture
vi.mock('../capture/screen-capture', () => ({
  calculateFrameHash: vi.fn(() => 'abc123hash'),
  getScreenDimensions: vi.fn(() => ({ width: 1920, height: 1080 })),
}))

// Mock database module
const mockInitDatabase = vi.fn()
const mockCloseDatabase = vi.fn()
const mockShouldBackup = vi.fn(() => false)
const mockBackupDatabase = vi.fn(() => true)
const mockGetLocalSettings = vi.fn(() => ({
  storage_limit_gb: 10,
  auto_cleanup_enabled: true,
  cleanup_after_days: 30,
  backup_interval_hours: 24,
  last_backup_at: null,
  question_mode: 'curious',
  error_reporting_enabled: true,
  analytics_enabled: false,
}))
const mockUpdateLocalSettings = vi.fn()
const mockGetCapturesCount = vi.fn(() => 42)
const mockGetCaptures = vi.fn(() => [])
const mockGetCaptureById = vi.fn(() => null)
const mockDeleteCapture = vi.fn(() => true)
const mockGetWorkflow = vi.fn(() => null)
const mockCreateWorkflow = vi.fn((input: any) => ({
  id: input.id,
  status: 'recording',
  started_at: input.started_at,
  ended_at: null,
  capture_count: 0,
  analysis_count: 0,
  total_tokens_used: 0,
  summary: null,
  error_message: null,
  sync_status: 'pending',
  created_at: Date.now(),
  prompt_b_rerun: 0,
}))
const mockCreateTaskSession = vi.fn((name: string) => ({
  id: 'ts-123',
  name,
  started_at: Date.now(),
  ended_at: null,
  created_at: Date.now(),
}))
const mockEndTaskSession = vi.fn(() => null)
const mockGetActiveTaskSession = vi.fn(() => null)
const mockListTaskSessions = vi.fn(() => [])
const mockListAllWorkflows = vi.fn(() => [])
const mockDeleteWorkflowGraphByIdentifier = vi.fn(() => ({
  deletedWorkflows: 1,
  deletedTaskSessions: 0,
  deletedCaptures: 5,
  deletedAnalyses: 2,
  deletedQuestions: 0,
  deletedTaskExecutions: 0,
  deletedSteps: 0,
  deletedApiUsages: 0,
  screenshotPaths: [],
}))
const mockDeleteAllWorkflowGraphs = vi.fn(() => ({
  deletedWorkflows: 3,
  deletedTaskSessions: 2,
  deletedCaptures: 15,
  deletedAnalyses: 6,
  deletedQuestions: 1,
  deletedTaskExecutions: 0,
  deletedSteps: 0,
  deletedApiUsages: 0,
  screenshotPaths: [],
}))
const mockGetActiveWorkflow = vi.fn(() => null)
const mockUpdateWorkflow = vi.fn(() => null)
const mockGetWorkflowsForSync = vi.fn(() => [])
const mockMarkWorkflowSynced = vi.fn()
const mockCreateAnalysis = vi.fn((input: any) => ({ ...input, created_at: Date.now(), sync_status: 'pending' }))
const mockGetAnalysesForWorkflow = vi.fn(() => [])
const mockGetAnalysesForSync = vi.fn(() => [])
const mockMarkAnalysisSynced = vi.fn()
const mockCreateQuestion = vi.fn((input: any) => ({ ...input, created_at: Date.now(), status: 'pending' }))
const mockGetQuestion = vi.fn(() => null)
const mockGetPendingQuestions = vi.fn(() => [])
const mockGetQuestionsForWorkflow = vi.fn(() => [])
const mockAnswerQuestion = vi.fn(() => null)
const mockDismissQuestion = vi.fn(() => null)
const mockGetCapturesForWorkflow = vi.fn(() => [])
const mockGetWorkflowDetail = vi.fn(() => null)
const mockAddToSyncQueue = vi.fn()
const mockGetNextSyncBatch = vi.fn(() => ({ items: [], captures: [] }))
const mockMarkBatchAsPending = vi.fn()
const mockMarkBatchAsSyncing = vi.fn()
const mockMarkBatchAsSynced = vi.fn()
const mockMarkBatchAsFailed = vi.fn()
const mockRequeueFailedCaptures = vi.fn(() => 0)
const mockUpdateCaptureSyncStatus = vi.fn()
const mockDeleteCapturesBefore = vi.fn(() => 0)
const mockSaveCaptureWithRetry = vi.fn(async (input: any) => ({
  id: input.id,
  timestamp: input.timestamp,
  screenshot_path: input.screenshot_path,
  active_app: null,
  active_url: null,
  trigger_type: input.trigger_type,
  mouse_position: null,
  created_at: Date.now(),
  sync_status: 'pending',
  sync_attempts: 0,
  last_sync_attempt: null,
  position: 1,
}))
const mockSaveCapture = vi.fn((input: any) => ({
  id: input.id,
  timestamp: input.timestamp,
  screenshot_path: input.screenshot_path,
  active_app: null,
  active_url: null,
  trigger_type: input.trigger_type,
  mouse_position: null,
  created_at: Date.now(),
  sync_status: 'pending',
  sync_attempts: 0,
  last_sync_attempt: null,
  position: 1,
}))
const mockGetSetting = vi.fn(() => null)
const mockSetSetting = vi.fn()
const mockGetExpiringCaptures = vi.fn(() => [])
const mockGetAppDataPathExport = vi.fn(() => '/tmp/nimbus-test')

vi.mock('./database', () => ({
  initDatabase: (...args: any[]) => mockInitDatabase(...args),
  closeDatabase: (...args: any[]) => mockCloseDatabase(...args),
  shouldBackup: (...args: any[]) => mockShouldBackup(...args),
  backupDatabase: (...args: any[]) => mockBackupDatabase(...args),
  getLocalSettings: (...args: any[]) => mockGetLocalSettings(...args),
  updateLocalSettings: (...args: any[]) => mockUpdateLocalSettings(...args),
  getCapturesCount: (...args: any[]) => mockGetCapturesCount(...args),
  getCaptures: (...args: any[]) => mockGetCaptures(...args),
  getCaptureById: (...args: any[]) => mockGetCaptureById(...args),
  deleteCapture: (...args: any[]) => mockDeleteCapture(...args),
  getWorkflow: (...args: any[]) => mockGetWorkflow(...args),
  createWorkflow: (...args: any[]) => mockCreateWorkflow(...args),
  createTaskSession: (...args: any[]) => mockCreateTaskSession(...args),
  endTaskSession: (...args: any[]) => mockEndTaskSession(...args),
  getActiveTaskSession: (...args: any[]) => mockGetActiveTaskSession(...args),
  listTaskSessions: (...args: any[]) => mockListTaskSessions(...args),
  listAllWorkflows: (...args: any[]) => mockListAllWorkflows(...args),
  deleteWorkflowGraphByIdentifier: (...args: any[]) => mockDeleteWorkflowGraphByIdentifier(...args),
  deleteAllWorkflowGraphs: (...args: any[]) => mockDeleteAllWorkflowGraphs(...args),
  getActiveWorkflow: (...args: any[]) => mockGetActiveWorkflow(...args),
  updateWorkflow: (...args: any[]) => mockUpdateWorkflow(...args),
  getWorkflowsForSync: (...args: any[]) => mockGetWorkflowsForSync(...args),
  markWorkflowSynced: (...args: any[]) => mockMarkWorkflowSynced(...args),
  createAnalysis: (...args: any[]) => mockCreateAnalysis(...args),
  getAnalysesForWorkflow: (...args: any[]) => mockGetAnalysesForWorkflow(...args),
  getAnalysesForSync: (...args: any[]) => mockGetAnalysesForSync(...args),
  markAnalysisSynced: (...args: any[]) => mockMarkAnalysisSynced(...args),
  createQuestion: (...args: any[]) => mockCreateQuestion(...args),
  getQuestion: (...args: any[]) => mockGetQuestion(...args),
  getPendingQuestions: (...args: any[]) => mockGetPendingQuestions(...args),
  getQuestionsForWorkflow: (...args: any[]) => mockGetQuestionsForWorkflow(...args),
  answerQuestion: (...args: any[]) => mockAnswerQuestion(...args),
  dismissQuestion: (...args: any[]) => mockDismissQuestion(...args),
  getCapturesForWorkflow: (...args: any[]) => mockGetCapturesForWorkflow(...args),
  getWorkflowDetail: (...args: any[]) => mockGetWorkflowDetail(...args),
  addToSyncQueue: (...args: any[]) => mockAddToSyncQueue(...args),
  getNextSyncBatch: (...args: any[]) => mockGetNextSyncBatch(...args),
  markBatchAsPending: (...args: any[]) => mockMarkBatchAsPending(...args),
  markBatchAsSyncing: (...args: any[]) => mockMarkBatchAsSyncing(...args),
  markBatchAsSynced: (...args: any[]) => mockMarkBatchAsSynced(...args),
  markBatchAsFailed: (...args: any[]) => mockMarkBatchAsFailed(...args),
  requeueFailedCaptures: (...args: any[]) => mockRequeueFailedCaptures(...args),
  updateCaptureSyncStatus: (...args: any[]) => mockUpdateCaptureSyncStatus(...args),
  deleteCapturesBefore: (...args: any[]) => mockDeleteCapturesBefore(...args),
  saveCaptureWithRetry: (...args: any[]) => mockSaveCaptureWithRetry(...args),
  saveCapture: (...args: any[]) => mockSaveCapture(...args),
  getSetting: (...args: any[]) => mockGetSetting(...args),
  setSetting: (...args: any[]) => mockSetSetting(...args),
  getExpiringCaptures: (...args: any[]) => mockGetExpiringCaptures(...args),
  getAppDataPathExport: (...args: any[]) => mockGetAppDataPathExport(...args),
}))

// Mock filesystem
const mockCalculateStorageUsed = vi.fn(() => 5 * 1024 * 1024 * 1024) // 5GB
const mockDeleteScreenshotsBefore = vi.fn(async () => 3)
const mockSaveScreenshot = vi.fn(async () => '/tmp/captures/2024/01/01/12345-abc.webp')
const mockSaveScreenshotSync = vi.fn(() => '/tmp/captures/2024/01/01/12345-abc.webp')
const mockReadScreenshot = vi.fn(async () => Buffer.from('screenshot-data'))
const mockDeleteScreenshot = vi.fn(async () => true)
const mockDeleteScreenshotSync = vi.fn(() => true)
const mockScreenshotExists = vi.fn(() => true)
const mockGetCapturesBasePathExport = vi.fn(() => '/tmp/captures')
const mockNormalizeManagedScreenshotPath = vi.fn((path: string) => path)

vi.mock('./filesystem', () => ({
  calculateStorageUsed: (...args: any[]) => mockCalculateStorageUsed(...args),
  deleteScreenshotsBefore: (...args: any[]) => mockDeleteScreenshotsBefore(...args),
  saveScreenshot: (...args: any[]) => mockSaveScreenshot(...args),
  saveScreenshotSync: (...args: any[]) => mockSaveScreenshotSync(...args),
  readScreenshot: (...args: any[]) => mockReadScreenshot(...args),
  deleteScreenshot: (...args: any[]) => mockDeleteScreenshot(...args),
  deleteScreenshotSync: (...args: any[]) => mockDeleteScreenshotSync(...args),
  screenshotExists: (...args: any[]) => mockScreenshotExists(...args),
  getCapturesBasePathExport: (...args: any[]) => mockGetCapturesBasePathExport(...args),
  normalizeManagedScreenshotPath: (...args: any[]) => mockNormalizeManagedScreenshotPath(...args),
}))

// Mock compression
vi.mock('./compression', () => ({
  processScreenshotCapture: vi.fn(async (buf: Buffer) => ({
    buffer: Buffer.from('compressed'),
    originalSize: buf.length,
    compressedSize: 100,
    compressionRatio: buf.length / 100,
    width: 1920,
    height: 1080,
  })),
}))

// Mock field encryption
vi.mock('./field-encryption', () => ({
  encryptField: (value: string | null) => value,
  decryptField: (value: string | null) => value,
}))

// Mock fs
vi.mock('fs', () => ({
  existsSync: vi.fn(() => true),
  mkdirSync: vi.fn(),
  readFileSync: vi.fn(),
}))

import {
  initStorage,
  shutdownStorage,
  isStorageInitialized,
  getCaptures,
  getCapturesCount,
  createWorkflowSession,
  endWorkflowSession,
  deleteWorkflowSession,
  deleteAllWorkflowSessions,
  getActiveWorkflowSession,
  listWorkflowSessions,
  createWorkflow,
  getWorkflow,
  updateWorkflow,
  getActiveWorkflow,
  listAllWorkflows,
  deleteWorkflow,
  deleteAllWorkflows,
  createAnalysis,
  getAnalysesForWorkflow,
  createQuestion,
  getQuestion,
  getPendingQuestions,
  answerQuestion,
  dismissQuestion,
  getCapturesForWorkflow,
  deleteCapture,
  readScreenshot,
  getNextSyncBatch,
  markBatchAsPending,
  markBatchAsSyncing,
  markBatchAsSynced,
  markBatchAsFailed,
  requeueFailedCaptures,
  updateCaptureSyncStatus,
  getStorageMetrics,
  isStorageLimitApproaching,
  isStorageLimitExceeded,
  performAutoCleanup,
  getLocalSettings,
  updateLocalSettings,
  backupDatabase,
  shouldBackup,
  getAppDataPath,
  getCapturesBasePath,
  getWorkflowsForSync,
  markWorkflowSynced,
} from './service'

describe('Storage Service', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()
    // Reset initialization state by shutting down
    try { shutdownStorage() } catch {}
  })

  afterEach(() => {
    try { shutdownStorage() } catch {}
    vi.useRealTimers()
  })

  // =========================================================================
  // Initialization
  // =========================================================================

  describe('initStorage / shutdownStorage', () => {
    it('initializes the storage system', () => {
      initStorage()
      expect(isStorageInitialized()).toBe(true)
      expect(mockInitDatabase).toHaveBeenCalled()
    })

    it('does not double-initialize', () => {
      initStorage()
      initStorage() // second call is a no-op
      expect(mockInitDatabase).toHaveBeenCalledTimes(1)
    })

    it('shuts down gracefully', async () => {
      initStorage()
      await shutdownStorage()
      expect(isStorageInitialized()).toBe(false)
      expect(mockCloseDatabase).toHaveBeenCalled()
    })

    it('shutdown is safe when not initialized', async () => {
      await expect(shutdownStorage()).resolves.toBeUndefined()
    })
  })

  // =========================================================================
  // Capture Operations
  // =========================================================================

  describe('Capture Operations', () => {
    it('getCaptures delegates to database', () => {
      const opts = { limit: 10, sync_status: 'pending' as const }
      getCaptures(opts)
      expect(mockGetCaptures).toHaveBeenCalledWith(opts)
    })

    it('getCapturesCount delegates to database', () => {
      const result = getCapturesCount()
      expect(mockGetCapturesCount).toHaveBeenCalled()
      expect(result).toBe(42)
    })

    it('deleteCapture removes screenshot and DB record', async () => {
      mockGetCaptureById.mockReturnValueOnce({
        id: 'cap-1',
        screenshot_path: '/tmp/screenshot.webp',
      })

      const result = await deleteCapture('cap-1')

      expect(result).toBe(true)
      expect(mockDeleteScreenshot).toHaveBeenCalledWith('/tmp/screenshot.webp')
      expect(mockDeleteCapture).toHaveBeenCalledWith('cap-1')
    })

    it('deleteCapture returns false for nonexistent capture', async () => {
      mockGetCaptureById.mockReturnValueOnce(null)
      const result = await deleteCapture('nonexistent')
      expect(result).toBe(false)
    })

    it('readScreenshot returns buffer for existing capture', async () => {
      mockGetCaptureById.mockReturnValueOnce({
        id: 'cap-1',
        screenshot_path: '/tmp/screenshot.webp',
      })

      const result = await readScreenshot('cap-1')
      expect(result).toEqual(Buffer.from('screenshot-data'))
    })

    it('readScreenshot returns null for missing capture', async () => {
      mockGetCaptureById.mockReturnValueOnce(null)
      const result = await readScreenshot('nonexistent')
      expect(result).toBeNull()
    })

    it('readScreenshot returns null for missing screenshot file', async () => {
      mockGetCaptureById.mockReturnValueOnce({
        id: 'cap-1',
        screenshot_path: '/tmp/screenshot.webp',
      })
      mockScreenshotExists.mockReturnValueOnce(false)

      const result = await readScreenshot('cap-1')
      expect(result).toBeNull()
    })
  })

  // =========================================================================
  // Task Session Operations
  // =========================================================================

  describe('Task Session Operations', () => {
    it('createWorkflowSession delegates to database', () => {
      const result = createWorkflowSession('My Session')
      expect(mockCreateTaskSession).toHaveBeenCalledWith('My Session')
      expect(result.name).toBe('My Session')
    })

    it('endWorkflowSession delegates to database', () => {
      endWorkflowSession('ts-123')
      expect(mockEndTaskSession).toHaveBeenCalledWith('ts-123')
    })

    it('getActiveWorkflowSession delegates to database', () => {
      getActiveWorkflowSession()
      expect(mockGetActiveTaskSession).toHaveBeenCalled()
    })

    it('listWorkflowSessions merges task_sessions and workflows', () => {
      mockListTaskSessions.mockReturnValueOnce([
        {
          id: 'ts-1',
          name: 'Session 1',
          started_at: 1000,
          ended_at: 2000,
          created_at: 1000,
          capture_count: 5,
        },
      ])
      mockListAllWorkflows.mockReturnValueOnce([
        {
          id: 'wf-2',
          status: 'completed',
          started_at: 3000,
          ended_at: 4000,
          capture_count: 10,
          analysis_count: 3,
          total_tokens_used: 500,
          summary: 'Did things',
          error_message: null,
          sync_status: 'synced',
          created_at: 3000,
          prompt_b_rerun: 0,
        },
      ])

      const sessions = listWorkflowSessions()
      expect(sessions).toHaveLength(2)
      // Should be sorted newest first
      expect(sessions[0].id).toBe('wf-2')
      expect(sessions[1].id).toBe('ts-1')
    })

    it('deleteWorkflowSession delegates to database', () => {
      const result = deleteWorkflowSession('ts-1')
      expect(mockDeleteWorkflowGraphByIdentifier).toHaveBeenCalledWith('ts-1')
      expect(result).toBe(true) // deletedCount > 0
    })

    it('deleteAllWorkflowSessions clears all data', () => {
      mockListTaskSessions.mockReturnValueOnce([
        { id: 'ts-1', name: 'A', started_at: 1000, ended_at: null, created_at: 1000, capture_count: 1 },
      ])
      mockListAllWorkflows.mockReturnValueOnce([])

      const count = deleteAllWorkflowSessions()
      expect(mockDeleteAllWorkflowGraphs).toHaveBeenCalled()
      expect(count).toBe(1)
    })
  })

  // =========================================================================
  // Workflow Operations
  // =========================================================================

  describe('Workflow Operations', () => {
    it('createWorkflow delegates to database', () => {
      const input = { id: 'wf-1', started_at: Date.now() }
      createWorkflow(input)
      expect(mockCreateWorkflow).toHaveBeenCalledWith(input)
    })

    it('getWorkflow delegates to database', () => {
      getWorkflow('wf-1')
      expect(mockGetWorkflow).toHaveBeenCalledWith('wf-1')
    })

    it('updateWorkflow delegates to database', () => {
      updateWorkflow('wf-1', { status: 'completed' })
      expect(mockUpdateWorkflow).toHaveBeenCalledWith('wf-1', { status: 'completed' })
    })

    it('getActiveWorkflow delegates to database', () => {
      getActiveWorkflow()
      expect(mockGetActiveWorkflow).toHaveBeenCalled()
    })

    it('listAllWorkflows delegates to database', () => {
      listAllWorkflows()
      expect(mockListAllWorkflows).toHaveBeenCalled()
    })

    it('deleteWorkflow delegates to database', () => {
      deleteWorkflow('wf-1')
      expect(mockDeleteWorkflowGraphByIdentifier).toHaveBeenCalledWith('wf-1')
    })

    it('deleteAllWorkflows delegates to database', () => {
      const result = deleteAllWorkflows()
      expect(mockDeleteAllWorkflowGraphs).toHaveBeenCalled()
      expect(result).toBe(3)
    })

    it('getWorkflowsForSync delegates to database', () => {
      getWorkflowsForSync()
      expect(mockGetWorkflowsForSync).toHaveBeenCalled()
    })

    it('markWorkflowSynced delegates to database', () => {
      markWorkflowSynced('wf-1')
      expect(mockMarkWorkflowSynced).toHaveBeenCalledWith('wf-1')
    })
  })

  // =========================================================================
  // Analysis Operations
  // =========================================================================

  describe('Analysis Operations', () => {
    it('createAnalysis delegates to database', () => {
      const input = {
        id: 'a-1',
        workflow_id: 'wf-1',
        capture_id: 'cap-1',
        position: 1,
        raw_response: '{}',
        understanding: 'User doing things',
        confidence: 0.85,
        understanding_changed: true,
        input_context: { captureIds: ['cap-1'], totalCaptures: 1, sessionElapsed: '30s' },
        latency_ms: 500,
        tokens_used: { input: 100, output: 50, total: 150 },
      }
      createAnalysis(input)
      expect(mockCreateAnalysis).toHaveBeenCalledWith(input)
    })

    it('getAnalysesForWorkflow delegates to database', () => {
      getAnalysesForWorkflow('wf-1')
      expect(mockGetAnalysesForWorkflow).toHaveBeenCalledWith('wf-1')
    })
  })

  // =========================================================================
  // Question Operations
  // =========================================================================

  describe('Question Operations', () => {
    it('createQuestion delegates to database', () => {
      const input = {
        id: 'q-1',
        workflow_id: 'wf-1',
        question_text: 'What are you doing?',
      }
      createQuestion(input)
      expect(mockCreateQuestion).toHaveBeenCalledWith(input)
    })

    it('getQuestion delegates to database', () => {
      getQuestion('q-1')
      expect(mockGetQuestion).toHaveBeenCalledWith('q-1')
    })

    it('getPendingQuestions delegates to database', () => {
      getPendingQuestions()
      expect(mockGetPendingQuestions).toHaveBeenCalled()
    })

    it('answerQuestion delegates to database', () => {
      answerQuestion('q-1', 'My answer')
      expect(mockAnswerQuestion).toHaveBeenCalledWith('q-1', 'My answer')
    })

    it('dismissQuestion delegates to database', () => {
      dismissQuestion('q-1')
      expect(mockDismissQuestion).toHaveBeenCalledWith('q-1')
    })
  })

  // =========================================================================
  // Sync Queue Operations
  // =========================================================================

  describe('Sync Queue Operations', () => {
    it('getNextSyncBatch delegates to database', () => {
      getNextSyncBatch(20)
      expect(mockGetNextSyncBatch).toHaveBeenCalledWith(20)
    })

    it('markBatchAsPending delegates to database', () => {
      markBatchAsPending(['c1', 'c2'])
      expect(mockMarkBatchAsPending).toHaveBeenCalledWith(['c1', 'c2'])
    })

    it('markBatchAsSyncing delegates to database', () => {
      markBatchAsSyncing(['c1'])
      expect(mockMarkBatchAsSyncing).toHaveBeenCalledWith(['c1'])
    })

    it('markBatchAsSynced delegates to database', () => {
      markBatchAsSynced(['c1'])
      expect(mockMarkBatchAsSynced).toHaveBeenCalledWith(['c1'])
    })

    it('markBatchAsFailed delegates to database', () => {
      markBatchAsFailed(['c1'])
      expect(mockMarkBatchAsFailed).toHaveBeenCalledWith(['c1'])
    })

    it('requeueFailedCaptures delegates to database', () => {
      requeueFailedCaptures(5)
      expect(mockRequeueFailedCaptures).toHaveBeenCalledWith(5)
    })

    it('updateCaptureSyncStatus delegates to database', () => {
      updateCaptureSyncStatus('c1', 'synced', true)
      expect(mockUpdateCaptureSyncStatus).toHaveBeenCalledWith('c1', 'synced', true)
    })
  })

  // =========================================================================
  // Storage Metrics
  // =========================================================================

  describe('Storage Metrics', () => {
    it('getStorageMetrics returns metrics from database and filesystem', () => {
      const metrics = getStorageMetrics()

      expect(metrics.total_storage_bytes).toBe(5 * 1024 * 1024 * 1024)
      expect(metrics.captures_count).toBe(42)
      expect(metrics.storage_limit_gb).toBe(10)
    })

    it('isStorageLimitApproaching returns true at threshold', () => {
      // 5GB / 10GB = 50% — not approaching at default 90%
      expect(isStorageLimitApproaching()).toBe(false)

      // Test with lower threshold
      expect(isStorageLimitApproaching(40)).toBe(true)
    })

    it('isStorageLimitExceeded returns false when under limit', () => {
      expect(isStorageLimitExceeded()).toBe(false)
    })

    it('isStorageLimitExceeded returns true when over limit', () => {
      mockCalculateStorageUsed.mockReturnValue(11 * 1024 * 1024 * 1024) // 11GB
      expect(isStorageLimitExceeded()).toBe(true)
    })
  })

  // =========================================================================
  // Cleanup Operations
  // =========================================================================

  describe('performAutoCleanup', () => {
    it('skips when auto_cleanup_enabled is false', async () => {
      mockGetLocalSettings.mockReturnValueOnce({
        auto_cleanup_enabled: false,
        cleanup_after_days: 30,
        storage_limit_gb: 10,
      })

      const result = await performAutoCleanup()

      expect(result.capturesDeleted).toBe(0)
      expect(result.screenshotsDeleted).toBe(0)
      expect(result.bytesFreed).toBe(0)
    })

    it('deletes old captures and screenshots when enabled', async () => {
      mockGetLocalSettings.mockReturnValueOnce({
        auto_cleanup_enabled: true,
        cleanup_after_days: 30,
        storage_limit_gb: 10,
      })
      mockDeleteCapturesBefore.mockReturnValueOnce(5)
      mockDeleteScreenshotsBefore.mockResolvedValueOnce(3)
      mockCalculateStorageUsed
        .mockReturnValueOnce(5 * 1024 * 1024 * 1024) // before
        .mockReturnValueOnce(4 * 1024 * 1024 * 1024) // after

      const result = await performAutoCleanup()

      expect(result.capturesDeleted).toBe(5)
      expect(result.screenshotsDeleted).toBe(3)
      expect(result.bytesFreed).toBe(1 * 1024 * 1024 * 1024) // 1GB freed
    })
  })

  // =========================================================================
  // Settings Operations
  // =========================================================================

  describe('Settings', () => {
    it('getLocalSettings delegates to database', () => {
      const settings = getLocalSettings()
      expect(mockGetLocalSettings).toHaveBeenCalled()
      expect(settings.storage_limit_gb).toBe(10)
    })

    it('updateLocalSettings delegates to database', () => {
      updateLocalSettings({ storage_limit_gb: 20 })
      expect(mockUpdateLocalSettings).toHaveBeenCalledWith({ storage_limit_gb: 20 })
    })
  })

  // =========================================================================
  // Backup Operations
  // =========================================================================

  describe('Backup', () => {
    it('backupDatabase delegates to database', () => {
      backupDatabase()
      expect(mockBackupDatabase).toHaveBeenCalled()
    })

    it('shouldBackup delegates to database', () => {
      shouldBackup()
      expect(mockShouldBackup).toHaveBeenCalled()
    })
  })

  // =========================================================================
  // Utility Functions
  // =========================================================================

  describe('Utilities', () => {
    it('getAppDataPath delegates to database', () => {
      const path = getAppDataPath()
      expect(path).toBe('/tmp/nimbus-test')
    })

    it('getCapturesBasePath delegates to filesystem', () => {
      const path = getCapturesBasePath()
      expect(path).toBe('/tmp/captures')
    })
  })

  // =========================================================================
  // Workflow Deletion with Screenshots
  // =========================================================================

  describe('deleteWorkflowData with screenshots', () => {
    it('deletes screenshot files listed in the graph', () => {
      mockDeleteWorkflowGraphByIdentifier.mockReturnValueOnce({
        deletedWorkflows: 1,
        deletedTaskSessions: 0,
        deletedCaptures: 2,
        deletedAnalyses: 1,
        deletedQuestions: 0,
        deletedTaskExecutions: 0,
        deletedSteps: 0,
        deletedApiUsages: 0,
        screenshotPaths: ['/tmp/captures/2024/01/01/a.webp', '/tmp/captures/2024/01/01/b.webp'],
      })

      deleteWorkflow('wf-1')

      expect(mockDeleteScreenshotSync).toHaveBeenCalledTimes(2)
    })

    it('handles failed screenshot deletions gracefully', () => {
      mockDeleteWorkflowGraphByIdentifier.mockReturnValueOnce({
        deletedWorkflows: 1,
        deletedTaskSessions: 0,
        deletedCaptures: 1,
        deletedAnalyses: 0,
        deletedQuestions: 0,
        deletedTaskExecutions: 0,
        deletedSteps: 0,
        deletedApiUsages: 0,
        screenshotPaths: ['/tmp/captures/2024/01/01/missing.webp'],
      })
      mockDeleteScreenshotSync.mockReturnValueOnce(false)

      // Should not throw
      const result = deleteWorkflow('wf-1')
      expect(result).toBe(true)
    })

    it('rejects paths that fail normalization', () => {
      mockDeleteWorkflowGraphByIdentifier.mockReturnValueOnce({
        deletedWorkflows: 1,
        deletedTaskSessions: 0,
        deletedCaptures: 1,
        deletedAnalyses: 0,
        deletedQuestions: 0,
        deletedTaskExecutions: 0,
        deletedSteps: 0,
        deletedApiUsages: 0,
        screenshotPaths: ['/tmp/captures/evil.webp'],
      })
      mockNormalizeManagedScreenshotPath.mockReturnValueOnce(null) // rejected

      deleteWorkflow('wf-1')

      expect(mockDeleteScreenshotSync).not.toHaveBeenCalled()
    })
  })
})
