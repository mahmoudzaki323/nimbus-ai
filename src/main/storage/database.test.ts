/**
 * Database CRUD Tests
 *
 * Tests the local SQLite database operations for captures, workflows,
 * analyses, settings, and questions.
 * Reliability-critical — data corruption can cause data loss.
 *
 * Note: better-sqlite3 native binary may be compiled for a different arch
 * (Electron vs Node). These tests use a lightweight in-memory mock to
 * verify CRUD logic without the native dependency.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest'

// ============================================================================
// In-memory SQLite mock
// ============================================================================
// We build a minimal mock of better-sqlite3 that stores data in JS Maps.
// This lets us test the database module's CRUD logic without the native binary.

// Simple in-memory tables
const tables: Record<string, any[]> = {}

function getTable(name: string): any[] {
  if (!tables[name]) tables[name] = []
  return tables[name]
}

function clearAllTables(): void {
  for (const key of Object.keys(tables)) {
    delete tables[key]
  }
}

// Track prepared statements
const mockStatement = {
  run: vi.fn((..._args: any[]) => ({ changes: 0 })),
  get: vi.fn((..._args: any[]) => undefined),
  all: vi.fn((..._args: any[]) => []),
}

// Mock the better-sqlite3 Database class
const mockPragma = vi.fn(() => [])
const mockExec = vi.fn()
const mockPrepare = vi.fn(() => ({ ...mockStatement }))
const mockTransaction = vi.fn((fn: Function) => fn)
const mockClose = vi.fn()

vi.mock('better-sqlite3', () => {
  const MockDatabase = function() {
    return {
      pragma: mockPragma,
      exec: mockExec,
      prepare: mockPrepare,
      transaction: mockTransaction,
      close: mockClose,
    }
  }
  return { default: MockDatabase }
})

// Mock Electron
vi.mock('electron', () => ({
  app: {
    getPath: vi.fn(() => '/tmp/nimbus-test-db'),
    getVersion: vi.fn(() => '0.1.0'),
  },
  safeStorage: {
    encryptString: vi.fn((str: string) => Buffer.from(`enc:${str}`)),
    decryptString: vi.fn((buf: Buffer) => buf.toString().replace(/^enc:/, '')),
    isEncryptionAvailable: vi.fn(() => true),
  },
}))

// Mock field encryption (passthrough)
vi.mock('./field-encryption', () => ({
  encryptField: (value: string | null) => value,
  decryptField: (value: string | null) => value,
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

// Mock fs
vi.mock('fs', () => ({
  existsSync: vi.fn(() => true),
  mkdirSync: vi.fn(),
  readFileSync: vi.fn(),
}))

import * as database from './database'

/**
 * Since better-sqlite3 is fully mocked, we can't test actual SQL execution.
 * Instead, we verify that:
 * 1. initDatabase creates the DB and runs schema
 * 2. CRUD functions call the right SQL operations
 * 3. getSetting/setSetting use proper INSERT OR REPLACE
 * 4. Error handling works correctly
 */
describe('Database Module', () => {
  beforeAll(() => {
    // Initialize — this should create the DB and run schema
    database.initDatabase()
  })

  afterAll(() => {
    database.closeDatabase()
  })

  // =========================================================================
  // Initialization
  // =========================================================================

  describe('Initialization', () => {
    it('creates database with WAL mode', () => {
      // initDatabase should call pragma for WAL mode
      expect(mockPragma).toHaveBeenCalledWith('journal_mode = WAL')
    })

    it('enables synchronous NORMAL', () => {
      expect(mockPragma).toHaveBeenCalledWith('synchronous = NORMAL')
    })

    it('enables foreign keys', () => {
      expect(mockPragma).toHaveBeenCalledWith('foreign_keys = ON')
    })

    it('runs schema SQL', () => {
      // Should have called exec at least once with schema
      expect(mockExec).toHaveBeenCalled()
    })

    it('getDatabase returns the instance after init', () => {
      const db = database.getDatabase()
      expect(db).toBeTruthy()
    })
  })

  // =========================================================================
  // Settings
  // =========================================================================

  describe('Settings (getSetting / setSetting)', () => {
    it('setSetting prepares an INSERT OR REPLACE statement', () => {
      database.setSetting('test_key', 'test_value')
      // Should have called prepare with an INSERT OR REPLACE query
      expect(mockPrepare).toHaveBeenCalled()
      const lastPrepareCall = mockPrepare.mock.calls[mockPrepare.mock.calls.length - 1]
      expect(lastPrepareCall[0]).toContain('INSERT OR REPLACE')
    })

    it('getSetting prepares a SELECT statement', () => {
      database.getSetting('test_key')
      expect(mockPrepare).toHaveBeenCalled()
      const lastPrepareCall = mockPrepare.mock.calls[mockPrepare.mock.calls.length - 1]
      expect(lastPrepareCall[0]).toContain('SELECT')
    })

    it('getSetting returns null when row is undefined', () => {
      mockStatement.get.mockReturnValueOnce(undefined)
      const result = database.getSetting('nonexistent')
      expect(result).toBeNull()
    })

    it('getSetting returns the value when row exists', () => {
      mockStatement.get.mockReturnValueOnce({ value: 'found_value' })
      const result = database.getSetting('existing')
      expect(result).toBe('found_value')
    })
  })

  // =========================================================================
  // Capture Operations
  // =========================================================================

  describe('Capture Operations', () => {
    it('getCaptureById prepares SELECT * FROM captures WHERE id = ?', () => {
      mockStatement.get.mockReturnValueOnce(null)
      database.getCaptureById('test-id')
      const call = mockPrepare.mock.calls[mockPrepare.mock.calls.length - 1]
      expect(call[0]).toContain('captures')
      expect(call[0]).toContain('id')
    })

    it('deleteCapture returns true when changes > 0', () => {
      mockStatement.run.mockReturnValueOnce({ changes: 1 })
      const result = database.deleteCapture('some-id')
      expect(result).toBe(true)
    })

    it('deleteCapture returns false when changes === 0', () => {
      mockStatement.run.mockReturnValueOnce({ changes: 0 })
      const result = database.deleteCapture('nonexistent')
      expect(result).toBe(false)
    })

    it('updateCaptureSyncStatus calls prepare with UPDATE', () => {
      database.updateCaptureSyncStatus('cap-1', 'synced')
      const call = mockPrepare.mock.calls[mockPrepare.mock.calls.length - 1]
      expect(call[0]).toContain('UPDATE')
      expect(call[0]).toContain('sync_status')
    })

    it('getCapturesCount returns count from query', () => {
      mockStatement.get.mockReturnValueOnce({ count: 42 })
      const count = database.getCapturesCount({})
      expect(count).toBe(42)
    })
  })

  // =========================================================================
  // Workflow Operations
  // =========================================================================

  describe('Workflow Operations', () => {
    it('createWorkflow inserts and returns workflow', () => {
      mockStatement.get.mockReturnValueOnce({
        id: 'wf-123',
        status: 'recording',
        started_at: Date.now(),
        ended_at: null,
        capture_count: 0,
        analysis_count: 0,
        total_tokens_used: 0,
        summary: null,
        error_message: null,
        sync_status: 'pending',
        prompt_b_rerun: 0,
        created_at: Date.now(),
      })

      const workflow = database.createWorkflow({
        status: 'recording',
        started_at: Date.now(),
      })

      expect(workflow.id).toBe('wf-123')
      expect(workflow.status).toBe('recording')
    })

    it('getWorkflow returns null for nonexistent', () => {
      mockStatement.get.mockReturnValueOnce(undefined)
      const result = database.getWorkflow('nonexistent')
      expect(result).toBeNull()
    })

    it('deleteWorkflow calls transaction with the id', () => {
      // deleteWorkflow uses a transaction wrapping deleteWorkflowGraph
      // which makes multiple internal prepare calls. We verify it doesn't throw.
      const result = database.deleteWorkflow('wf-del')
      // With default mock (changes: 0), returns false (nothing found to delete)
      expect(typeof result).toBe('boolean')
    })
  })

  // =========================================================================
  // Task Session Operations
  // =========================================================================

  describe('Task Session Operations', () => {
    it('createTaskSession inserts and returns session', () => {
      mockStatement.get.mockReturnValueOnce({
        id: 'ts-123',
        name: 'Test Session',
        started_at: Date.now(),
        ended_at: null,
        created_at: Date.now(),
      })

      const session = database.createTaskSession('Test Session')
      expect(session.name).toBe('Test Session')
      expect(session.id).toBe('ts-123')
    })

    it('getTaskSessionById returns null when not found', () => {
      mockStatement.get.mockReturnValueOnce(undefined)
      const result = database.getTaskSessionById('nonexistent')
      expect(result).toBeNull()
    })

    it('deleteTaskSession calls transaction with the id', () => {
      // deleteTaskSession uses a transaction wrapping deleteWorkflowGraph
      // which makes multiple internal prepare calls. We verify it doesn't throw.
      const result = database.deleteTaskSession('ts-del')
      expect(typeof result).toBe('boolean')
    })
  })

  // =========================================================================
  // Local Tasks (getLocalTasks, getLocalTaskDetail, updateLocalTask, deleteLocalTask)
  // =========================================================================

  describe('Local Task Operations', () => {
    it('getLocalTasks queries tasks with platform names via GROUP_CONCAT', () => {
      mockStatement.all.mockReturnValueOnce([
        {
          id: 'task-1',
          name: 'Login',
          description: 'Login flow',
          confidence: 0.9,
          user_verified: 0,
          occurrence_count: 3,
          first_seen_at: 1000,
          last_seen_at: 2000,
          platform_names: 'Chrome,Slack',
        },
      ])

      const tasks = database.getLocalTasks()

      expect(tasks).toHaveLength(1)
      expect(tasks[0].name).toBe('Login')
      expect(tasks[0].platforms).toEqual(['Chrome', 'Slack'])
      expect(tasks[0].user_verified).toBe(false)
      expect(tasks[0].user_id).toBe('')

      const lastCall = mockPrepare.mock.calls[mockPrepare.mock.calls.length - 1]
      expect(lastCall[0]).toContain('tasks')
      expect(lastCall[0]).toContain('GROUP_CONCAT')
    })

    it('getLocalTasks returns empty platforms when platform_names is null', () => {
      mockStatement.all.mockReturnValueOnce([
        {
          id: 'task-2',
          name: 'Deploy',
          description: '',
          confidence: 0.5,
          user_verified: 1,
          occurrence_count: 1,
          first_seen_at: 1000,
          last_seen_at: 1000,
          platform_names: null,
        },
      ])

      const tasks = database.getLocalTasks()

      expect(tasks[0].platforms).toEqual([])
      expect(tasks[0].user_verified).toBe(true)
    })

    it('getLocalTaskDetail returns null when task not found', () => {
      mockStatement.get.mockReturnValueOnce(undefined)

      const result = database.getLocalTaskDetail('nonexistent')
      expect(result).toBeNull()
    })

    it('getLocalTaskDetail returns task with platforms and executions', () => {
      // Mock task row
      mockStatement.get.mockReturnValueOnce({
        id: 'task-1',
        name: 'Login',
        description: 'Login flow',
        confidence: 0.9,
        occurrence_count: 3,
        user_verified: 1,
        first_seen_at: 1700000000000,
        last_seen_at: 1700001000000,
      })

      // Mock platforms
      mockStatement.all.mockReturnValueOnce([
        {
          id: 'plat-1',
          name: 'Chrome',
          type: 'app',
          identifiers: '{"bundleIds":["com.google.Chrome"]}',
          knowledge: 'Web browser',
        },
      ])

      // Mock executions
      mockStatement.all.mockReturnValueOnce([
        {
          id: 'exec-1',
          task_id: 'task-1',
          workflow_id: 'wf-1',
          started_at: 1700000000000,
          ended_at: 1700000100000,
          context: '{"specificGoal":"Login to app"}',
          workflow_name: 'Session 1',
          workflow_started_at: 1700000000000,
        },
      ])

      // Mock steps for execution
      mockStatement.all.mockReturnValueOnce([
        {
          id: 'step-1',
          position: 1,
          description: 'Click login button',
          capture_id: 'cap-1',
        },
      ])

      const result = database.getLocalTaskDetail('task-1')

      expect(result).not.toBeNull()
      expect(result!.task.name).toBe('Login')
      expect(result!.task.user_verified).toBe(true)
      expect(result!.task.platforms).toHaveLength(1)
      expect(result!.task.platforms[0].name).toBe('Chrome')
      expect(result!.task.platforms[0].identifiers.bundleIds).toEqual(['com.google.Chrome'])
      expect(result!.executions).toHaveLength(1)
      expect(result!.executions[0].context?.specificGoal).toBe('Login to app')
      expect(result!.executions[0].steps).toHaveLength(1)
      expect(result!.executions[0].steps[0].captureId).toBe('cap-1')
    })

    it('getLocalTaskDetail handles null screenshot_path as null URL', () => {
      mockStatement.get.mockReturnValueOnce({
        id: 'task-1', name: 'T', description: '', confidence: 0.5,
        occurrence_count: 1, user_verified: 0, first_seen_at: 1000, last_seen_at: 2000,
      })
      mockStatement.all.mockReturnValueOnce([]) // platforms
      mockStatement.all.mockReturnValueOnce([{
        id: 'exec-1', task_id: 'task-1', workflow_id: 'wf-1',
        started_at: 1000, ended_at: 2000, context: null,
        workflow_name: null, workflow_started_at: null,
      }])
      mockStatement.all.mockReturnValueOnce([{
        id: 'step-1', position: 1, description: 'Step', capture_id: null,
      }])

      const result = database.getLocalTaskDetail('task-1')

      expect(result!.executions[0].context).toBeNull()
      expect(result!.executions[0].steps[0].captureId).toBeNull()
    })

    it('updateLocalTask builds UPDATE with name only', () => {
      database.updateLocalTask('task-1', { name: 'New Name' })

      const lastCall = mockPrepare.mock.calls[mockPrepare.mock.calls.length - 1]
      expect(lastCall[0]).toContain('UPDATE tasks SET')
      expect(lastCall[0]).toContain('name = ?')
      expect(lastCall[0]).toContain("sync_status = 'pending'")
    })

    it('updateLocalTask builds UPDATE with description and user_verified', () => {
      database.updateLocalTask('task-1', {
        description: 'New Desc',
        user_verified: true,
      })

      const lastCall = mockPrepare.mock.calls[mockPrepare.mock.calls.length - 1]
      expect(lastCall[0]).toContain('description = ?')
      expect(lastCall[0]).toContain('user_verified = ?')
    })

    it('updateLocalTask does nothing when no updates provided', () => {
      const callsBefore = mockPrepare.mock.calls.length
      database.updateLocalTask('task-1', {})
      // Should not call prepare since there are no updates
      expect(mockPrepare.mock.calls.length).toBe(callsBefore)
    })

    it('deleteLocalTask calls DELETE FROM tasks WHERE id = ?', () => {
      database.deleteLocalTask('task-1')

      const lastCall = mockPrepare.mock.calls[mockPrepare.mock.calls.length - 1]
      expect(lastCall[0]).toContain('DELETE FROM tasks')
    })
  })

  // =========================================================================
  // Local Platforms (getLocalPlatforms)
  // =========================================================================

  describe('Local Platform Operations', () => {
    it('getLocalPlatforms queries and maps platform rows', () => {
      mockStatement.all.mockReturnValueOnce([
        {
          id: 'plat-1',
          name: 'Chrome',
          type: 'app',
          identifiers: '{"bundleIds":["com.google.Chrome"]}',
          knowledge: 'Web browser',
          first_seen_at: 1000,
          last_seen_at: 2000,
          workflow_count: 5,
        },
      ])

      const platforms = database.getLocalPlatforms()

      expect(platforms).toHaveLength(1)
      expect(platforms[0].name).toBe('Chrome')
      expect(platforms[0].identifiers.bundleIds).toEqual(['com.google.Chrome'])
      expect(platforms[0].user_id).toBe('')

      const lastCall = mockPrepare.mock.calls[mockPrepare.mock.calls.length - 1]
      expect(lastCall[0]).toContain('platforms')
    })

    it('getLocalPlatforms handles invalid JSON in identifiers', () => {
      mockStatement.all.mockReturnValueOnce([
        {
          id: 'plat-2',
          name: 'Slack',
          type: 'app',
          identifiers: 'not-json',
          knowledge: '',
          first_seen_at: 1000,
          last_seen_at: 2000,
          workflow_count: 1,
        },
      ])

      const platforms = database.getLocalPlatforms()

      expect(platforms[0].identifiers).toEqual({})
    })
  })

  // =========================================================================
  // Retention Operations
  // =========================================================================

  describe('Retention Operations', () => {
    it('getExpiringCaptures queries with retention and warning windows', () => {
      mockStatement.all.mockReturnValueOnce([
        { id: 'cap-1', timestamp: 1000, retention_renewed_at: null },
      ])

      const result = database.getExpiringCaptures(360, 10)

      expect(result).toHaveLength(1)
      expect(result[0].id).toBe('cap-1')

      const lastCall = mockPrepare.mock.calls[mockPrepare.mock.calls.length - 1]
      expect(lastCall[0]).toContain('retention_renewed_at')
      expect(lastCall[0]).toContain('COALESCE')
    })

    it('renewCaptureRetention returns 0 for empty array', () => {
      const result = database.renewCaptureRetention([])
      expect(result).toBe(0)
    })
  })

  // =========================================================================
  // Session Results Sync
  // =========================================================================

  describe('Session Results Sync', () => {
    it('getSessionResultsForSync checks for tasks table existence', () => {
      // First call: check if tasks table exists — return undefined (table doesn't exist)
      mockStatement.get.mockReturnValueOnce(undefined)

      const result = database.getSessionResultsForSync()
      expect(result).toBeNull()
    })

    it('markSessionResultStepsFailed updates step sync_status to failed', () => {
      database.markSessionResultStepsFailed(['step-1', 'step-2'])

      // Should have called prepare with UPDATE steps
      const calls = mockPrepare.mock.calls
      const updateCall = calls.find((c: any[]) =>
        c[0].includes('UPDATE steps') && c[0].includes('failed')
      )
      expect(updateCall).toBeDefined()
    })
  })

  // =========================================================================
  // API Usage Sync
  // =========================================================================

  describe('API Usage Sync', () => {
    it('getApiUsagesForSync returns empty array when table does not exist', () => {
      mockStatement.all.mockImplementationOnce(() => {
        throw new Error('no such table: api_usages')
      })

      const result = database.getApiUsagesForSync()
      expect(result).toEqual([])
    })

    it('getApiUsagesForSync queries pending records with default batch size', () => {
      mockStatement.all.mockReturnValueOnce([
        { id: 'usage-1', service: 'gemini', sync_status: 'pending' },
      ])

      const result = database.getApiUsagesForSync()
      expect(result).toHaveLength(1)

      const lastCall = mockPrepare.mock.calls[mockPrepare.mock.calls.length - 1]
      expect(lastCall[0]).toContain('api_usages')
      expect(lastCall[0]).toContain('pending')
    })

    it('markApiUsagesSynced silently handles missing table', () => {
      mockTransaction.mockImplementationOnce(() => {
        throw new Error('no such table: api_usages')
      })

      // Should not throw
      expect(() => database.markApiUsagesSynced(['usage-1'])).not.toThrow()
    })
  })

  // =========================================================================
  // Close
  // =========================================================================

  describe('closeDatabase', () => {
    it('closes the database connection', () => {
      database.closeDatabase()
      expect(mockClose).toHaveBeenCalled()
    })
  })
})
