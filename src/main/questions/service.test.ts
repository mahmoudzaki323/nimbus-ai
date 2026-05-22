/**
 * Question Service Tests
 *
 * Tests the intelligent questioning system that manages question
 * creation, answer/dismiss/snooze state transitions, and expiration.
 * Reliability-critical — broken question flow affects AI understanding.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest'

// Mock Electron
vi.mock('electron', () => {
  const mockWindow = {
    webContents: { send: vi.fn() },
    isDestroyed: vi.fn(() => false),
    show: vi.fn(),
    focus: vi.fn(),
  }
  return {
    BrowserWindow: {
      getAllWindows: vi.fn(() => [mockWindow]),
    },
    Notification: class {
      static isSupported = vi.fn(() => false) // Disable notifications in tests
      show = vi.fn()
      on = vi.fn()
    },
    app: {
      getPath: vi.fn(() => '/tmp/nimbus-test-questions'),
    },
  }
})

// Mock the question database
const mockQuestions = new Map<string, any>()

vi.mock('./database', () => ({
  initQuestionDatabase: vi.fn(),
  insertQuestion: vi.fn((q: any) => {
    mockQuestions.set(q.id, { ...q })
  }),
  getQuestionById: vi.fn((id: string) => {
    return mockQuestions.get(id) ?? null
  }),
  updateQuestion: vi.fn((id: string, updates: any) => {
    const existing = mockQuestions.get(id)
    if (existing) {
      Object.assign(existing, updates)
      mockQuestions.set(id, existing)
    }
  }),
  deleteQuestion: vi.fn((id: string) => {
    return mockQuestions.delete(id)
  }),
  getQuestions: vi.fn((options: any) => {
    const results: any[] = []
    for (const q of mockQuestions.values()) {
      if (options.userId && q.user_id !== options.userId) continue
      if (options.status && options.status !== 'all' && q.status !== options.status) continue
      results.push(q)
    }
    return results.slice(0, options.limit || results.length)
  }),
  getExpiredQuestions: vi.fn((now: number) => {
    const expired: any[] = []
    for (const q of mockQuestions.values()) {
      if (q.status === 'pending' && q.expires_at < now) {
        expired.push(q)
      }
    }
    return expired
  }),
  getQuestionsForWorkflow: vi.fn((workflowId: string) => {
    return Array.from(mockQuestions.values()).filter(
      (q) => q.workflow_id === workflowId
    )
  }),
  getQuestionStats: vi.fn((userId: string) => {
    let pending = 0, answered = 0, expired = 0, dismissed = 0
    for (const q of mockQuestions.values()) {
      if (q.user_id !== userId) continue
      if (q.status === 'pending') pending++
      else if (q.status === 'answered') answered++
      else if (q.status === 'expired') expired++
      else if (q.status === 'dismissed') dismissed++
    }
    return {
      total: pending + answered + expired + dismissed,
      pending,
      answered,
      expired,
      dismissed,
      answeredToday: 0,
      askedToday: 0,
    }
  }),
  closeQuestionDatabase: vi.fn(),
}))

// Mock storage database (used for workflow lookups)
vi.mock('../storage/database', () => ({
  getWorkflow: vi.fn(() => null),
}))

// Mock floating window
vi.mock('../floating-window', () => ({
  showFloatingWindow: vi.fn(),
  getFloatingWindow: vi.fn(() => null),
}))

// Mock AI orchestrator
vi.mock('../ai/session-ai-orchestrator', () => ({
  getSessionAIOrchestrator: vi.fn(() => ({
    rerunPromptB: vi.fn(async () => {}),
  })),
}))

// Mock UUID
vi.mock('../lib/uuid', () => ({
  generateUUID: vi.fn(async () => `q-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`),
}))

import {
  initQuestionService,
  shutdownQuestionService,
  createQuestion,
  answerQuestion,
  dismissQuestion,
  snoozeQuestion,
  shouldAskQuestion,
  getPendingQuestions,
  getQuestion,
  getQuestionStats,
  getPendingCount,
} from './service'

describe('Question Service', () => {
  beforeEach(() => {
    mockQuestions.clear()
    // Reset initialization state by shutting down first
    shutdownQuestionService()
    initQuestionService()
  })

  // =========================================================================
  // shouldAskQuestion
  // =========================================================================

  describe('shouldAskQuestion', () => {
    it('returns true for "curious" mode (default)', () => {
      expect(shouldAskQuestion('user-1')).toBe(true)
    })

    it('returns true for "interactive" mode', () => {
      expect(shouldAskQuestion('user-1', 'interactive')).toBe(true)
    })

    it('returns false for "off" mode', () => {
      expect(shouldAskQuestion('user-1', 'off')).toBe(false)
    })
  })

  // =========================================================================
  // Question Creation
  // =========================================================================

  describe('createQuestion', () => {
    it('creates a question with required fields', async () => {
      const question = await createQuestion({
        userId: 'user-1',
        workflowId: 'workflow-1',
        questionText: 'What are you doing?',
      })

      expect(question).not.toBeNull()
      expect(question!.question_text).toBe('What are you doing?')
      expect(question!.status).toBe('pending')
      expect(question!.user_id).toBe('user-1')
      expect(question!.workflow_id).toBe('workflow-1')
    })

    it('creates a question with suggested answers', async () => {
      const question = await createQuestion({
        userId: 'user-1',
        workflowId: 'workflow-1',
        questionText: 'What are you doing?',
        suggestedAnswers: ['Coding', 'Reading', 'Browsing'],
      })

      expect(question).not.toBeNull()
      expect(question!.suggested_answers).toEqual(['Coding', 'Reading', 'Browsing'])
    })

    it('sets 24h expiry by default', async () => {
      const before = Date.now()
      const question = await createQuestion({
        userId: 'user-1',
        workflowId: 'workflow-1',
        questionText: 'Test?',
      })

      const expectedExpiry = before + 24 * 60 * 60 * 1000
      expect(question!.expires_at).toBeGreaterThanOrEqual(expectedExpiry - 1000)
      expect(question!.expires_at).toBeLessThanOrEqual(expectedExpiry + 1000)
    })

    it('allows custom expiry', async () => {
      const before = Date.now()
      const question = await createQuestion({
        userId: 'user-1',
        workflowId: 'workflow-1',
        questionText: 'Test?',
        expiresIn: 1, // 1 hour
      })

      const expectedExpiry = before + 1 * 60 * 60 * 1000
      expect(question!.expires_at).toBeGreaterThanOrEqual(expectedExpiry - 1000)
      expect(question!.expires_at).toBeLessThanOrEqual(expectedExpiry + 1000)
    })
  })

  // =========================================================================
  // Answer Question
  // =========================================================================

  describe('answerQuestion', () => {
    it('answers a pending question', async () => {
      const question = await createQuestion({
        userId: 'user-1',
        workflowId: 'workflow-1',
        questionText: 'What are you doing?',
      })

      const result = answerQuestion({
        questionId: question!.id,
        answer: 'Writing code',
      })

      expect(result).toBe(true)

      // Verify the question was updated in the mock store
      const updated = mockQuestions.get(question!.id)
      expect(updated.status).toBe('answered')
      expect(updated.answer).toBe('Writing code')
      expect(updated.answered_at).toBeGreaterThan(0)
    })

    it('returns false for nonexistent question', () => {
      expect(answerQuestion({ questionId: 'fake-id', answer: 'test' })).toBe(false)
    })

    it('returns false for already answered question', async () => {
      const question = await createQuestion({
        userId: 'user-1',
        workflowId: 'workflow-1',
        questionText: 'Test?',
      })

      answerQuestion({ questionId: question!.id, answer: 'First answer' })

      // Try to answer again
      const result = answerQuestion({ questionId: question!.id, answer: 'Second answer' })
      expect(result).toBe(false)
    })
  })

  // =========================================================================
  // Dismiss Question
  // =========================================================================

  describe('dismissQuestion', () => {
    it('dismisses a pending question', async () => {
      const question = await createQuestion({
        userId: 'user-1',
        workflowId: 'workflow-1',
        questionText: 'Dismiss me?',
      })

      const result = dismissQuestion(question!.id)
      expect(result).toBe(true)

      const updated = mockQuestions.get(question!.id)
      expect(updated.status).toBe('dismissed')
    })

    it('returns false for nonexistent question', () => {
      expect(dismissQuestion('fake-id')).toBe(false)
    })

    it('returns false for already dismissed question', async () => {
      const question = await createQuestion({
        userId: 'user-1',
        workflowId: 'workflow-1',
        questionText: 'Test?',
      })

      dismissQuestion(question!.id)
      expect(dismissQuestion(question!.id)).toBe(false)
    })
  })

  // =========================================================================
  // Snooze Question
  // =========================================================================

  describe('snoozeQuestion', () => {
    it('snoozes a pending question for 1 hour by default', async () => {
      const question = await createQuestion({
        userId: 'user-1',
        workflowId: 'workflow-1',
        questionText: 'Snooze me?',
      })

      const before = Date.now()
      const result = snoozeQuestion(question!.id)
      expect(result).toBe(true)

      const updated = mockQuestions.get(question!.id)
      const expectedSnooze = before + 1 * 60 * 60 * 1000
      expect(updated.snoozed_until).toBeGreaterThanOrEqual(expectedSnooze - 1000)
      expect(updated.snoozed_until).toBeLessThanOrEqual(expectedSnooze + 1000)
    })

    it('snoozes for custom duration', async () => {
      const question = await createQuestion({
        userId: 'user-1',
        workflowId: 'workflow-1',
        questionText: 'Custom snooze?',
      })

      const before = Date.now()
      snoozeQuestion(question!.id, 4) // 4 hours

      const updated = mockQuestions.get(question!.id)
      const expectedSnooze = before + 4 * 60 * 60 * 1000
      expect(updated.snoozed_until).toBeGreaterThanOrEqual(expectedSnooze - 1000)
      expect(updated.snoozed_until).toBeLessThanOrEqual(expectedSnooze + 1000)
    })

    it('returns false for nonexistent question', () => {
      expect(snoozeQuestion('fake-id')).toBe(false)
    })

    it('returns false for non-pending question', async () => {
      const question = await createQuestion({
        userId: 'user-1',
        workflowId: 'workflow-1',
        questionText: 'Already answered',
      })

      answerQuestion({ questionId: question!.id, answer: 'done' })
      expect(snoozeQuestion(question!.id)).toBe(false)
    })
  })

  // =========================================================================
  // State Transition Guards
  // =========================================================================

  describe('State Transition Guards', () => {
    it('cannot answer a dismissed question', async () => {
      const question = await createQuestion({
        userId: 'user-1',
        workflowId: 'workflow-1',
        questionText: 'Test?',
      })

      dismissQuestion(question!.id)
      expect(answerQuestion({ questionId: question!.id, answer: 'late' })).toBe(false)
    })

    it('cannot dismiss an answered question', async () => {
      const question = await createQuestion({
        userId: 'user-1',
        workflowId: 'workflow-1',
        questionText: 'Test?',
      })

      answerQuestion({ questionId: question!.id, answer: 'done' })
      expect(dismissQuestion(question!.id)).toBe(false)
    })

    it('cannot snooze an answered question', async () => {
      const question = await createQuestion({
        userId: 'user-1',
        workflowId: 'workflow-1',
        questionText: 'Test?',
      })

      answerQuestion({ questionId: question!.id, answer: 'done' })
      expect(snoozeQuestion(question!.id)).toBe(false)
    })
  })

  // =========================================================================
  // Statistics
  // =========================================================================

  describe('Statistics', () => {
    it('returns question stats', async () => {
      await createQuestion({
        userId: 'stats-user',
        workflowId: 'wf-1',
        questionText: 'Q1',
      })
      await createQuestion({
        userId: 'stats-user',
        workflowId: 'wf-1',
        questionText: 'Q2',
      })

      const stats = getQuestionStats('stats-user')
      expect(stats.total).toBeGreaterThanOrEqual(2)
      expect(stats.pending).toBeGreaterThanOrEqual(2)
    })

    it('returns pending count', async () => {
      await createQuestion({
        userId: 'count-user',
        workflowId: 'wf-1',
        questionText: 'Count me',
      })

      const count = getPendingCount('count-user')
      expect(count).toBeGreaterThanOrEqual(1)
    })
  })
})
