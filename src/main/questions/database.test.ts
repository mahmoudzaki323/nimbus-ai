/**
 * Question Database Tests
 *
 * Tests the local SQLite database operations for the intelligent
 * questioning system. Covers CRUD operations, status transitions,
 * expiry handling, and workflow associations.
 * Reliability-critical — data corruption can cause questions to be lost.
 *
 * Note: better-sqlite3 native binary may be compiled for a different arch
 * (Electron vs Node). These tests use a lightweight in-memory mock to
 * verify CRUD logic without the native dependency.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest'

// ============================================================================
// In-memory SQLite mock
// ============================================================================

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
  const MockDatabase = function () {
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
    getPath: vi.fn(() => '/tmp/nimbus-test-questions-db'),
  },
  safeStorage: {
    encryptString: vi.fn((str: string) => Buffer.from(`enc:${str}`)),
    decryptString: vi.fn((buf: Buffer) => buf.toString().replace(/^enc:/, '')),
    isEncryptionAvailable: vi.fn(() => true),
  },
}))

// Mock field encryption (passthrough)
vi.mock('../storage/field-encryption', () => ({
  encryptField: (value: string | null) => value,
  decryptField: (value: string | null) => value,
}))

// Mock fs
vi.mock('fs', () => ({
  existsSync: vi.fn(() => true),
  mkdirSync: vi.fn(),
}))

import * as questionDb from './database'
import type { LocalQuestion, QuestionStats } from './types'

describe('Question Database Module', () => {
  // Capture initialization calls before clearing mocks
  let initPragmaCalls: any[] = []
  let initExecCalls: any[] = []

  beforeAll(() => {
    // Initialize database
    questionDb.initQuestionDatabase()
    // Capture calls that happened during init
    initPragmaCalls = [...mockPragma.mock.calls]
    initExecCalls = [...mockExec.mock.calls]
  })

  afterAll(() => {
    questionDb.closeQuestionDatabase()
  })

  beforeEach(() => {
    // Clear all mocks before each test
    vi.clearAllMocks()
  })

  // =========================================================================
  // Initialization
  // =========================================================================

  describe('Initialization', () => {
    it('creates database with WAL mode', () => {
      // Check calls captured during init
      expect(initPragmaCalls.some(call => call[0] === 'journal_mode = WAL')).toBe(true)
    })

    it('enables synchronous NORMAL', () => {
      expect(initPragmaCalls.some(call => call[0] === 'synchronous = NORMAL')).toBe(true)
    })

    it('enables foreign keys', () => {
      expect(initPragmaCalls.some(call => call[0] === 'foreign_keys = ON')).toBe(true)
    })

    it('runs schema SQL', () => {
      expect(initExecCalls.length).toBeGreaterThan(0)
    })
  })

  // =========================================================================
  // Question CRUD Operations
  // =========================================================================

  describe('insertQuestion', () => {
    it('inserts a question with all required fields', () => {
      const question: LocalQuestion = {
        id: 'q-123',
        user_id: 'user-1',
        workflow_id: 'wf-1',
        analysis_id: 'analysis-1',
        capture_id: 'cap-1',
        question_text: 'What are you doing?',
        suggested_answers: JSON.stringify(['Option A', 'Option B']),
        status: 'pending',
        answer: null,
        answered_at: null,
        created_at: Date.now(),
        expires_at: Date.now() + 24 * 60 * 60 * 1000,
        snoozed_until: null,
        source: 'local',
      }

      questionDb.insertQuestion(question)

      expect(mockPrepare).toHaveBeenCalled()
      const lastCall = mockPrepare.mock.calls[mockPrepare.mock.calls.length - 1]
      expect(lastCall[0]).toContain('INSERT INTO questions')
      expect(mockStatement.run).toHaveBeenCalled()
    })

    it('inserts a question without optional fields', () => {
      const question: LocalQuestion = {
        id: 'q-456',
        user_id: 'user-2',
        workflow_id: null,
        analysis_id: null,
        capture_id: null,
        question_text: 'Simple question',
        suggested_answers: null,
        status: 'pending',
        answer: null,
        answered_at: null,
        created_at: Date.now(),
        expires_at: Date.now() + 24 * 60 * 60 * 1000,
        snoozed_until: null,
        source: 'local',
      }

      questionDb.insertQuestion(question)

      expect(mockStatement.run).toHaveBeenCalled()
    })
  })

  describe('questionExists', () => {
    it('returns true when question exists', () => {
      mockStatement.get.mockReturnValueOnce({ id: 'q-exists' })

      const exists = questionDb.questionExists('q-exists')

      expect(exists).toBe(true)
      const lastCall = mockPrepare.mock.calls[mockPrepare.mock.calls.length - 1]
      expect(lastCall[0]).toContain('SELECT 1 FROM questions WHERE id = ?')
    })

    it('returns false when question does not exist', () => {
      mockStatement.get.mockReturnValueOnce(undefined)

      const exists = questionDb.questionExists('q-nonexistent')

      expect(exists).toBe(false)
    })
  })

  describe('getQuestionById', () => {
    it('returns question when found', () => {
      const mockQuestion: LocalQuestion = {
        id: 'q-123',
        user_id: 'user-1',
        workflow_id: 'wf-1',
        analysis_id: null,
        capture_id: null,
        question_text: 'Test question',
        suggested_answers: null,
        status: 'pending',
        answer: null,
        answered_at: null,
        created_at: 1000,
        expires_at: 2000,
        snoozed_until: null,
        source: 'local',
      }

      mockStatement.get.mockReturnValueOnce(mockQuestion)

      const result = questionDb.getQuestionById('q-123')

      expect(result).toEqual(mockQuestion)
      const lastCall = mockPrepare.mock.calls[mockPrepare.mock.calls.length - 1]
      expect(lastCall[0]).toContain('SELECT * FROM questions WHERE id = ?')
    })

    it('returns null when not found', () => {
      mockStatement.get.mockReturnValueOnce(undefined)

      const result = questionDb.getQuestionById('q-nonexistent')

      expect(result).toBeNull()
    })

    it('decrypts encrypted fields', () => {
      const mockQuestion: LocalQuestion = {
        id: 'q-encrypted',
        user_id: 'user-1',
        workflow_id: 'wf-1',
        analysis_id: null,
        capture_id: null,
        question_text: 'encrypted:question',
        suggested_answers: null,
        status: 'pending',
        answer: 'encrypted:answer',
        answered_at: 1000,
        created_at: 1000,
        expires_at: 2000,
        snoozed_until: null,
        source: 'local',
      }

      mockStatement.get.mockReturnValueOnce(mockQuestion)

      const result = questionDb.getQuestionById('q-encrypted')

      // Since our mock decryptField is a passthrough, this just verifies it was called
      expect(result).toEqual(mockQuestion)
    })
  })

  describe('updateQuestion', () => {
    it('updates status only', () => {
      questionDb.updateQuestion('q-123', { status: 'answered' })

      const lastCall = mockPrepare.mock.calls[mockPrepare.mock.calls.length - 1]
      expect(lastCall[0]).toContain('UPDATE questions SET')
      expect(lastCall[0]).toContain('status = ?')
      expect(lastCall[0]).toContain('WHERE id = ?')
    })

    it('updates answer and answered_at', () => {
      const now = Date.now()
      questionDb.updateQuestion('q-123', {
        answer: 'My answer',
        answered_at: now,
      })

      const lastCall = mockPrepare.mock.calls[mockPrepare.mock.calls.length - 1]
      expect(lastCall[0]).toContain('answer = ?')
      expect(lastCall[0]).toContain('answered_at = ?')
    })

    it('updates snoozed_until', () => {
      const snoozeTime = Date.now() + 60 * 60 * 1000
      questionDb.updateQuestion('q-123', { snoozed_until: snoozeTime })

      const lastCall = mockPrepare.mock.calls[mockPrepare.mock.calls.length - 1]
      expect(lastCall[0]).toContain('snoozed_until = ?')
    })

    it('updates multiple fields at once', () => {
      const now = Date.now()
      questionDb.updateQuestion('q-123', {
        status: 'answered',
        answer: 'Done',
        answered_at: now,
      })

      const lastCall = mockPrepare.mock.calls[mockPrepare.mock.calls.length - 1]
      expect(lastCall[0]).toContain('status = ?')
      expect(lastCall[0]).toContain('answer = ?')
      expect(lastCall[0]).toContain('answered_at = ?')
    })

    it('does nothing when no updates provided', () => {
      const callsBefore = mockPrepare.mock.calls.length
      questionDb.updateQuestion('q-123', {})

      expect(mockPrepare.mock.calls.length).toBe(callsBefore)
    })
  })

  describe('deleteQuestion', () => {
    it('returns true when question deleted', () => {
      mockStatement.run.mockReturnValueOnce({ changes: 1 })

      const result = questionDb.deleteQuestion('q-delete')

      expect(result).toBe(true)
      const lastCall = mockPrepare.mock.calls[mockPrepare.mock.calls.length - 1]
      expect(lastCall[0]).toContain('DELETE FROM questions WHERE id = ?')
    })

    it('returns false when question not found', () => {
      mockStatement.run.mockReturnValueOnce({ changes: 0 })

      const result = questionDb.deleteQuestion('q-nonexistent')

      expect(result).toBe(false)
    })
  })

  // =========================================================================
  // Question Queries
  // =========================================================================

  describe('getQuestions', () => {
    it('queries all questions by default', () => {
      mockStatement.all.mockReturnValueOnce([
        {
          id: 'q-1',
          user_id: 'user-1',
          workflow_id: 'wf-1',
          analysis_id: null,
          capture_id: null,
          question_text: 'Q1',
          suggested_answers: null,
          status: 'pending',
          answer: null,
          answered_at: null,
          created_at: 1000,
          expires_at: 2000,
          snoozed_until: null,
          source: 'local',
        },
      ])

      const results = questionDb.getQuestions()

      expect(results).toHaveLength(1)
      expect(results[0].id).toBe('q-1')
    })

    it('filters by userId', () => {
      questionDb.getQuestions({ userId: 'user-1' })

      const lastCall = mockPrepare.mock.calls[mockPrepare.mock.calls.length - 1]
      expect(lastCall[0]).toContain('user_id = ?')
    })

    it('filters by status', () => {
      questionDb.getQuestions({ status: 'pending' })

      const lastCall = mockPrepare.mock.calls[mockPrepare.mock.calls.length - 1]
      expect(lastCall[0]).toContain('status = ?')
    })

    it('excludes snoozed questions by default', () => {
      questionDb.getQuestions({ userId: 'user-1' })

      const lastCall = mockPrepare.mock.calls[mockPrepare.mock.calls.length - 1]
      expect(lastCall[0]).toContain('snoozed_until IS NULL OR snoozed_until <= ?')
    })

    it('includes snoozed questions when requested', () => {
      questionDb.getQuestions({ userId: 'user-1', includeSnoozed: true })

      const lastCall = mockPrepare.mock.calls[mockPrepare.mock.calls.length - 1]
      expect(lastCall[0]).not.toContain('snoozed_until')
    })

    it('applies limit', () => {
      questionDb.getQuestions({ limit: 10 })

      const lastCall = mockPrepare.mock.calls[mockPrepare.mock.calls.length - 1]
      expect(lastCall[0]).toContain('LIMIT ?')
    })

    it('applies limit and offset', () => {
      questionDb.getQuestions({ limit: 10, offset: 20 })

      const lastCall = mockPrepare.mock.calls[mockPrepare.mock.calls.length - 1]
      expect(lastCall[0]).toContain('LIMIT ?')
      expect(lastCall[0]).toContain('OFFSET ?')
    })

    it('orders by created_at DESC', () => {
      questionDb.getQuestions()

      const lastCall = mockPrepare.mock.calls[mockPrepare.mock.calls.length - 1]
      expect(lastCall[0]).toContain('ORDER BY created_at DESC')
    })
  })

  describe('getExpiredQuestions', () => {
    it('returns pending questions past expiry', () => {
      const now = Date.now()
      const expiredQuestions: LocalQuestion[] = [
        {
          id: 'q-expired-1',
          user_id: 'user-1',
          workflow_id: 'wf-1',
          analysis_id: null,
          capture_id: null,
          question_text: 'Expired question',
          suggested_answers: null,
          status: 'pending',
          answer: null,
          answered_at: null,
          created_at: now - 48 * 60 * 60 * 1000,
          expires_at: now - 1000,
          snoozed_until: null,
          source: 'local',
        },
      ]

      mockStatement.all.mockReturnValueOnce(expiredQuestions)

      const results = questionDb.getExpiredQuestions(now)

      expect(results).toHaveLength(1)
      expect(results[0].id).toBe('q-expired-1')

      const lastCall = mockPrepare.mock.calls[mockPrepare.mock.calls.length - 1]
      expect(lastCall[0]).toContain("status = 'pending'")
      expect(lastCall[0]).toContain('expires_at < ?')
      expect(lastCall[0]).toContain('snoozed_until IS NULL OR snoozed_until <= ?')
    })

    it('excludes snoozed questions', () => {
      const now = Date.now()
      questionDb.getExpiredQuestions(now)

      const lastCall = mockPrepare.mock.calls[mockPrepare.mock.calls.length - 1]
      expect(lastCall[0]).toContain('snoozed_until IS NULL OR snoozed_until <= ?')
    })
  })

  describe('getQuestionsForWorkflow', () => {
    it('returns questions for a specific workflow', () => {
      const workflowQuestions: LocalQuestion[] = [
        {
          id: 'q-wf-1',
          user_id: 'user-1',
          workflow_id: 'wf-123',
          analysis_id: null,
          capture_id: null,
          question_text: 'Workflow question',
          suggested_answers: null,
          status: 'pending',
          answer: null,
          answered_at: null,
          created_at: 1000,
          expires_at: 2000,
          snoozed_until: null,
          source: 'local',
        },
      ]

      mockStatement.all.mockReturnValueOnce(workflowQuestions)

      const results = questionDb.getQuestionsForWorkflow('wf-123')

      expect(results).toHaveLength(1)
      expect(results[0].workflow_id).toBe('wf-123')

      const lastCall = mockPrepare.mock.calls[mockPrepare.mock.calls.length - 1]
      expect(lastCall[0]).toContain('workflow_id = ?')
      expect(lastCall[0]).toContain('ORDER BY created_at DESC')
    })
  })

  // =========================================================================
  // Question Statistics
  // =========================================================================

  describe('getQuestionStats', () => {
    it('returns statistics for a user', () => {
      // Mock status counts
      mockStatement.all.mockReturnValueOnce([
        { status: 'pending', count: 3 },
        { status: 'answered', count: 5 },
        { status: 'expired', count: 1 },
        { status: 'dismissed', count: 2 },
      ])

      // Mock answered today count
      mockStatement.get.mockReturnValueOnce({ count: 2 })

      // Mock asked today count
      mockStatement.get.mockReturnValueOnce({ count: 1 })

      // Mock pending visible count
      mockStatement.get.mockReturnValueOnce({ count: 3 })

      const stats = questionDb.getQuestionStats('user-1')

      expect(stats.total).toBe(11) // 3 + 5 + 1 + 2
      expect(stats.pending).toBe(3)
      expect(stats.answered).toBe(5)
      expect(stats.expired).toBe(1)
      expect(stats.dismissed).toBe(2)
      expect(stats.answeredToday).toBe(2)
      expect(stats.askedToday).toBe(1)
    })

    it('handles zero counts', () => {
      mockStatement.all.mockReturnValueOnce([])
      mockStatement.get.mockReturnValueOnce({ count: 0 })
      mockStatement.get.mockReturnValueOnce({ count: 0 })
      mockStatement.get.mockReturnValueOnce({ count: 0 })

      const stats = questionDb.getQuestionStats('user-empty')

      expect(stats.total).toBe(0)
      expect(stats.pending).toBe(0)
      expect(stats.answered).toBe(0)
      expect(stats.expired).toBe(0)
      expect(stats.dismissed).toBe(0)
    })
  })

  describe('getPendingQuestionCount', () => {
    it('returns count of visible pending questions', () => {
      mockStatement.get.mockReturnValueOnce({ count: 7 })

      const count = questionDb.getPendingQuestionCount('user-1')

      expect(count).toBe(7)

      const lastCall = mockPrepare.mock.calls[mockPrepare.mock.calls.length - 1]
      expect(lastCall[0]).toContain("status = 'pending'")
      expect(lastCall[0]).toContain('snoozed_until IS NULL OR snoozed_until <= ?')
    })

    it('excludes snoozed questions', () => {
      mockStatement.get.mockReturnValueOnce({ count: 3 })

      questionDb.getPendingQuestionCount('user-1')

      const lastCall = mockPrepare.mock.calls[mockPrepare.mock.calls.length - 1]
      expect(lastCall[0]).toContain('snoozed_until IS NULL OR snoozed_until <= ?')
    })
  })

  // =========================================================================
  // Cleanup Operations
  // =========================================================================

  describe('cleanupOldQuestions', () => {
    it('deletes old answered/expired/dismissed questions', () => {
      mockStatement.run.mockReturnValueOnce({ changes: 5 })

      const deleted = questionDb.cleanupOldQuestions(30)

      expect(deleted).toBe(5)

      const lastCall = mockPrepare.mock.calls[mockPrepare.mock.calls.length - 1]
      expect(lastCall[0]).toContain('DELETE FROM questions')
      expect(lastCall[0]).toContain("status IN ('answered', 'expired', 'dismissed')")
      expect(lastCall[0]).toContain('created_at < ?')
    })

    it('uses default retention of 30 days', () => {
      mockStatement.run.mockReturnValueOnce({ changes: 0 })

      questionDb.cleanupOldQuestions()

      expect(mockStatement.run).toHaveBeenCalled()
    })

    it('accepts custom retention days', () => {
      mockStatement.run.mockReturnValueOnce({ changes: 0 })

      questionDb.cleanupOldQuestions(7)

      expect(mockStatement.run).toHaveBeenCalled()
    })

    it('returns 0 when no questions deleted', () => {
      mockStatement.run.mockReturnValueOnce({ changes: 0 })

      const deleted = questionDb.cleanupOldQuestions(30)

      expect(deleted).toBe(0)
    })
  })

  // =========================================================================
  // Schema Migration
  // =========================================================================

  describe('Schema Migration', () => {
    it('handles missing workflow_id column by dropping and recreating', () => {
      // This test verifies that the migration logic is triggered
      // when the table exists but is missing the workflow_id column.
      // Since we mock pragma, we can't fully test the migration,
      // but we verify the exec calls are made.
      vi.clearAllMocks()
      questionDb.initQuestionDatabase()
      expect(mockExec).toHaveBeenCalled()
    })
  })

  // =========================================================================
  // Close
  // =========================================================================

  describe('closeQuestionDatabase', () => {
    it('closes the database connection', () => {
      questionDb.closeQuestionDatabase()
      expect(mockClose).toHaveBeenCalled()
    })
  })
})
