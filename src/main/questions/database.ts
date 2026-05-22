/**
 * Question Database Module
 *
 * Manages the local SQLite database for questions.
 * Uses better-sqlite3 for synchronous, fast database operations.
 */

import { createLogger } from '../lib/logger'
import Database from 'better-sqlite3'
import { app } from 'electron'
import { join } from 'path'
import { existsSync, mkdirSync } from 'fs'
import { encryptField, decryptField } from '../storage/field-encryption'
import type { LocalQuestion, QuestionStats } from './types'

const log = createLogger('questions')

// ============================================================================
// Database Paths
// ============================================================================

function getAppDataPath(): string {
  return join(app.getPath('userData'))
}

function getDatabasePath(): string {
  return join(getAppDataPath(), 'nimbus.db')
}

// ============================================================================
// Database Singleton
// ============================================================================

let db: Database.Database | null = null

function getDatabase(): Database.Database {
  if (!db) {
    throw new Error('Database not initialized. Call initQuestionDatabase() first.')
  }
  return db
}

// ============================================================================
// Database Initialization
// ============================================================================

const QUESTION_SCHEMA = `
-- Questions table for intelligent questioning system
CREATE TABLE IF NOT EXISTS questions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  workflow_id TEXT,
  analysis_id TEXT,
  capture_id TEXT,
  question_text TEXT NOT NULL,
  suggested_answers TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'answered', 'expired', 'dismissed')),
  answer TEXT,
  answered_at INTEGER,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  snoozed_until INTEGER,
  source TEXT DEFAULT 'local'
);

CREATE INDEX IF NOT EXISTS idx_questions_user_status ON questions(user_id, status);
CREATE INDEX IF NOT EXISTS idx_questions_expires ON questions(expires_at);
CREATE INDEX IF NOT EXISTS idx_questions_created ON questions(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_questions_workflow ON questions(workflow_id);
`


/**
 * Initialize the question database tables
 */
export function initQuestionDatabase(): void {
  const appDataPath = getAppDataPath()

  // Ensure app data directory exists
  if (!existsSync(appDataPath)) {
    mkdirSync(appDataPath, { recursive: true })
  }

  const dbPath = getDatabasePath()

  // Open or get existing database
  if (!db) {
    db = new Database(dbPath)

    // Enable WAL mode for better concurrent performance
    db.pragma('journal_mode = WAL')
    db.pragma('synchronous = NORMAL')
    db.pragma('foreign_keys = ON')
  }

  // Check existing table and migrate if needed before running schema
  const columns = db.pragma('table_info(questions)') as Array<{ name: string; notnull: number }>
  if (columns.length > 0) {
    const columnNames = columns.map((c) => c.name)
    if (!columnNames.includes('workflow_id')) {
      // Old schema without workflow support — drop and recreate
      db.exec('DROP TABLE IF EXISTS questions')
      db.exec(QUESTION_SCHEMA)
      log.info('migrated from old schema (no workflow_id)')
    } else {
      // Check if workflow_id has a NOT NULL constraint that needs to be removed
      // (cloud questions from MCP agents have no workflow)
      const workflowCol = columns.find((c) => c.name === 'workflow_id')
      if (workflowCol && workflowCol.notnull === 1) {
        // SQLite can't ALTER COLUMN, so recreate the table inside a transaction
        const existingCols = columnNames.filter((c) =>
          ['id', 'user_id', 'workflow_id', 'analysis_id', 'capture_id', 'question_text',
           'suggested_answers', 'status', 'answer', 'answered_at', 'created_at',
           'expires_at', 'snoozed_until', 'source'].includes(c)
        )
        const migrate = db.transaction(() => {
          db.exec(`
            CREATE TABLE questions_new (
              id TEXT PRIMARY KEY,
              user_id TEXT NOT NULL,
              workflow_id TEXT,
              analysis_id TEXT,
              capture_id TEXT,
              question_text TEXT NOT NULL,
              suggested_answers TEXT,
              status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'answered', 'expired', 'dismissed')),
              answer TEXT,
              answered_at INTEGER,
              created_at INTEGER NOT NULL,
              expires_at INTEGER NOT NULL,
              snoozed_until INTEGER,
              source TEXT DEFAULT 'local'
            )
          `)
          db.exec(`INSERT INTO questions_new (${existingCols.join(', ')}) SELECT ${existingCols.join(', ')} FROM questions`)
          db.exec('DROP TABLE questions')
          db.exec('ALTER TABLE questions_new RENAME TO questions')
          db.exec('CREATE INDEX IF NOT EXISTS idx_questions_user_status ON questions(user_id, status)')
          db.exec('CREATE INDEX IF NOT EXISTS idx_questions_expires ON questions(expires_at)')
          db.exec('CREATE INDEX IF NOT EXISTS idx_questions_created ON questions(created_at DESC)')
          db.exec('CREATE INDEX IF NOT EXISTS idx_questions_workflow ON questions(workflow_id)')
        })
        migrate()
        log.info('migrated workflow_id to nullable')
      }

      // Table exists with workflow_id — add any missing columns
      // Re-read columns after potential migration
      const currentColumns = (db.pragma('table_info(questions)') as Array<{ name: string }>).map((c) => c.name)
      if (!currentColumns.includes('user_id')) {
        db.exec("ALTER TABLE questions ADD COLUMN user_id TEXT DEFAULT ''")
      }
      if (!currentColumns.includes('snoozed_until')) {
        db.exec('ALTER TABLE questions ADD COLUMN snoozed_until INTEGER')
      }
      if (!currentColumns.includes('capture_id')) {
        db.exec('ALTER TABLE questions ADD COLUMN capture_id TEXT')
      }
      if (!currentColumns.includes('source')) {
        db.exec("ALTER TABLE questions ADD COLUMN source TEXT DEFAULT 'local'")
      }
      // Ensure all indexes exist
      db.exec('CREATE INDEX IF NOT EXISTS idx_questions_user_status ON questions(user_id, status)')
      db.exec('CREATE INDEX IF NOT EXISTS idx_questions_expires ON questions(expires_at)')
      db.exec('CREATE INDEX IF NOT EXISTS idx_questions_created ON questions(created_at DESC)')
      db.exec('CREATE INDEX IF NOT EXISTS idx_questions_workflow ON questions(workflow_id)')
    }
  } else {
    // Table doesn't exist at all — create with full schema
    db.exec(QUESTION_SCHEMA)
  }

  log.info('database initialized')
}

/**
 * Close the database connection
 */
export function closeQuestionDatabase(): void {
  if (db) {
    db.close()
    db = null
    log.info('database closed')
  }
}

// ============================================================================
// Encryption Helpers
// ============================================================================

function decryptQuestionRow(row: LocalQuestion | null | undefined): LocalQuestion | null {
  if (!row) return row ?? null
  row.question_text = decryptField(row.question_text) ?? row.question_text
  row.answer = decryptField(row.answer) as typeof row.answer
  return row
}

function decryptQuestionRows(rows: LocalQuestion[]): LocalQuestion[] {
  for (const row of rows) {
    row.question_text = decryptField(row.question_text) ?? row.question_text
    row.answer = decryptField(row.answer) as typeof row.answer
  }
  return rows
}

// ============================================================================
// Question CRUD Operations
// ============================================================================

/**
 * Insert a new question
 */
export function insertQuestion(question: LocalQuestion): void {
  const database = getDatabase()
  const stmt = database.prepare(`
    INSERT INTO questions (
      id, user_id, workflow_id, analysis_id, capture_id, question_text,
      suggested_answers, status, answer, answered_at,
      created_at, expires_at, snoozed_until, source
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)

  stmt.run(
    question.id,
    question.user_id,
    question.workflow_id,
    question.analysis_id,
    question.capture_id,
    encryptField(question.question_text),
    question.suggested_answers,
    question.status,
    encryptField(question.answer),
    question.answered_at,
    question.created_at,
    question.expires_at,
    question.snoozed_until,
    question.source || 'local'
  )
}

/**
 * Check if a question with the given ID already exists locally
 */
export function questionExists(questionId: string): boolean {
  const database = getDatabase()
  const stmt = database.prepare('SELECT 1 FROM questions WHERE id = ?')
  return stmt.get(questionId) !== undefined
}

/**
 * Get a question by ID
 */
export function getQuestionById(questionId: string): LocalQuestion | null {
  const database = getDatabase()
  const stmt = database.prepare('SELECT * FROM questions WHERE id = ?')
  return decryptQuestionRow(stmt.get(questionId) as LocalQuestion | undefined)
}

/**
 * Update a question
 */
export function updateQuestion(
  questionId: string,
  updates: Partial<Pick<LocalQuestion, 'status' | 'answer' | 'answered_at' | 'snoozed_until'>>
): void {
  const database = getDatabase()

  const fields: string[] = []
  const values: unknown[] = []

  if (updates.status !== undefined) {
    fields.push('status = ?')
    values.push(updates.status)
  }
  if (updates.answer !== undefined) {
    fields.push('answer = ?')
    values.push(encryptField(updates.answer))
  }
  if (updates.answered_at !== undefined) {
    fields.push('answered_at = ?')
    values.push(updates.answered_at)
  }
  if (updates.snoozed_until !== undefined) {
    fields.push('snoozed_until = ?')
    values.push(updates.snoozed_until)
  }

  if (fields.length === 0) return

  values.push(questionId)
  const stmt = database.prepare(`UPDATE questions SET ${fields.join(', ')} WHERE id = ?`)
  stmt.run(...values)
}

/**
 * Delete a question
 */
export function deleteQuestion(questionId: string): boolean {
  const database = getDatabase()
  const stmt = database.prepare('DELETE FROM questions WHERE id = ?')
  const result = stmt.run(questionId)
  return result.changes > 0
}

// ============================================================================
// Question Queries
// ============================================================================

interface GetQuestionsOptions {
  userId?: string
  status?: 'pending' | 'answered' | 'expired' | 'dismissed' | 'all'
  limit?: number
  offset?: number
  includeSnoozed?: boolean
}

/**
 * Get questions with filters
 */
export function getQuestions(options: GetQuestionsOptions = {}): LocalQuestion[] {
  const database = getDatabase()
  const now = Date.now()

  let query = 'SELECT * FROM questions WHERE 1=1'
  const params: unknown[] = []

  if (options.userId) {
    query += ' AND user_id = ?'
    params.push(options.userId)
  }

  if (options.status && options.status !== 'all') {
    query += ' AND status = ?'
    params.push(options.status)
  }

  // Exclude snoozed questions unless explicitly included
  if (!options.includeSnoozed) {
    query += ' AND (snoozed_until IS NULL OR snoozed_until <= ?)'
    params.push(now)
  }

  query += ' ORDER BY created_at DESC'

  if (options.limit) {
    query += ' LIMIT ?'
    params.push(options.limit)

    if (options.offset) {
      query += ' OFFSET ?'
      params.push(options.offset)
    }
  }

  const stmt = database.prepare(query)
  return decryptQuestionRows(stmt.all(...params) as LocalQuestion[])
}

/**
 * Get expired questions that need to be processed
 */
export function getExpiredQuestions(now: number): LocalQuestion[] {
  const database = getDatabase()
  const stmt = database.prepare(`
    SELECT * FROM questions
    WHERE status = 'pending'
      AND expires_at < ?
      AND (snoozed_until IS NULL OR snoozed_until <= ?)
  `)
  return decryptQuestionRows(stmt.all(now, now) as LocalQuestion[])
}

/**
 * Get questions for a specific workflow
 */
export function getQuestionsForWorkflow(workflowId: string): LocalQuestion[] {
  const database = getDatabase()
  const stmt = database.prepare('SELECT * FROM questions WHERE workflow_id = ? ORDER BY created_at DESC')
  return decryptQuestionRows(stmt.all(workflowId) as LocalQuestion[])
}

// ============================================================================
// Question Statistics
// ============================================================================

/**
 * Get question statistics for a user
 */
export function getQuestionStats(userId: string): QuestionStats {
  const database = getDatabase()
  const now = Date.now()
  const startOfDay = new Date()
  startOfDay.setHours(0, 0, 0, 0)
  const startOfDayMs = startOfDay.getTime()

  // Total counts by status
  const statusStmt = database.prepare(`
    SELECT status, COUNT(*) as count
    FROM questions
    WHERE user_id = ?
    GROUP BY status
  `)
  const statusRows = statusStmt.all(userId) as Array<{ status: string; count: number }>

  const statusCounts: Record<string, number> = {}
  for (const row of statusRows) {
    statusCounts[row.status] = row.count
  }

  // Count questions answered today
  const answeredTodayStmt = database.prepare(`
    SELECT COUNT(*) as count
    FROM questions
    WHERE user_id = ? AND status = 'answered' AND answered_at >= ?
  `)
  const answeredTodayRow = answeredTodayStmt.get(userId, startOfDayMs) as { count: number }

  // Count questions asked today
  const askedTodayStmt = database.prepare(`
    SELECT COUNT(*) as count
    FROM questions
    WHERE user_id = ? AND created_at >= ?
  `)
  const askedTodayRow = askedTodayStmt.get(userId, startOfDayMs) as { count: number }

  const total =
    (statusCounts['pending'] || 0) +
    (statusCounts['answered'] || 0) +
    (statusCounts['expired'] || 0) +
    (statusCounts['dismissed'] || 0)

  const pendingVisibleStmt = database.prepare(`
    SELECT COUNT(*) as count
    FROM questions
    WHERE user_id = ?
      AND status = 'pending'
      AND (snoozed_until IS NULL OR snoozed_until <= ?)
  `)
  const pendingVisibleRow = pendingVisibleStmt.get(userId, now) as { count: number }

  return {
    total,
    pending: pendingVisibleRow.count,
    answered: statusCounts['answered'] || 0,
    expired: statusCounts['expired'] || 0,
    dismissed: statusCounts['dismissed'] || 0,
    answeredToday: answeredTodayRow.count,
    askedToday: askedTodayRow.count
  }
}

/**
 * Get pending question count for a user
 */
export function getPendingQuestionCount(userId: string): number {
  const database = getDatabase()
  const now = Date.now()
  const stmt = database.prepare(`
    SELECT COUNT(*) as count
    FROM questions
    WHERE user_id = ?
      AND status = 'pending'
      AND (snoozed_until IS NULL OR snoozed_until <= ?)
  `)
  const row = stmt.get(userId, now) as { count: number }
  return row.count
}

// ============================================================================
// Cleanup Operations
// ============================================================================

/**
 * Delete old answered/expired questions (older than retention days)
 */
export function cleanupOldQuestions(retentionDays: number = 30): number {
  const database = getDatabase()
  const cutoffTime = Date.now() - retentionDays * 24 * 60 * 60 * 1000

  const stmt = database.prepare(`
    DELETE FROM questions
    WHERE status IN ('answered', 'expired', 'dismissed')
      AND created_at < ?
  `)
  const result = stmt.run(cutoffTime)
  return result.changes
}
