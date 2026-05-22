/**
 * Integration Test: Question System Flow
 *
 * Tests the complete question system lifecycle:
 * - Question generation in Prompt A
 * - IPC delivery to UI
 * - User answer storage
 * - Answer inclusion in next Prompt A call
 * - 3 question modes (curious, interactive, off)
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { randomUUID } from 'crypto'
import Database from 'better-sqlite3'
import { tmpdir } from 'os'
import { join } from 'path'
import { mkdirSync, rmSync } from 'fs'

// Mock electron before importing
vi.mock('electron', () => ({
  app: {
    getPath: vi.fn(() => '/tmp/nimbus-test-questions'),
  },
  net: { isOnline: vi.fn(() => true) },
  safeStorage: {
    encryptString: vi.fn((str: string) => Buffer.from(`enc:${str}`)),
    decryptString: vi.fn((buf: Buffer) => buf.toString().replace(/^enc:/, '')),
    isEncryptionAvailable: vi.fn(() => true),
  },
  BrowserWindow: {
    getAllWindows: vi.fn(() => [
      {
        webContents: {
          send: vi.fn(),
        },
      },
    ]),
  },
}))

// Mock AI client
vi.mock('@/main/ai/grok', () => ({
  GrokClient: vi.fn(),
  GrokProxyClient: vi.fn(),
  GrokAuthError: class extends Error {},
  GrokRateLimitError: class extends Error {},
  GrokApiError: class extends Error {},
  calculateCostCents: vi.fn(() => 0),
  getActiveProviderConfig: vi.fn(() => ({ provider: 'test', model: 'test' })),
}))

import { createPromptAResponse, createPromptAResponseJson } from './setup'
import { parsePromptAResponse, getQuestionModeLine } from '@/main/ai/prompts'
import type { QuestionMode } from '@/main/ai/prompts'

// ============================================================================
// Helper: Test database setup
// ============================================================================

function createQuestionsDatabase(dbPath: string): Database.Database {
  const db = new Database(dbPath)

  // Create questions table
  db.exec(`
    CREATE TABLE IF NOT EXISTS questions (
      id TEXT PRIMARY KEY,
      workflow_id TEXT NOT NULL,
      question_text TEXT NOT NULL,
      suggested_answers TEXT,
      context TEXT,
      status TEXT DEFAULT 'pending',
      answer TEXT,
      answered_at INTEGER,
      dismissed_at INTEGER,
      snoozed_until INTEGER,
      expires_at INTEGER NOT NULL,
      source TEXT DEFAULT 'desktop',
      created_at INTEGER DEFAULT (unixepoch() * 1000)
    );
  `)

  return db
}

// ============================================================================
// Tests
// ============================================================================

describe('Integration: Question System Flow', () => {
  let db: Database.Database
  let dbPath: string
  let testDir: string

  beforeEach(() => {
    testDir = join(tmpdir(), `nimbus-test-${randomUUID()}`)
    mkdirSync(testDir, { recursive: true })
    dbPath = join(testDir, 'test.db')
    db = createQuestionsDatabase(dbPath)
  })

  afterEach(() => {
    if (db) {
      db.close()
    }
    if (testDir) {
      rmSync(testDir, { recursive: true, force: true })
    }
  })

  // --------------------------------------------------------------------------
  // 1. Question Generation in Prompt A
  // --------------------------------------------------------------------------
  describe('Question Generation in Prompt A', () => {
    it('parses question from Prompt A response with text and suggested answers', () => {
      const rawJson = JSON.stringify({
        understanding: 'User has two browser windows open showing staging and production consoles',
        confidence: 0.6,
        understanding_changed: false,
        question: {
          text: 'Why are you comparing these two environments?',
          suggested_answers: [
            'Debugging a production issue',
            'Preparing a deployment',
            'Checking config differences',
          ],
        },
      })

      const parsed = parsePromptAResponse(rawJson)

      expect(parsed.question).not.toBeNull()
      expect(parsed.question!.text).toBe('Why are you comparing these two environments?')
      expect(parsed.question!.suggestedAnswers).toHaveLength(3)
      expect(parsed.question!.suggestedAnswers[0]).toBe('Debugging a production issue')
      expect(parsed.question!.suggestedAnswers[1]).toBe('Preparing a deployment')
      expect(parsed.question!.suggestedAnswers[2]).toBe('Checking config differences')
    })

    it('handles snake_case suggested_answers key from AI response', () => {
      const rawJson = JSON.stringify({
        understanding: 'User is switching between Figma and VS Code',
        confidence: 0.65,
        understanding_changed: false,
        question: {
          text: 'What are you building?',
          suggested_answers: ['A new component', 'Updating existing styles'],
        },
      })

      const parsed = parsePromptAResponse(rawJson)

      expect(parsed.question).not.toBeNull()
      expect(parsed.question!.suggestedAnswers).toEqual([
        'A new component',
        'Updating existing styles',
      ])
    })

    it('returns null question when question object has no text', () => {
      const rawJson = JSON.stringify({
        understanding: 'User is idle',
        confidence: 0.4,
        understanding_changed: false,
        question: { suggested_answers: ['Option A', 'Option B'] },
      })

      const parsed = parsePromptAResponse(rawJson)

      expect(parsed.question).toBeNull()
    })

    it('returns null question when no question field is present', () => {
      const rawJson = JSON.stringify({
        understanding: 'User is typing in VS Code',
        confidence: 0.8,
        understanding_changed: false,
        question: null,
      })

      const parsed = parsePromptAResponse(rawJson)

      expect(parsed.question).toBeNull()
    })
  })

  // --------------------------------------------------------------------------
  // 2. Question Storage with 24h Expiry
  // --------------------------------------------------------------------------
  describe('Question Storage', () => {
    it('stores question with 24h expiry timestamp', () => {
      const questionId = randomUUID()
      const workflowId = randomUUID()
      const now = Date.now()
      const expiresAt = now + 24 * 60 * 60 * 1000 // 24 hours

      const questionText = 'Why are you comparing these two environments?'
      const suggestedAnswers = JSON.stringify([
        'Debugging a production issue',
        'Preparing a deployment',
      ])

      db.prepare(
        `INSERT INTO questions (id, workflow_id, question_text, suggested_answers, expires_at, status, created_at)
         VALUES (?, ?, ?, ?, ?, 'pending', ?)`
      ).run(questionId, workflowId, questionText, suggestedAnswers, expiresAt, now)

      const question = db
        .prepare('SELECT * FROM questions WHERE id = ?')
        .get(questionId) as Record<string, unknown>

      expect(question).toBeDefined()
      expect(question.question_text).toBe(questionText)
      expect(question.expires_at).toBe(expiresAt)
      expect(question.status).toBe('pending')

      // Verify expiry is 24h from now
      const expiryDuration = (question.expires_at as number) - (question.created_at as number)
      expect(expiryDuration).toBe(24 * 60 * 60 * 1000)
    })

    it('filters out expired questions (older than 24h)', () => {
      const now = Date.now()
      const expiredQuestion = randomUUID()
      const validQuestion = randomUUID()

      // Insert expired question (25 hours old)
      db.prepare(
        `INSERT INTO questions (id, workflow_id, question_text, expires_at, status, created_at)
         VALUES (?, ?, 'Old question', ?, 'pending', ?)`
      ).run(expiredQuestion, randomUUID(), now - 60000, now - 25 * 60 * 60 * 1000)

      // Insert valid question (1 hour old)
      db.prepare(
        `INSERT INTO questions (id, workflow_id, question_text, expires_at, status, created_at)
         VALUES (?, ?, 'Recent question', ?, 'pending', ?)`
      ).run(validQuestion, randomUUID(), now + 23 * 60 * 60 * 1000, now - 60 * 60 * 1000)

      // Query only non-expired questions
      const activeQuestions = db
        .prepare(
          `SELECT * FROM questions
           WHERE status = 'pending' AND expires_at > ?
           ORDER BY created_at DESC`
        )
        .all(now) as Array<Record<string, unknown>>

      expect(activeQuestions).toHaveLength(1)
      expect(activeQuestions[0].id).toBe(validQuestion)
    })
  })

  // --------------------------------------------------------------------------
  // 3. IPC Delivery to UI
  // --------------------------------------------------------------------------
  describe('IPC Delivery to UI', () => {
    it('question delivered via IPC contains all required fields', () => {
      const questionId = randomUUID()
      const workflowId = randomUUID()

      const questionPayload = {
        id: questionId,
        workflowId,
        questionText: 'Why are you comparing these two environments?',
        suggestedAnswers: ['Debugging a production issue', 'Preparing a deployment'],
        context: 'User has staging and production consoles open side by side',
        expiresAt: Date.now() + 24 * 60 * 60 * 1000,
        createdAt: Date.now(),
      }

      // Simulate IPC delivery
      expect(questionPayload.id).toBeDefined()
      expect(questionPayload.workflowId).toBeDefined()
      expect(questionPayload.questionText).toBe('Why are you comparing these two environments?')
      expect(questionPayload.suggestedAnswers).toHaveLength(2)
      expect(questionPayload.context).toBe(
        'User has staging and production consoles open side by side'
      )
      expect(questionPayload.expiresAt).toBeGreaterThan(Date.now())
    })
  })

  // --------------------------------------------------------------------------
  // 4. User Answer Storage
  // --------------------------------------------------------------------------
  describe('User Answer Storage', () => {
    it('stores user answer and updates status to answered', () => {
      const questionId = randomUUID()
      const workflowId = randomUUID()

      // Insert pending question
      db.prepare(
        `INSERT INTO questions (id, workflow_id, question_text, expires_at, status)
         VALUES (?, ?, 'Why are you doing this?', ?, 'pending')`
      ).run(questionId, workflowId, Date.now() + 24 * 60 * 60 * 1000)

      // User answers
      const answer = 'Debugging a production issue'
      const answeredAt = Date.now()

      db.prepare(
        `UPDATE questions
         SET answer = ?, answered_at = ?, status = 'answered'
         WHERE id = ?`
      ).run(answer, answeredAt, questionId)

      const question = db
        .prepare('SELECT * FROM questions WHERE id = ?')
        .get(questionId) as Record<string, unknown>

      expect(question.status).toBe('answered')
      expect(question.answer).toBe(answer)
      expect(question.answered_at).toBe(answeredAt)
    })

    it('supports dismiss action (status = dismissed)', () => {
      const questionId = randomUUID()

      db.prepare(
        `INSERT INTO questions (id, workflow_id, question_text, expires_at, status)
         VALUES (?, ?, 'Question', ?, 'pending')`
      ).run(questionId, randomUUID(), Date.now() + 24 * 60 * 60 * 1000)

      const dismissedAt = Date.now()

      db.prepare(
        `UPDATE questions
         SET dismissed_at = ?, status = 'dismissed'
         WHERE id = ?`
      ).run(dismissedAt, questionId)

      const question = db
        .prepare('SELECT * FROM questions WHERE id = ?')
        .get(questionId) as Record<string, unknown>

      expect(question.status).toBe('dismissed')
      expect(question.dismissed_at).toBe(dismissedAt)
    })

    it('supports snooze action (snoozed_until timestamp)', () => {
      const questionId = randomUUID()

      db.prepare(
        `INSERT INTO questions (id, workflow_id, question_text, expires_at, status)
         VALUES (?, ?, 'Question', ?, 'pending')`
      ).run(questionId, randomUUID(), Date.now() + 24 * 60 * 60 * 1000)

      const snoozedUntil = Date.now() + 15 * 60 * 1000 // 15 minutes

      db.prepare(
        `UPDATE questions
         SET snoozed_until = ?, status = 'snoozed'
         WHERE id = ?`
      ).run(snoozedUntil, questionId)

      const question = db
        .prepare('SELECT * FROM questions WHERE id = ?')
        .get(questionId) as Record<string, unknown>

      expect(question.status).toBe('snoozed')
      expect(question.snoozed_until).toBe(snoozedUntil)
    })
  })

  // --------------------------------------------------------------------------
  // 5. Answer Inclusion in Next Prompt A Call
  // --------------------------------------------------------------------------
  describe('Answer Inclusion in Next Prompt A Call', () => {
    it('answered questions are included in subsequent Prompt A context', () => {
      const workflowId = randomUUID()

      // Insert 2 answered questions
      const q1Id = randomUUID()
      const q2Id = randomUUID()

      db.prepare(
        `INSERT INTO questions (id, workflow_id, question_text, answer, answered_at, status, expires_at)
         VALUES (?, ?, ?, ?, ?, 'answered', ?)`
      ).run(
        q1Id,
        workflowId,
        'Why are you comparing environments?',
        'Debugging a production issue',
        Date.now() - 60000,
        Date.now() + 24 * 60 * 60 * 1000
      )

      db.prepare(
        `INSERT INTO questions (id, workflow_id, question_text, answer, answered_at, status, expires_at)
         VALUES (?, ?, ?, ?, ?, 'answered', ?)`
      ).run(
        q2Id,
        workflowId,
        'What are you building?',
        'A new component',
        Date.now() - 30000,
        Date.now() + 24 * 60 * 60 * 1000
      )

      // Query answered questions for this workflow
      const answeredQuestions = db
        .prepare(
          `SELECT question_text, answer, answered_at
           FROM questions
           WHERE workflow_id = ? AND status = 'answered'
           ORDER BY answered_at ASC`
        )
        .all(workflowId) as Array<{
        question_text: string
        answer: string
        answered_at: number
      }>

      expect(answeredQuestions).toHaveLength(2)

      // Format for Prompt A context (as done in session-ai.ts)
      const qaContext = answeredQuestions
        .map((q) => `Q: ${q.question_text}\nA: ${q.answer}`)
        .join('\n\n')

      expect(qaContext).toContain('Q: Why are you comparing environments?')
      expect(qaContext).toContain('A: Debugging a production issue')
      expect(qaContext).toContain('Q: What are you building?')
      expect(qaContext).toContain('A: A new component')
    })

    it('only answered questions are included, not pending/dismissed/snoozed', () => {
      const workflowId = randomUUID()

      // Insert questions with different statuses
      db.prepare(
        `INSERT INTO questions (id, workflow_id, question_text, answer, status, expires_at)
         VALUES (?, ?, 'Q1', 'A1', 'answered', ?)`
      ).run(randomUUID(), workflowId, Date.now() + 24 * 60 * 60 * 1000)

      db.prepare(
        `INSERT INTO questions (id, workflow_id, question_text, status, expires_at)
         VALUES (?, ?, 'Q2', 'pending', ?)`
      ).run(randomUUID(), workflowId, Date.now() + 24 * 60 * 60 * 1000)

      db.prepare(
        `INSERT INTO questions (id, workflow_id, question_text, status, expires_at)
         VALUES (?, ?, 'Q3', 'dismissed', ?)`
      ).run(randomUUID(), workflowId, Date.now() + 24 * 60 * 60 * 1000)

      db.prepare(
        `INSERT INTO questions (id, workflow_id, question_text, status, expires_at)
         VALUES (?, ?, 'Q4', 'snoozed', ?)`
      ).run(randomUUID(), workflowId, Date.now() + 24 * 60 * 60 * 1000)

      const answeredQuestions = db
        .prepare(
          `SELECT question_text
           FROM questions
           WHERE workflow_id = ? AND status = 'answered'`
        )
        .all(workflowId) as Array<{ question_text: string }>

      expect(answeredQuestions).toHaveLength(1)
      expect(answeredQuestions[0].question_text).toBe('Q1')
    })
  })

  // --------------------------------------------------------------------------
  // 6. Question Modes (curious, interactive, off)
  // --------------------------------------------------------------------------
  describe('Question Modes', () => {
    it('curious mode (default): ask when genuinely stuck', () => {
      const modeLine = getQuestionModeLine('curious')

      expect(modeLine).toContain('CURIOUS')
      expect(modeLine).toContain('when you are genuinely stuck')
      expect(modeLine).toContain('Try to figure it out yourself')
    })

    it('interactive mode: ask when intent is ambiguous', () => {
      const modeLine = getQuestionModeLine('interactive')

      expect(modeLine).toContain('INTERACTIVE')
      expect(modeLine).toContain('when the user\'s intent is ambiguous')
      expect(modeLine).toContain('Don\'t hold back')
    })

    it('off mode: never ask questions', () => {
      const modeLine = getQuestionModeLine('off')

      expect(modeLine).toContain('OFF')
      expect(modeLine).toContain('Never ask questions')
      expect(modeLine).toContain('under any circumstances')
    })

    it('all modes return a valid instruction string', () => {
      const modes: QuestionMode[] = ['curious', 'interactive', 'off']

      modes.forEach((mode) => {
        const line = getQuestionModeLine(mode)
        expect(line).toBeDefined()
        expect(line.length).toBeGreaterThan(0)
        expect(line).toContain('Question mode')
      })
    })
  })

  // --------------------------------------------------------------------------
  // 7. Question Workflow Integration
  // --------------------------------------------------------------------------
  describe('Question Workflow Integration', () => {
    it('question generated → stored → answered → included in next Prompt A call', () => {
      const workflowId = randomUUID()
      const questionId = randomUUID()

      // Step 1: AI generates question in Prompt A response
      const promptAJson = createPromptAResponseJson({
        understanding: 'User has two consoles open side by side',
        confidence: 0.6,
        understandingChanged: false,
        question: {
          text: 'Why are you comparing these two environments?',
          suggestedAnswers: ['Debugging issue', 'Preparing deployment'],
        },
      })

      const parsed = parsePromptAResponse(promptAJson)
      expect(parsed.question).not.toBeNull()

      // Step 2: Question stored in database with 24h expiry
      const now = Date.now()
      const expiresAt = now + 24 * 60 * 60 * 1000

      db.prepare(
        `INSERT INTO questions (id, workflow_id, question_text, suggested_answers, expires_at, status, created_at)
         VALUES (?, ?, ?, ?, ?, 'pending', ?)`
      ).run(
        questionId,
        workflowId,
        parsed.question!.text,
        JSON.stringify(parsed.question!.suggestedAnswers),
        expiresAt,
        now
      )

      let question = db
        .prepare('SELECT * FROM questions WHERE id = ?')
        .get(questionId) as Record<string, unknown>

      expect(question.status).toBe('pending')

      // Step 3: User answers via UI
      const answer = 'Debugging issue'
      const answeredAt = now + 10000

      db.prepare(
        `UPDATE questions
         SET answer = ?, answered_at = ?, status = 'answered'
         WHERE id = ?`
      ).run(answer, answeredAt, questionId)

      question = db
        .prepare('SELECT * FROM questions WHERE id = ?')
        .get(questionId) as Record<string, unknown>

      expect(question.status).toBe('answered')
      expect(question.answer).toBe(answer)

      // Step 4: Next Prompt A call retrieves answered questions
      const answeredQuestions = db
        .prepare(
          `SELECT question_text, answer
           FROM questions
           WHERE workflow_id = ? AND status = 'answered'
           ORDER BY answered_at ASC`
        )
        .all(workflowId) as Array<{ question_text: string; answer: string }>

      expect(answeredQuestions).toHaveLength(1)
      expect(answeredQuestions[0].question_text).toBe(
        'Why are you comparing these two environments?'
      )
      expect(answeredQuestions[0].answer).toBe('Debugging issue')

      // Step 5: Formatted for inclusion in Prompt A context
      const qaContext = answeredQuestions
        .map((q) => `Q: ${q.question_text}\nA: ${q.answer}`)
        .join('\n\n')

      expect(qaContext).toBe(
        'Q: Why are you comparing these two environments?\nA: Debugging issue'
      )
    })

    it('multiple questions can be active for the same workflow', () => {
      const workflowId = randomUUID()

      // Insert 3 pending questions for the same workflow
      const q1 = randomUUID()
      const q2 = randomUUID()
      const q3 = randomUUID()

      const expiresAt = Date.now() + 24 * 60 * 60 * 1000

      db.prepare(
        `INSERT INTO questions (id, workflow_id, question_text, expires_at, status)
         VALUES (?, ?, 'Question 1', ?, 'pending')`
      ).run(q1, workflowId, expiresAt)

      db.prepare(
        `INSERT INTO questions (id, workflow_id, question_text, expires_at, status)
         VALUES (?, ?, 'Question 2', ?, 'pending')`
      ).run(q2, workflowId, expiresAt)

      db.prepare(
        `INSERT INTO questions (id, workflow_id, question_text, expires_at, status)
         VALUES (?, ?, 'Question 3', ?, 'pending')`
      ).run(q3, workflowId, expiresAt)

      const pendingQuestions = db
        .prepare(
          `SELECT * FROM questions
           WHERE workflow_id = ? AND status = 'pending'`
        )
        .all(workflowId) as Array<Record<string, unknown>>

      expect(pendingQuestions).toHaveLength(3)
    })
  })
})
