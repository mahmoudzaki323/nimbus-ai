/**
 * SQLite Database Module
 *
 * Manages the local SQLite database for captures, sync queue, and settings.
 * Uses better-sqlite3 for synchronous, fast database operations.
 */

import Database from 'better-sqlite3'
import { randomUUID } from 'crypto'
import { app } from 'electron'
import { join } from 'path'
import { existsSync, mkdirSync } from 'fs'
import { encryptField, decryptField } from './field-encryption'
import { createLogger } from '../lib/logger'

const log = createLogger('storage')
import type {
  LocalCapture,
  LocalCaptureInput,
  SyncQueueItem,
  SyncStatus,
  QueuePriority,
  CaptureQueryOptions,
  LocalSettings,
  LocalTaskSession,
  TaskSessionSummary,
  LocalWorkflow,
  LocalWorkflowInput,
  WorkflowStatus,
  WorkflowUpdate,
  LocalAnalysis,
  LocalAnalysisInput,
  LocalQuestion,
  LocalQuestionInput
} from './types'

// ============================================================================
// Field Encryption Helpers
// ============================================================================

/**
 * Decrypt sensitive fields on a capture row returned from SQLite.
 * Handles both encrypted (prefixed "enc:v1:") and legacy plaintext values.
 */
function decryptCaptureRow<T extends { active_app?: string | null; active_url?: string | null }>(
  row: T | null | undefined
): T | null {
  if (!row) return row ?? null
  row.active_app = decryptField(row.active_app) as typeof row.active_app
  row.active_url = decryptField(row.active_url) as typeof row.active_url
  return row
}

/**
 * Decrypt sensitive fields on an array of capture rows.
 */
function decryptCaptureRows<T extends { active_app?: string | null; active_url?: string | null }>(
  rows: T[]
): T[] {
  for (const row of rows) {
    row.active_app = decryptField(row.active_app) as typeof row.active_app
    row.active_url = decryptField(row.active_url) as typeof row.active_url
  }
  return rows
}

/**
 * Decrypt sensitive fields on an analysis row.
 */
function decryptAnalysisRow<T extends { understanding?: string | null }>(
  row: T | null | undefined
): T | null {
  if (!row) return row ?? null
  row.understanding = decryptField(row.understanding) as typeof row.understanding
  return row
}

/**
 * Decrypt sensitive fields on an array of analysis rows.
 */
function decryptAnalysisRows<T extends { understanding?: string | null }>(rows: T[]): T[] {
  for (const row of rows) {
    row.understanding = decryptField(row.understanding) as typeof row.understanding
  }
  return rows
}

/**
 * Decrypt sensitive fields on a question row.
 */
function decryptQuestionRow<T extends { question_text?: string | null; answer?: string | null }>(
  row: T | null | undefined
): T | null {
  if (!row) return row ?? null
  row.question_text = decryptField(row.question_text) as typeof row.question_text
  row.answer = decryptField(row.answer) as typeof row.answer
  return row
}

/**
 * Decrypt sensitive fields on an array of question rows.
 */
function decryptQuestionRows<T extends { question_text?: string | null; answer?: string | null }>(
  rows: T[]
): T[] {
  for (const row of rows) {
    row.question_text = decryptField(row.question_text) as typeof row.question_text
    row.answer = decryptField(row.answer) as typeof row.answer
  }
  return rows
}

/**
 * Decrypt sensitive fields on a workflow row.
 */
function decryptWorkflowRow<T extends { summary?: string | null }>(
  row: T | null | undefined
): T | null {
  if (!row) return row ?? null
  row.summary = decryptField(row.summary) as typeof row.summary
  return row
}

/**
 * Decrypt sensitive fields on an array of workflow rows.
 */
function decryptWorkflowRows<T extends { summary?: string | null }>(rows: T[]): T[] {
  for (const row of rows) {
    row.summary = decryptField(row.summary) as typeof row.summary
  }
  return rows
}

// ============================================================================
// Database Paths
// ============================================================================

function getAppDataPath(): string {
  return join(app.getPath('userData'))
}

function getDatabasePath(): string {
  return join(getAppDataPath(), 'nimbus.db')
}

function getBackupPath(): string {
  return join(getAppDataPath(), 'nimbus.db-backup')
}

// ============================================================================
// Database Singleton
// ============================================================================

let db: Database.Database | null = null
let isShuttingDown = false

export function getDatabase(): Database.Database {
  if (isShuttingDown) {
    throw new Error('Database is shutting down. Operation rejected.')
  }
  if (!db) {
    throw new Error('Database not initialized. Call initDatabase() first.')
  }
  return db
}

/**
 * Mark the database as shutting down.
 * After this call, getDatabase() will reject new operations immediately
 * instead of returning the handle (which may be mid-close).
 */
export function markDatabaseShuttingDown(): void {
  isShuttingDown = true
}

// ============================================================================
// Database Initialization
// ============================================================================

const SCHEMA = `
-- Local captures (subset of cloud fields, plus sync status)
CREATE TABLE IF NOT EXISTS captures (
  id TEXT PRIMARY KEY,
  timestamp INTEGER NOT NULL,
  screenshot_path TEXT,
  active_app TEXT,
  active_url TEXT,
  trigger_type TEXT,
  mouse_position TEXT,
  task_session_id TEXT,
  created_at INTEGER DEFAULT (strftime('%s', 'now') * 1000),
  sync_status TEXT DEFAULT 'pending',
  sync_attempts INTEGER DEFAULT 0,
  last_sync_attempt INTEGER
);

CREATE INDEX IF NOT EXISTS idx_captures_timestamp ON captures(timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_captures_sync ON captures(sync_status);
CREATE INDEX IF NOT EXISTS idx_captures_created ON captures(created_at DESC);

-- Task sessions (manual local sessions)
CREATE TABLE IF NOT EXISTS task_sessions (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  created_at INTEGER DEFAULT (strftime('%s', 'now') * 1000)
);


-- Sync queue
CREATE TABLE IF NOT EXISTS sync_queue (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  capture_id TEXT REFERENCES captures(id) ON DELETE CASCADE,
  priority TEXT DEFAULT 'standard',
  created_at INTEGER DEFAULT (strftime('%s', 'now') * 1000),
  UNIQUE(capture_id)
);

CREATE INDEX IF NOT EXISTS idx_queue_priority ON sync_queue(priority, created_at);

-- Local settings
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);
`

export function initDatabase(): Database.Database {
  isShuttingDown = false
  const appDataPath = getAppDataPath()

  // Ensure app data directory exists
  if (!existsSync(appDataPath)) {
    mkdirSync(appDataPath, { recursive: true })
  }

  const dbPath = getDatabasePath()
  const isNew = !existsSync(dbPath)

  // Open or create database
  db = new Database(dbPath)

  // Enable WAL mode for better concurrent performance
  db.pragma('journal_mode = WAL')
  db.pragma('synchronous = NORMAL')
  db.pragma('foreign_keys = ON')

  if (isNew) {
    log.info({ dbPath }, 'creating new database')
  } else {
    log.info({ dbPath }, 'opened existing database')
  }

  // Run schema
  db.exec(SCHEMA)
  ensureTaskSessionSchema()
  ensureWorkflowSchema()
  ensurePromptBTables()
  ensureRetentionRenewedAtColumn()
  ensureApiUsagesSyncStatus()

  // Initialize default settings if needed
  initDefaultSettings()

  // One-time: re-sync all platforms and tasks so accumulated knowledge reaches the cloud
  ensurePlatformTaskResync()

  return db
}

function ensureTaskSessionSchema(): void {
  const database = getDatabase()

  // Ensure task_sessions table exists (for older DBs)
  database.exec(`
    CREATE TABLE IF NOT EXISTS task_sessions (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      started_at INTEGER NOT NULL,
      ended_at INTEGER,
      created_at INTEGER DEFAULT (strftime('%s', 'now') * 1000)
    );
  `)

  // Ensure task_session_id column exists on captures
  const columns = database.prepare('PRAGMA table_info(captures)').all() as Array<{ name: string }>
  const hasTaskSessionId = columns.some((column) => column.name === 'task_session_id')
  if (!hasTaskSessionId) {
    database.exec('ALTER TABLE captures ADD COLUMN task_session_id TEXT')
  }

  // Ensure index exists
  database.exec('CREATE INDEX IF NOT EXISTS idx_captures_task_session ON captures(task_session_id)')
  database.exec('CREATE INDEX IF NOT EXISTS idx_task_sessions_started_at ON task_sessions(started_at DESC)')
}

function ensureWorkflowSchema(): void {
  const database = getDatabase()

  // Create workflows table
  database.exec(`
    CREATE TABLE IF NOT EXISTS workflows (
      id TEXT PRIMARY KEY,
      status TEXT NOT NULL DEFAULT 'recording',
      started_at INTEGER NOT NULL,
      ended_at INTEGER,
      capture_count INTEGER NOT NULL DEFAULT 0,
      analysis_count INTEGER NOT NULL DEFAULT 0,
      total_tokens_used INTEGER NOT NULL DEFAULT 0,
      summary TEXT,
      error_message TEXT,
      sync_status TEXT NOT NULL DEFAULT 'pending',
      prompt_b_rerun INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now') * 1000)
    );
    CREATE INDEX IF NOT EXISTS idx_workflows_status ON workflows(status);
    CREATE INDEX IF NOT EXISTS idx_workflows_sync ON workflows(sync_status);
  `)

  // Migration: add prompt_b_rerun column if missing
  const workflowColumns = database.prepare('PRAGMA table_info(workflows)').all() as Array<{ name: string }>
  if (!workflowColumns.some((c) => c.name === 'prompt_b_rerun')) {
    database.exec('ALTER TABLE workflows ADD COLUMN prompt_b_rerun INTEGER NOT NULL DEFAULT 0')
    log.info('added prompt_b_rerun column to workflows table')
  }

  // Create analyses table
  database.exec(`
    CREATE TABLE IF NOT EXISTS analyses (
      id TEXT PRIMARY KEY,
      workflow_id TEXT NOT NULL,
      capture_id TEXT NOT NULL,
      position INTEGER NOT NULL,
      raw_response TEXT NOT NULL,
      understanding TEXT NOT NULL,
      confidence REAL NOT NULL,
      understanding_changed INTEGER NOT NULL DEFAULT 0,
      input_context TEXT NOT NULL,
      latency_ms INTEGER NOT NULL,
      tokens_used TEXT NOT NULL,
      sync_status TEXT NOT NULL DEFAULT 'pending',
      created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now') * 1000),
      FOREIGN KEY (workflow_id) REFERENCES workflows(id),
      FOREIGN KEY (capture_id) REFERENCES captures(id)
    );
    CREATE INDEX IF NOT EXISTS idx_analyses_workflow ON analyses(workflow_id, position);
    CREATE INDEX IF NOT EXISTS idx_analyses_sync ON analyses(sync_status);
  `)

  // Migrate questions table from old schema if needed
  const questionsColumns = database
    .prepare('PRAGMA table_info(questions)')
    .all() as Array<{ name: string }>
  if (questionsColumns.length > 0) {
    const colNames = questionsColumns.map((c) => c.name)
    if (!colNames.includes('workflow_id')) {
      // Old schema without workflow support — drop and recreate
      database.exec('DROP TABLE questions')
    } else {
      // Table exists with workflow_id — add any missing columns
      if (!colNames.includes('user_id')) {
        database.exec("ALTER TABLE questions ADD COLUMN user_id TEXT DEFAULT ''")
      }
      if (!colNames.includes('snoozed_until')) {
        database.exec('ALTER TABLE questions ADD COLUMN snoozed_until INTEGER')
      }
      if (!colNames.includes('capture_id')) {
        database.exec('ALTER TABLE questions ADD COLUMN capture_id TEXT')
      }
    }
  }

  // Create questions table (no-op if it already exists with correct schema)
  database.exec(`
    CREATE TABLE IF NOT EXISTS questions (
      id TEXT PRIMARY KEY,
      user_id TEXT DEFAULT '',
      workflow_id TEXT NOT NULL,
      analysis_id TEXT,
      capture_id TEXT,
      question_text TEXT NOT NULL,
      suggested_answers TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      answer TEXT,
      answered_at INTEGER,
      expires_at INTEGER,
      snoozed_until INTEGER,
      created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now') * 1000),
      FOREIGN KEY (workflow_id) REFERENCES workflows(id),
      FOREIGN KEY (analysis_id) REFERENCES analyses(id)
    );
    CREATE INDEX IF NOT EXISTS idx_questions_status ON questions(status);
    CREATE INDEX IF NOT EXISTS idx_questions_workflow ON questions(workflow_id);
  `)

  // Add workflow_id and position columns to captures table
  const columns = database.prepare('PRAGMA table_info(captures)').all() as Array<{ name: string }>
  const hasWorkflowId = columns.some((column) => column.name === 'workflow_id')
  if (!hasWorkflowId) {
    database.exec('ALTER TABLE captures ADD COLUMN workflow_id TEXT REFERENCES workflows(id)')
  }
  const hasPosition = columns.some((column) => column.name === 'position')
  if (!hasPosition) {
    database.exec('ALTER TABLE captures ADD COLUMN position INTEGER')
  }
  database.exec(
    'CREATE INDEX IF NOT EXISTS idx_captures_workflow ON captures(workflow_id, position)'
  )

  // CRITICAL FIX: Ensure unique constraint on (workflow_id, position)
  // This prevents race condition duplicates
  ensureCapturePositionConstraint(database)
}

/**
 * Ensure unique constraint on (workflow_id, position) exists.
 * Handles migration from schema without constraint.
 */
function ensureCapturePositionConstraint(database: Database.Database): void {
  // Check if the unique index already exists
  const indexes = database.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_captures_workflow_position_unique'"
  ).all() as Array<{ name: string }>

  if (indexes.length > 0) {
    // Constraint already exists
    return
  }

  log.info('setting up unique constraint on (workflow_id, position)')

  // First, handle any existing duplicate positions by reassigning them
  const duplicates = database.prepare(`
    SELECT workflow_id, position, COUNT(*) as count
    FROM captures
    WHERE workflow_id IS NOT NULL AND position IS NOT NULL
    GROUP BY workflow_id, position
    HAVING count > 1
  `).all() as Array<{ workflow_id: string; position: number; count: number }>

  if (duplicates.length > 0) {
    log.warn({ duplicateCount: duplicates.length }, 'found duplicate positions, reassigning')

    for (const dup of duplicates) {
      // Get all captures with this duplicate position, ordered by timestamp
      const captures = database.prepare(`
        SELECT id FROM captures
        WHERE workflow_id = ? AND position = ?
        ORDER BY timestamp ASC, created_at ASC
      `).all(dup.workflow_id, dup.position) as Array<{ id: string }>

      // Keep the first one at the original position, reassign the rest
      for (let i = 1; i < captures.length; i++) {
        const newPosition = dup.position + i
        database.prepare(`
          UPDATE captures SET position = ? WHERE id = ?
        `).run(newPosition, captures[i].id)
        log.debug({ captureId: captures[i].id, oldPosition: dup.position, newPosition }, 'reassigned duplicate capture position')
      }
    }
  }

  // Create the unique index
  try {
    database.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_captures_workflow_position_unique
      ON captures(workflow_id, position)
      WHERE workflow_id IS NOT NULL AND position IS NOT NULL
    `)
    log.info('unique constraint on (workflow_id, position) created')
  } catch (error) {
    log.error({ err: error }, 'failed to create unique constraint')
    // Continue without constraint - the atomic insert will still prevent most race conditions
  }
}

function ensureRetentionRenewedAtColumn(): void {
  const database = getDatabase()
  const columns = database.prepare('PRAGMA table_info(captures)').all() as Array<{ name: string }>
  const hasRetentionRenewedAt = columns.some((column) => column.name === 'retention_renewed_at')
  if (!hasRetentionRenewedAt) {
    database.exec('ALTER TABLE captures ADD COLUMN retention_renewed_at INTEGER')
    log.info('added retention_renewed_at column to captures table')
  }
}

function ensureApiUsagesSyncStatus(): void {
  const database = getDatabase()
  // The api_usages table is created by session-ai.ts on first AI call.
  // If it exists but lacks sync_status, add the column now so the sync
  // service can query it at startup without waiting for a recording.
  try {
    const columns = database.prepare('PRAGMA table_info(api_usages)').all() as Array<{ name: string }>
    if (columns.length > 0 && !columns.some((c) => c.name === 'sync_status')) {
      database.exec(`ALTER TABLE api_usages ADD COLUMN sync_status TEXT NOT NULL DEFAULT 'pending'`)
      database.exec(`CREATE INDEX IF NOT EXISTS idx_api_usages_sync ON api_usages(sync_status)`)
      log.info('added sync_status column to api_usages table')
    }
  } catch {
    // Table doesn't exist yet — that's fine, it'll be created with the column on first AI call
  }
}

/**
 * Ensure Prompt B result tables exist at startup.
 * These tables are also created lazily by session-ai.ts, but we create them
 * eagerly here so that local queries always work without table-existence checks.
 */
function ensurePromptBTables(): void {
  const database = getDatabase()
  database.exec(`
    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      confidence REAL NOT NULL DEFAULT 0.0,
      user_verified INTEGER NOT NULL DEFAULT 0,
      occurrence_count INTEGER NOT NULL DEFAULT 0,
      first_seen_at INTEGER NOT NULL,
      last_seen_at INTEGER NOT NULL,
      sync_status TEXT NOT NULL DEFAULT 'pending',
      created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now') * 1000)
    );
    CREATE INDEX IF NOT EXISTS idx_tasks_name ON tasks(name);
    CREATE INDEX IF NOT EXISTS idx_tasks_sync ON tasks(sync_status);
    CREATE INDEX IF NOT EXISTS idx_tasks_last_seen ON tasks(last_seen_at DESC);

    CREATE TABLE IF NOT EXISTS task_executions (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL,
      workflow_id TEXT NOT NULL,
      start_position INTEGER NOT NULL,
      end_position INTEGER NOT NULL,
      started_at INTEGER NOT NULL,
      ended_at INTEGER NOT NULL,
      context TEXT,
      sync_status TEXT NOT NULL DEFAULT 'pending',
      created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now') * 1000),
      FOREIGN KEY (task_id) REFERENCES tasks(id),
      FOREIGN KEY (workflow_id) REFERENCES workflows(id)
    );
    CREATE INDEX IF NOT EXISTS idx_task_executions_task ON task_executions(task_id);
    CREATE INDEX IF NOT EXISTS idx_task_executions_workflow ON task_executions(workflow_id);
    CREATE INDEX IF NOT EXISTS idx_task_executions_sync ON task_executions(sync_status);

    CREATE TABLE IF NOT EXISTS steps (
      id TEXT PRIMARY KEY,
      task_execution_id TEXT NOT NULL,
      capture_id TEXT,
      position INTEGER NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      sync_status TEXT NOT NULL DEFAULT 'pending',
      created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now') * 1000),
      FOREIGN KEY (task_execution_id) REFERENCES task_executions(id),
      FOREIGN KEY (capture_id) REFERENCES captures(id)
    );
    CREATE INDEX IF NOT EXISTS idx_steps_execution ON steps(task_execution_id, position);
    CREATE INDEX IF NOT EXISTS idx_steps_sync ON steps(sync_status);

    CREATE TABLE IF NOT EXISTS platforms (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'app',
      identifiers TEXT NOT NULL DEFAULT '{}',
      knowledge TEXT NOT NULL DEFAULT '',
      first_seen_at INTEGER NOT NULL,
      last_seen_at INTEGER NOT NULL,
      workflow_count INTEGER NOT NULL DEFAULT 0,
      sync_status TEXT NOT NULL DEFAULT 'pending',
      created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now') * 1000)
    );
    CREATE INDEX IF NOT EXISTS idx_platforms_name ON platforms(name);
    CREATE INDEX IF NOT EXISTS idx_platforms_sync ON platforms(sync_status);

    CREATE TABLE IF NOT EXISTS task_platforms (
      task_id TEXT NOT NULL,
      platform_id TEXT NOT NULL,
      PRIMARY KEY (task_id, platform_id),
      FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE,
      FOREIGN KEY (platform_id) REFERENCES platforms(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS task_execution_platforms (
      task_execution_id TEXT NOT NULL,
      platform_id TEXT NOT NULL,
      PRIMARY KEY (task_execution_id, platform_id),
      FOREIGN KEY (task_execution_id) REFERENCES task_executions(id) ON DELETE CASCADE,
      FOREIGN KEY (platform_id) REFERENCES platforms(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS agent_notes (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL,
      content TEXT NOT NULL,
      source TEXT,
      created_at INTEGER NOT NULL DEFAULT (strftime('%s','now') * 1000),
      sync_status TEXT NOT NULL DEFAULT 'pending',
      FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_agent_notes_task ON agent_notes(task_id, created_at DESC);
  `)
}

/**
 * One-time migration: reset all synced platforms and tasks to 'pending'
 * so accumulated knowledge from local AI merges gets re-synced to the cloud.
 *
 * Previously, when platform knowledge was merged locally (via the platform
 * knowledge update AI call), sync_status was not reset — so updated knowledge
 * never reached the cloud database. This migration forces a full re-sync.
 */
function ensurePlatformTaskResync(): void {
  const database = getDatabase()

  // Check if this migration has already run
  const migrationKey = 'migration_platform_task_resync_v1'
  const alreadyRun = database.prepare('SELECT value FROM settings WHERE key = ?').get(migrationKey)
  if (alreadyRun) return

  try {
    // Check if tables exist (they're created lazily by Prompt B)
    const platformsExist = database.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='platforms'"
    ).get()
    const tasksExist = database.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='tasks'"
    ).get()

    let platformCount = 0
    let taskCount = 0

    if (platformsExist) {
      const result = database.prepare(
        "UPDATE platforms SET sync_status = 'pending' WHERE sync_status = 'synced'"
      ).run()
      platformCount = result.changes
    }

    if (tasksExist) {
      const result = database.prepare(
        "UPDATE tasks SET sync_status = 'pending' WHERE sync_status = 'synced'"
      ).run()
      taskCount = result.changes
    }

    // Mark migration as complete
    database.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(
      migrationKey,
      new Date().toISOString()
    )

    if (platformCount > 0 || taskCount > 0) {
      log.info(
        { platformCount, taskCount },
        'reset platforms and tasks to pending for re-sync (one-time migration)'
      )
    }
  } catch (error) {
    // Don't block startup if migration fails — it'll retry next launch
    log.warn({ err: error }, 'platform/task re-sync migration failed, will retry on next launch')
  }
}

// ============================================================================
// Retention Operations
// ============================================================================

/**
 * Get captures approaching the retention cutoff (within warningDays of deletion).
 * Uses MAX(timestamp, retention_renewed_at) as the effective date.
 */
export function getExpiringCaptures(
  retentionDays: number,
  warningDays: number = 10
): Array<{ id: string; timestamp: number; retention_renewed_at: number | null }> {
  const database = getDatabase()
  const now = Date.now()
  const retentionMs = retentionDays * 24 * 60 * 60 * 1000
  const warningMs = warningDays * 24 * 60 * 60 * 1000

  // Captures whose effective age is between (retentionDays - warningDays) and retentionDays old
  const cutoffStart = now - retentionMs // would be deleted now
  const cutoffEnd = now - retentionMs + warningMs // will be deleted in warningDays

  const stmt = database.prepare(`
    SELECT id, timestamp, retention_renewed_at
    FROM captures
    WHERE COALESCE(retention_renewed_at, timestamp) >= ?
      AND COALESCE(retention_renewed_at, timestamp) < ?
    ORDER BY COALESCE(retention_renewed_at, timestamp) ASC
  `)

  return stmt.all(cutoffStart, cutoffEnd) as Array<{
    id: string
    timestamp: number
    retention_renewed_at: number | null
  }>
}

/**
 * Renew retention for captures by setting retention_renewed_at = now.
 */
export function renewCaptureRetention(captureIds: string[]): number {
  if (captureIds.length === 0) return 0

  const database = getDatabase()
  const now = Date.now()
  const stmt = database.prepare('UPDATE captures SET retention_renewed_at = ? WHERE id = ?')

  const transaction = database.transaction((ids: string[]) => {
    let updated = 0
    for (const id of ids) {
      const result = stmt.run(now, id)
      updated += result.changes
    }
    return updated
  })

  return transaction(captureIds)
}

export function closeDatabase(): void {
  isShuttingDown = true
  if (db) {
    db.close()
    db = null
    log.info('database closed')
  }
}

// ============================================================================
// Settings Operations
// ============================================================================

function initDefaultSettings(): void {
  const database = getDatabase()
  const insert = database.prepare(
    'INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)'
  )

  const defaults = {
    storage_limit_gb: '10',
    auto_cleanup_enabled: 'true',
    cleanup_after_days: '360',
    backup_interval_hours: '24',
    last_backup_at: null,
    question_mode: 'curious',
    error_reporting_enabled: 'true',
    analytics_enabled: 'true'
  }

  for (const [key, value] of Object.entries(defaults)) {
    insert.run(key, value)
  }
}

export function getSetting(key: string): string | null {
  const database = getDatabase()
  const stmt = database.prepare('SELECT value FROM settings WHERE key = ?')
  const row = stmt.get(key) as { value: string | null } | undefined
  return row?.value ?? null
}

export function setSetting(key: string, value: string | null): void {
  const database = getDatabase()
  const stmt = database.prepare(
    'INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)'
  )
  stmt.run(key, value)
}

function parseQuestionMode(value: string | null): LocalSettings['question_mode'] {
  if (value === 'curious' || value === 'interactive' || value === 'off') {
    return value
  }
  return 'curious'
}

export function getLocalSettings(): LocalSettings {
  return {
    storage_limit_gb: parseFloat(getSetting('storage_limit_gb') ?? '10'),
    auto_cleanup_enabled: getSetting('auto_cleanup_enabled') === 'true',
    cleanup_after_days: parseInt(getSetting('cleanup_after_days') ?? '360', 10),
    backup_interval_hours: parseInt(getSetting('backup_interval_hours') ?? '24', 10),
    last_backup_at: getSetting('last_backup_at')
      ? parseInt(getSetting('last_backup_at')!, 10)
      : null,
    question_mode: parseQuestionMode(getSetting('question_mode')),
    error_reporting_enabled: getSetting('error_reporting_enabled') !== 'false',
    analytics_enabled: getSetting('analytics_enabled') === 'true'
  }
}

export function updateLocalSettings(settings: Partial<LocalSettings>): void {
  if (settings.storage_limit_gb !== undefined) {
    setSetting('storage_limit_gb', settings.storage_limit_gb.toString())
  }
  if (settings.auto_cleanup_enabled !== undefined) {
    setSetting('auto_cleanup_enabled', settings.auto_cleanup_enabled.toString())
  }
  if (settings.cleanup_after_days !== undefined) {
    setSetting('cleanup_after_days', settings.cleanup_after_days.toString())
  }
  if (settings.backup_interval_hours !== undefined) {
    setSetting('backup_interval_hours', settings.backup_interval_hours.toString())
  }
  if (settings.last_backup_at !== undefined) {
    setSetting(
      'last_backup_at',
      settings.last_backup_at !== null ? settings.last_backup_at.toString() : null
    )
  }
  if (settings.question_mode !== undefined) {
    setSetting('question_mode', settings.question_mode)
  }
  if (settings.error_reporting_enabled !== undefined) {
    setSetting('error_reporting_enabled', settings.error_reporting_enabled.toString())
  }
  if (settings.analytics_enabled !== undefined) {
    setSetting('analytics_enabled', settings.analytics_enabled.toString())
  }
}

// ============================================================================
// Capture Operations
// ============================================================================

/**
 * Atomically get the next position for a workflow.
 * Uses INSERT ... SELECT pattern to ensure atomicity at the database level.
 * 
 * @param workflowId - The workflow ID to get the next position for
 * @returns The next position (1-based), or null if no workflow
 */
export function getNextCapturePosition(workflowId: string): number {
  const database = getDatabase()

  // Use a transaction to ensure atomicity
  const transaction = database.transaction((wfId: string): number => {
    // Get the current max position for this workflow
    const result = database.prepare(`
      SELECT COALESCE(MAX(position), 0) as max_position
      FROM captures
      WHERE workflow_id = ?
    `).get(wfId) as { max_position: number }

    const nextPosition = result.max_position + 1
    return nextPosition
  })

  return transaction(workflowId)
}

/**
 * Save a capture with atomic position assignment.
 * If workflow_id is provided and position is not, position is assigned atomically.
 * Includes retry logic for constraint violations.
 */
export function saveCapture(input: LocalCaptureInput): LocalCapture {
  const database = getDatabase()

  // Determine the position to use
  let position = input.position ?? null
  const workflowId = input.workflow_id ?? null

  // If workflow_id is provided but position is not, assign position atomically
  if (workflowId && position === null) {
    position = getNextCapturePosition(workflowId)
  }

  const stmt = database.prepare(`
    INSERT INTO captures (
      id,
      timestamp,
      screenshot_path,
      active_app,
      active_url,
      trigger_type,
      mouse_position,
      task_session_id,
      workflow_id,
      position
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)

  // Encrypt sensitive fields before storage
  const encryptedApp = encryptField(input.active_app ? JSON.stringify(input.active_app) : null)
  const encryptedUrl = encryptField(input.active_url ?? null)

  try {
    stmt.run(
      input.id,
      input.timestamp,
      input.screenshot_path ?? null,
      encryptedApp,
      encryptedUrl,
      input.trigger_type,
      input.mouse_position ? JSON.stringify(input.mouse_position) : null,
      input.task_session_id ?? null,
      workflowId,
      position
    )
  } catch (error) {
    // Check if this is a unique constraint violation
    if (error instanceof Error && error.message.includes('UNIQUE constraint failed')) {
      log.warn({ captureId: input.id, workflowId }, 'unique constraint violation on position, retrying')

      // Retry with the next position (handles race condition)
      if (workflowId) {
        position = getNextCapturePosition(workflowId)
        stmt.run(
          input.id,
          input.timestamp,
          input.screenshot_path ?? null,
          encryptedApp,
          encryptedUrl,
          input.trigger_type,
          input.mouse_position ? JSON.stringify(input.mouse_position) : null,
          input.task_session_id ?? null,
          workflowId,
          position
        )
      } else {
        throw error
      }
    } else {
      throw error
    }
  }

  return getCaptureById(input.id)!
}

/**
 * Save a capture with retry logic for constraint violations.
 * Max 3 retries with exponential backoff.
 * 
 * NOTE: This function is async to allow non-blocking retries.
 * The database operations are still synchronous (better-sqlite3),
 * but the retry delays are async to not block the event loop.
 */
export async function saveCaptureWithRetry(
  input: LocalCaptureInput,
  maxRetries = 3
): Promise<LocalCapture> {
  let lastError: Error | null = null
  
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      return saveCapture(input)
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error))
      
      // Only retry on unique constraint violations
      if (lastError.message.includes('UNIQUE constraint failed')) {
        const delay = Math.pow(2, attempt) * 10 // 10ms, 20ms, 40ms
        log.warn({ captureId: input.id, attempt: attempt + 1, maxRetries, delayMs: delay }, 'capture save failed, retrying')
        
        // Non-blocking delay - allows event loop to process other events
        await new Promise(resolve => setTimeout(resolve, delay))
        continue
      } else if (lastError.message.includes('FOREIGN KEY constraint failed')) {
        // FK failures are NOT transient - don't retry
        log.error({ err: lastError, captureId: input.id }, 'foreign key constraint failed — workflow does not exist')
        throw lastError
      }
      
      // Not a retryable error
      throw error
    }
  }
  
  throw lastError || new Error('Failed to save capture after max retries')
}

export function getCaptureById(id: string): LocalCapture | null {
  const database = getDatabase()
  const stmt = database.prepare(`
    SELECT
      captures.*,
      task_sessions.name AS task_session_name
    FROM captures
    LEFT JOIN task_sessions ON captures.task_session_id = task_sessions.id
    WHERE captures.id = ?
  `)
  return decryptCaptureRow(stmt.get(id) as LocalCapture | undefined)
}

export function getCaptures(options: CaptureQueryOptions = {}): LocalCapture[] {
  const database = getDatabase()
  const {
    limit = 50,
    offset = 0,
    sync_status,
    from_timestamp,
    to_timestamp,
    order = 'desc',
    task_session_id,
    workflow_id
  } = options

  let query = `
    SELECT
      captures.*,
      task_sessions.name AS task_session_name
    FROM captures
    LEFT JOIN task_sessions ON captures.task_session_id = task_sessions.id
    WHERE 1=1
  `
  const params: (string | number)[] = []

  if (sync_status) {
    query += ' AND sync_status = ?'
    params.push(sync_status)
  }

  if (from_timestamp !== undefined) {
    query += ' AND timestamp >= ?'
    params.push(from_timestamp)
  }

  if (to_timestamp !== undefined) {
    query += ' AND timestamp <= ?'
    params.push(to_timestamp)
  }

  if (task_session_id !== undefined) {
    if (task_session_id === null) {
      query += ' AND task_session_id IS NULL'
    } else {
      query += ' AND task_session_id = ?'
      params.push(task_session_id)
    }
  }

  if (workflow_id !== undefined) {
    if (workflow_id === null) {
      query += ' AND captures.workflow_id IS NULL'
    } else {
      query += ' AND captures.workflow_id = ?'
      params.push(workflow_id)
    }
  }

  query += ` ORDER BY timestamp ${order === 'asc' ? 'ASC' : 'DESC'}`
  query += ' LIMIT ? OFFSET ?'
  params.push(limit, offset)

  const stmt = database.prepare(query)
  return decryptCaptureRows(stmt.all(...params) as LocalCapture[])
}

export function getCapturesCount(options: CaptureQueryOptions | SyncStatus = {}): number {
  const database = getDatabase()

  const normalizedOptions: CaptureQueryOptions =
    typeof options === 'string' ? { sync_status: options } : options

  const { sync_status, from_timestamp, to_timestamp, task_session_id, workflow_id } = normalizedOptions

  let query = 'SELECT COUNT(*) as count FROM captures WHERE 1=1'
  const params: (string | number)[] = []

  if (sync_status) {
    query += ' AND sync_status = ?'
    params.push(sync_status)
  }

  if (from_timestamp !== undefined) {
    query += ' AND timestamp >= ?'
    params.push(from_timestamp)
  }

  if (to_timestamp !== undefined) {
    query += ' AND timestamp <= ?'
    params.push(to_timestamp)
  }

  if (task_session_id !== undefined) {
    if (task_session_id === null) {
      query += ' AND task_session_id IS NULL'
    } else {
      query += ' AND task_session_id = ?'
      params.push(task_session_id)
    }
  }

  if (workflow_id !== undefined) {
    if (workflow_id === null) {
      query += ' AND workflow_id IS NULL'
    } else {
      query += ' AND workflow_id = ?'
      params.push(workflow_id)
    }
  }

  const stmt = database.prepare(query)
  const row = stmt.get(...params) as { count: number }
  return row.count
}

export function updateCaptureScreenshotPath(id: string, screenshotPath: string): void {
  const database = getDatabase()
  const stmt = database.prepare('UPDATE captures SET screenshot_path = ? WHERE id = ?')
  stmt.run(screenshotPath, id)
}

export function updateCaptureSyncStatus(
  id: string,
  status: SyncStatus,
  incrementAttempts = false
): void {
  const database = getDatabase()

  if (incrementAttempts) {
    const stmt = database.prepare(`
      UPDATE captures
      SET sync_status = ?, sync_attempts = sync_attempts + 1, last_sync_attempt = ?
      WHERE id = ?
    `)
    stmt.run(status, Date.now(), id)
  } else {
    const stmt = database.prepare('UPDATE captures SET sync_status = ? WHERE id = ?')
    stmt.run(status, id)
  }
}

export function deleteCapture(id: string): boolean {
  const database = getDatabase()
  const stmt = database.prepare('DELETE FROM captures WHERE id = ?')
  const result = stmt.run(id)
  return result.changes > 0
}

export function deleteCapturesBefore(timestamp: number): number {
  const database = getDatabase()
  const stmt = database.prepare('DELETE FROM captures WHERE timestamp < ? AND sync_status = ?')
  const result = stmt.run(timestamp, 'synced')
  return result.changes
}

// ============================================================================
// Workflow Cascade Delete Helpers
// ============================================================================

interface WorkflowDeleteCountSummary {
  deletedWorkflows: number
  deletedTaskSessions: number
  deletedCaptures: number
  deletedAnalyses: number
  deletedQuestions: number
  deletedTaskExecutions: number
  deletedSteps: number
  deletedApiUsages: number
}

export interface WorkflowDeleteResult extends WorkflowDeleteCountSummary {
  screenshotPaths: string[]
}

function createEmptyWorkflowDeleteCountSummary(): WorkflowDeleteCountSummary {
  return {
    deletedWorkflows: 0,
    deletedTaskSessions: 0,
    deletedCaptures: 0,
    deletedAnalyses: 0,
    deletedQuestions: 0,
    deletedTaskExecutions: 0,
    deletedSteps: 0,
    deletedApiUsages: 0
  }
}

function tableExists(database: Database.Database, tableName: string): boolean {
  const table = database
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(tableName) as { name?: string } | undefined
  return Boolean(table?.name)
}

function createInClause(values: readonly string[]): string {
  return values.map(() => '?').join(', ')
}

function dedupeStrings(values: Array<string | null | undefined>): string[] {
  return [...new Set(values.filter((value): value is string => Boolean(value && value.length > 0)))]
}

function buildCaptureLinkClause(
  workflowIds: readonly string[],
  taskSessionIds: readonly string[]
): { clause: string; params: string[] } {
  const conditions: string[] = []
  const params: string[] = []

  if (workflowIds.length > 0) {
    conditions.push(`workflow_id IN (${createInClause(workflowIds)})`)
    params.push(...workflowIds)
  }
  if (taskSessionIds.length > 0) {
    conditions.push(`task_session_id IN (${createInClause(taskSessionIds)})`)
    params.push(...taskSessionIds)
  }

  if (conditions.length === 0) {
    return { clause: '1 = 0', params: [] }
  }

  return { clause: conditions.join(' OR '), params }
}

function collectWorkflowGraphForDeletion(
  database: Database.Database,
  initialWorkflowIds: readonly string[],
  initialTaskSessionIds: readonly string[]
): {
  workflowIds: string[]
  taskSessionIds: string[]
  captureIds: string[]
  screenshotPaths: string[]
  analysisIds: string[]
  taskExecutionIds: string[]
} {
  const workflowIdSet = new Set(initialWorkflowIds)
  const taskSessionIdSet = new Set(initialTaskSessionIds)

  const baseCaptureLink = buildCaptureLinkClause([...workflowIdSet], [...taskSessionIdSet])
  const captureRows = database
    .prepare(
      `SELECT id, screenshot_path, workflow_id, task_session_id
       FROM captures
       WHERE ${baseCaptureLink.clause}`
    )
    .all(...baseCaptureLink.params) as Array<{
    id: string
    screenshot_path: string | null
    workflow_id: string | null
    task_session_id: string | null
  }>

  for (const row of captureRows) {
    if (row.workflow_id) {
      workflowIdSet.add(row.workflow_id)
    }
    if (row.task_session_id) {
      taskSessionIdSet.add(row.task_session_id)
    }
  }

  const expandedCaptureLink = buildCaptureLinkClause([...workflowIdSet], [...taskSessionIdSet])
  const expandedCaptureRows = database
    .prepare(
      `SELECT id, screenshot_path, workflow_id, task_session_id
       FROM captures
       WHERE ${expandedCaptureLink.clause}`
    )
    .all(...expandedCaptureLink.params) as Array<{
    id: string
    screenshot_path: string | null
    workflow_id: string | null
    task_session_id: string | null
  }>

  const captureIds = dedupeStrings(expandedCaptureRows.map((row) => row.id))
  const screenshotPaths = dedupeStrings(
    expandedCaptureRows.map((row) => row.screenshot_path ?? null)
  )

  for (const row of expandedCaptureRows) {
    if (row.workflow_id) {
      workflowIdSet.add(row.workflow_id)
    }
    if (row.task_session_id) {
      taskSessionIdSet.add(row.task_session_id)
    }
  }

  const workflowIds = [...workflowIdSet]
  const taskSessionIds = [...taskSessionIdSet]

  const analysisIds: string[] = []
  if (workflowIds.length > 0 || captureIds.length > 0) {
    const conditions: string[] = []
    const params: string[] = []
    if (workflowIds.length > 0) {
      conditions.push(`workflow_id IN (${createInClause(workflowIds)})`)
      params.push(...workflowIds)
    }
    if (captureIds.length > 0) {
      conditions.push(`capture_id IN (${createInClause(captureIds)})`)
      params.push(...captureIds)
    }

    const rows = database
      .prepare(`SELECT id FROM analyses WHERE ${conditions.join(' OR ')}`)
      .all(...params) as Array<{ id: string }>
    analysisIds.push(...dedupeStrings(rows.map((row) => row.id)))
  }

  const taskExecutionIds: string[] = []
  if (workflowIds.length > 0 && tableExists(database, 'task_executions')) {
    const rows = database
      .prepare(
        `SELECT id FROM task_executions WHERE workflow_id IN (${createInClause(workflowIds)})`
      )
      .all(...workflowIds) as Array<{ id: string }>
    taskExecutionIds.push(...dedupeStrings(rows.map((row) => row.id)))
  }

  return {
    workflowIds,
    taskSessionIds,
    captureIds,
    screenshotPaths,
    analysisIds,
    taskExecutionIds
  }
}

function deleteWorkflowGraph(
  database: Database.Database,
  initialWorkflowIds: readonly string[],
  initialTaskSessionIds: readonly string[]
): WorkflowDeleteResult {
  const counts = createEmptyWorkflowDeleteCountSummary()
  const graph = collectWorkflowGraphForDeletion(database, initialWorkflowIds, initialTaskSessionIds)
  const workflowIds = graph.workflowIds
  const taskSessionIds = graph.taskSessionIds
  const captureIds = graph.captureIds
  const analysisIds = graph.analysisIds
  const taskExecutionIds = graph.taskExecutionIds

  if (workflowIds.length > 0 || analysisIds.length > 0) {
    const questionConditions: string[] = []
    const questionParams: string[] = []

    if (workflowIds.length > 0) {
      questionConditions.push(`workflow_id IN (${createInClause(workflowIds)})`)
      questionParams.push(...workflowIds)
    }
    if (analysisIds.length > 0) {
      questionConditions.push(`analysis_id IN (${createInClause(analysisIds)})`)
      questionParams.push(...analysisIds)
    }

    const result = database
      .prepare(`DELETE FROM questions WHERE ${questionConditions.join(' OR ')}`)
      .run(...questionParams)
    counts.deletedQuestions += result.changes
  }

  if (taskExecutionIds.length > 0 && tableExists(database, 'task_execution_platforms')) {
    database
      .prepare(
        `DELETE FROM task_execution_platforms
         WHERE task_execution_id IN (${createInClause(taskExecutionIds)})`
      )
      .run(...taskExecutionIds)
  }

  if ((taskExecutionIds.length > 0 || captureIds.length > 0) && tableExists(database, 'steps')) {
    const stepConditions: string[] = []
    const stepParams: string[] = []

    if (taskExecutionIds.length > 0) {
      stepConditions.push(`task_execution_id IN (${createInClause(taskExecutionIds)})`)
      stepParams.push(...taskExecutionIds)
    }
    if (captureIds.length > 0) {
      stepConditions.push(`capture_id IN (${createInClause(captureIds)})`)
      stepParams.push(...captureIds)
    }

    const result = database
      .prepare(`DELETE FROM steps WHERE ${stepConditions.join(' OR ')}`)
      .run(...stepParams)
    counts.deletedSteps += result.changes
  }

  if (analysisIds.length > 0) {
    const result = database
      .prepare(`DELETE FROM analyses WHERE id IN (${createInClause(analysisIds)})`)
      .run(...analysisIds)
    counts.deletedAnalyses += result.changes
  } else if (workflowIds.length > 0 || captureIds.length > 0) {
    const analysisConditions: string[] = []
    const analysisParams: string[] = []
    if (workflowIds.length > 0) {
      analysisConditions.push(`workflow_id IN (${createInClause(workflowIds)})`)
      analysisParams.push(...workflowIds)
    }
    if (captureIds.length > 0) {
      analysisConditions.push(`capture_id IN (${createInClause(captureIds)})`)
      analysisParams.push(...captureIds)
    }
    const result = database
      .prepare(`DELETE FROM analyses WHERE ${analysisConditions.join(' OR ')}`)
      .run(...analysisParams)
    counts.deletedAnalyses += result.changes
  }

  if (workflowIds.length > 0 && tableExists(database, 'task_executions')) {
    const result = database
      .prepare(
        `DELETE FROM task_executions WHERE workflow_id IN (${createInClause(workflowIds)})`
      )
      .run(...workflowIds)
    counts.deletedTaskExecutions += result.changes
  }

  if (workflowIds.length > 0 && tableExists(database, 'api_usages')) {
    const result = database
      .prepare(`DELETE FROM api_usages WHERE workflow_id IN (${createInClause(workflowIds)})`)
      .run(...workflowIds)
    counts.deletedApiUsages += result.changes
  }

  if (captureIds.length > 0) {
    database
      .prepare(`DELETE FROM sync_queue WHERE capture_id IN (${createInClause(captureIds)})`)
      .run(...captureIds)
  }

  const captureLink = buildCaptureLinkClause(workflowIds, taskSessionIds)
  if (captureLink.params.length > 0) {
    const result = database
      .prepare(`DELETE FROM captures WHERE ${captureLink.clause}`)
      .run(...captureLink.params)
    counts.deletedCaptures += result.changes
  }

  if (taskSessionIds.length > 0) {
    const result = database
      .prepare(`DELETE FROM task_sessions WHERE id IN (${createInClause(taskSessionIds)})`)
      .run(...taskSessionIds)
    counts.deletedTaskSessions += result.changes
  }

  if (workflowIds.length > 0) {
    const result = database
      .prepare(`DELETE FROM workflows WHERE id IN (${createInClause(workflowIds)})`)
      .run(...workflowIds)
    counts.deletedWorkflows += result.changes
  }

  return { ...counts, screenshotPaths: graph.screenshotPaths }
}

// ============================================================================
// Task Session Operations
// ============================================================================

export function createTaskSession(name: string): LocalTaskSession {
  const database = getDatabase()
  const id = randomUUID()
  const startedAt = Date.now()

  const stmt = database.prepare(`
    INSERT INTO task_sessions (id, name, started_at, ended_at, created_at)
    VALUES (?, ?, ?, ?, ?)
  `)
  stmt.run(id, name, startedAt, null, startedAt)

  return getTaskSessionById(id)!
}

export function endTaskSession(id: string): LocalTaskSession | null {
  const database = getDatabase()
  const endedAt = Date.now()

  const stmt = database.prepare(`
    UPDATE task_sessions
    SET ended_at = ?
    WHERE id = ? AND ended_at IS NULL
  `)
  stmt.run(endedAt, id)

  return getTaskSessionById(id)
}

export function updateTaskSessionName(id: string, name: string): LocalTaskSession | null {
  const database = getDatabase()
  const trimmed = name.trim()
  if (!trimmed) return getTaskSessionById(id)

  database.prepare('UPDATE task_sessions SET name = ? WHERE id = ?').run(trimmed, id)
  return getTaskSessionById(id)
}

export function deleteTaskSession(id: string): boolean {
  const database = getDatabase()
  const transaction = database.transaction((identifier: string): WorkflowDeleteResult => {
    return deleteWorkflowGraph(database, [identifier], [identifier])
  })
  const result = transaction(id)
  return result.deletedTaskSessions > 0 || result.deletedWorkflows > 0
}

export function deleteAllTaskSessions(): number {
  const database = getDatabase()
  const workflowRows = database
    .prepare('SELECT id FROM workflows')
    .all() as Array<{ id: string }>
  const taskSessionRows = database
    .prepare('SELECT id FROM task_sessions')
    .all() as Array<{ id: string }>

  const workflowIds = workflowRows.map((row) => row.id)
  const taskSessionIds = taskSessionRows.map((row) => row.id)

  const transaction = database.transaction((): WorkflowDeleteResult => {
    return deleteWorkflowGraph(database, workflowIds, taskSessionIds)
  })

  return transaction().deletedTaskSessions
}

export function getTaskSessionById(id: string): LocalTaskSession | null {
  const database = getDatabase()
  const stmt = database.prepare('SELECT * FROM task_sessions WHERE id = ?')
  return (stmt.get(id) as LocalTaskSession) ?? null
}

export function getActiveTaskSession(): LocalTaskSession | null {
  const database = getDatabase()
  const stmt = database.prepare(`
    SELECT * FROM task_sessions
    WHERE ended_at IS NULL
    ORDER BY started_at DESC
    LIMIT 1
  `)
  return (stmt.get() as LocalTaskSession) ?? null
}

export function listTaskSessions(): TaskSessionSummary[] {
  const database = getDatabase()
  const stmt = database.prepare(`
    SELECT
      ts.*,
      COUNT(c.id) as capture_count,
      COALESCE(w.analysis_count, 0) as analysis_count,
      COALESCE(w.status, CASE WHEN ts.ended_at IS NULL THEN 'recording' ELSE 'completed' END) as status,
      w.summary as ai_summary
    FROM task_sessions ts
    LEFT JOIN captures c ON c.task_session_id = ts.id
    LEFT JOIN workflows w ON w.id = ts.id
    GROUP BY ts.id
    ORDER BY ts.started_at DESC
  `)
  const rows = stmt.all() as TaskSessionSummary[]
  for (const row of rows) {
    row.ai_summary = decryptField(row.ai_summary)
  }
  return rows
}

export function getTaskSessionSummaryById(id: string): TaskSessionSummary | null {
  const database = getDatabase()
  const stmt = database.prepare(`
    SELECT
      ts.*,
      COUNT(c.id) as capture_count,
      COALESCE(w.analysis_count, 0) as analysis_count,
      COALESCE(w.status, CASE WHEN ts.ended_at IS NULL THEN 'recording' ELSE 'completed' END) as status,
      w.summary as ai_summary
    FROM task_sessions ts
    LEFT JOIN captures c ON c.task_session_id = ts.id
    LEFT JOIN workflows w ON w.id = ts.id
    WHERE ts.id = ?
    GROUP BY ts.id
  `)
  const row = (stmt.get(id) as TaskSessionSummary) ?? null
  if (row) {
    row.ai_summary = decryptField(row.ai_summary)
  }
  return row
}

// ============================================================================
// Workflow Operations
// ============================================================================

export function createWorkflow(input: LocalWorkflowInput): LocalWorkflow {
  const database = getDatabase()
  const stmt = database.prepare(`
    INSERT INTO workflows (id, status, started_at, ended_at, capture_count, analysis_count, total_tokens_used, summary, error_message)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)
  stmt.run(
    input.id,
    input.status ?? 'recording',
    input.started_at,
    input.ended_at ?? null,
    input.capture_count ?? 0,
    input.analysis_count ?? 0,
    input.total_tokens_used ?? 0,
    encryptField(input.summary ?? null),
    input.error_message ?? null
  )
  return getWorkflow(input.id)!
}

export function getWorkflow(id: string): LocalWorkflow | null {
  const database = getDatabase()
  const stmt = database.prepare('SELECT * FROM workflows WHERE id = ?')
  return decryptWorkflowRow(stmt.get(id) as LocalWorkflow | undefined)
}

export function updateWorkflow(id: string, updates: WorkflowUpdate): LocalWorkflow | null {
  const database = getDatabase()
  const setClauses: string[] = []
  const params: (string | number | null)[] = []

  if (updates.status !== undefined) {
    setClauses.push('status = ?')
    params.push(updates.status)
  }
  if (updates.ended_at !== undefined) {
    setClauses.push('ended_at = ?')
    params.push(updates.ended_at ?? null)
  }
  if (updates.capture_count !== undefined) {
    setClauses.push('capture_count = ?')
    params.push(updates.capture_count)
  }
  if (updates.analysis_count !== undefined) {
    setClauses.push('analysis_count = ?')
    params.push(updates.analysis_count)
  }
  if (updates.total_tokens_used !== undefined) {
    setClauses.push('total_tokens_used = ?')
    params.push(updates.total_tokens_used)
  }
  if (updates.summary !== undefined) {
    setClauses.push('summary = ?')
    params.push(encryptField(updates.summary ?? null))
  }
  if (updates.error_message !== undefined) {
    setClauses.push('error_message = ?')
    params.push(updates.error_message ?? null)
  }
  if (updates.sync_status !== undefined) {
    setClauses.push('sync_status = ?')
    params.push(updates.sync_status)
  }
  if (updates.prompt_b_rerun !== undefined) {
    setClauses.push('prompt_b_rerun = ?')
    params.push(updates.prompt_b_rerun)
  }

  if (setClauses.length === 0) return getWorkflow(id)

  params.push(id)
  const stmt = database.prepare(`UPDATE workflows SET ${setClauses.join(', ')} WHERE id = ?`)
  stmt.run(...params)
  return getWorkflow(id)
}

export function getActiveWorkflow(): LocalWorkflow | null {
  const database = getDatabase()
  const stmt = database.prepare(`
    SELECT * FROM workflows WHERE status = 'recording' ORDER BY started_at DESC LIMIT 1
  `)
  return decryptWorkflowRow(stmt.get() as LocalWorkflow | undefined)
}

/**
 * Get workflows that are stuck in 'processing' state (for recovery).
 */
export function getProcessingWorkflows(): LocalWorkflow[] {
  const database = getDatabase()
  const stmt = database.prepare(`
    SELECT * FROM workflows
    WHERE status = 'processing'
    ORDER BY started_at DESC
  `)
  return decryptWorkflowRows(stmt.all() as LocalWorkflow[])
}

/**
 * Get workflows stuck in 'recording' state (from force quit / crash).
 */
export function getRecordingWorkflows(): LocalWorkflow[] {
  const database = getDatabase()
  const stmt = database.prepare(`
    SELECT * FROM workflows
    WHERE status = 'recording'
    ORDER BY started_at DESC
  `)
  return decryptWorkflowRows(stmt.all() as LocalWorkflow[])
}

/**
 * Close a task session if still open. No-op if already closed.
 * Used during recovery when a force quit left a task session open.
 */
export function endTaskSessionIfOpen(id: string): void {
  const database = getDatabase()
  database.prepare(`
    UPDATE task_sessions
    SET ended_at = ?
    WHERE id = ? AND ended_at IS NULL
  `).run(Date.now(), id)
}

/**
 * Get the count of captures for a workflow.
 */
export function getCaptureCountForWorkflow(workflowId: string): number {
  const database = getDatabase()
  const stmt = database.prepare(`
    SELECT COUNT(*) as count FROM captures WHERE workflow_id = ?
  `)
  const result = stmt.get(workflowId) as { count: number }
  return result.count
}

/**
 * Get the count of analyses for a workflow.
 */
export function getAnalysisCountForWorkflow(workflowId: string): number {
  const database = getDatabase()
  const stmt = database.prepare(`
    SELECT COUNT(*) as count FROM analyses WHERE workflow_id = ?
  `)
  const result = stmt.get(workflowId) as { count: number }
  return result.count
}

export function listAllWorkflows(): LocalWorkflow[] {
  const database = getDatabase()
  const stmt = database.prepare('SELECT * FROM workflows ORDER BY started_at DESC')
  return decryptWorkflowRows(stmt.all() as LocalWorkflow[])
}

export function deleteWorkflow(id: string): boolean {
  const database = getDatabase()
  const transaction = database.transaction((identifier: string): WorkflowDeleteResult => {
    return deleteWorkflowGraph(database, [identifier], [identifier])
  })
  const result = transaction(id)
  return result.deletedWorkflows > 0 || result.deletedTaskSessions > 0
}

export function deleteAllWorkflows(): number {
  const database = getDatabase()
  const workflowRows = database
    .prepare('SELECT id FROM workflows')
    .all() as Array<{ id: string }>
  const taskSessionRows = database
    .prepare('SELECT id FROM task_sessions')
    .all() as Array<{ id: string }>

  const workflowIds = workflowRows.map((row) => row.id)
  const taskSessionIds = taskSessionRows.map((row) => row.id)

  const transaction = database.transaction((): WorkflowDeleteResult => {
    return deleteWorkflowGraph(database, workflowIds, taskSessionIds)
  })
  return transaction().deletedWorkflows
}

export function deleteWorkflowGraphByIdentifier(identifier: string): WorkflowDeleteResult {
  const database = getDatabase()
  const transaction = database.transaction((inputIdentifier: string): WorkflowDeleteResult => {
    return deleteWorkflowGraph(database, [inputIdentifier], [inputIdentifier])
  })
  return transaction(identifier)
}

export function deleteAllWorkflowGraphs(): WorkflowDeleteResult {
  const database = getDatabase()

  const workflowRows = database
    .prepare('SELECT id FROM workflows')
    .all() as Array<{ id: string }>
  const taskSessionRows = database
    .prepare('SELECT id FROM task_sessions')
    .all() as Array<{ id: string }>
  const captureRows = database
    .prepare(
      'SELECT DISTINCT workflow_id, task_session_id FROM captures WHERE workflow_id IS NOT NULL OR task_session_id IS NOT NULL'
    )
    .all() as Array<{ workflow_id: string | null; task_session_id: string | null }>

  const workflowIds = dedupeStrings([
    ...workflowRows.map((row) => row.id),
    ...captureRows.map((row) => row.workflow_id)
  ])
  const taskSessionIds = dedupeStrings([
    ...taskSessionRows.map((row) => row.id),
    ...captureRows.map((row) => row.task_session_id)
  ])

  const transaction = database.transaction((): WorkflowDeleteResult => {
    return deleteWorkflowGraph(database, workflowIds, taskSessionIds)
  })
  return transaction()
}

export function getWorkflowsForSync(): LocalWorkflow[] {
  const database = getDatabase()
  const stmt = database.prepare("SELECT * FROM workflows WHERE sync_status = 'pending'")
  return decryptWorkflowRows(stmt.all() as LocalWorkflow[])
}

export function markWorkflowSynced(id: string): void {
  const database = getDatabase()
  const stmt = database.prepare("UPDATE workflows SET sync_status = 'synced' WHERE id = ?")
  stmt.run(id)
}

// ============================================================================
// Analysis Operations
// ============================================================================

export function createAnalysis(input: LocalAnalysisInput): LocalAnalysis {
  const database = getDatabase()
  const stmt = database.prepare(`
    INSERT INTO analyses (id, workflow_id, capture_id, position, raw_response, understanding, confidence, understanding_changed, input_context, latency_ms, tokens_used)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)
  stmt.run(
    input.id,
    input.workflow_id,
    input.capture_id,
    input.position,
    input.raw_response,
    encryptField(input.understanding),
    input.confidence,
    input.understanding_changed ? 1 : 0,
    JSON.stringify(input.input_context),
    input.latency_ms,
    JSON.stringify(input.tokens_used)
  )
  return getAnalysis(input.id)!
}

function getAnalysis(id: string): LocalAnalysis | null {
  const database = getDatabase()
  const stmt = database.prepare('SELECT * FROM analyses WHERE id = ?')
  return decryptAnalysisRow(stmt.get(id) as LocalAnalysis | undefined)
}

export function getAnalysesForWorkflow(workflowId: string): LocalAnalysis[] {
  const database = getDatabase()
  const stmt = database.prepare(
    'SELECT * FROM analyses WHERE workflow_id = ? ORDER BY position ASC'
  )
  return decryptAnalysisRows(stmt.all(workflowId) as LocalAnalysis[])
}

export function getAnalysisByCaptureId(captureId: string): LocalAnalysis | null {
  const database = getDatabase()
  const stmt = database.prepare('SELECT * FROM analyses WHERE capture_id = ? ORDER BY position DESC LIMIT 1')
  return decryptAnalysisRow(stmt.get(captureId) as LocalAnalysis | undefined)
}

export function getAnalysesForSync(): LocalAnalysis[] {
  const database = getDatabase()
  const stmt = database.prepare("SELECT * FROM analyses WHERE sync_status = 'pending'")
  return decryptAnalysisRows(stmt.all() as LocalAnalysis[])
}

export function markAnalysisSynced(id: string): void {
  const database = getDatabase()
  const stmt = database.prepare("UPDATE analyses SET sync_status = 'synced' WHERE id = ?")
  stmt.run(id)
}

// ============================================================================
// API Usage Sync
// ============================================================================

export interface LocalApiUsage {
  id: string
  workflow_id: string | null
  service: string
  operation: string
  model: string
  input_tokens: number
  output_tokens: number
  total_tokens: number
  cost_cents: number
  capture_count: number | null
  success: number
  error_message: string | null
  latency_ms: number | null
  source: string
  created_at: number
  sync_status: string
}

export function getApiUsagesForSync(batchSize = 50): LocalApiUsage[] {
  const database = getDatabase()
  try {
    const stmt = database.prepare(
      "SELECT * FROM api_usages WHERE sync_status = 'pending' LIMIT ?"
    )
    return stmt.all(batchSize) as LocalApiUsage[]
  } catch {
    // Table may not exist yet if no AI calls have been made
    return []
  }
}

export function markApiUsagesSynced(ids: string[]): void {
  const database = getDatabase()
  try {
    const stmt = database.prepare("UPDATE api_usages SET sync_status = 'synced' WHERE id = ?")
    const transaction = database.transaction((idsToMark: string[]) => {
      for (const id of idsToMark) {
        stmt.run(id)
      }
    })
    transaction(ids)
  } catch {
    // Table may not exist yet
  }
}

// ============================================================================
// Session Results Sync (Tasks, Executions, Steps, Platforms)
// ============================================================================

export interface PendingSessionResults {
  tasks: Array<{
    id: string
    name: string
    description: string
    confidence: number
    occurrence_count: number
    first_seen_at: number
    last_seen_at: number
  }>
  taskExecutions: Array<{
    id: string
    task_id: string
    workflow_id: string
    start_position: number
    end_position: number
    started_at: number
    ended_at: number
    context: string
  }>
  steps: Array<{
    id: string
    task_execution_id: string
    capture_id: string | null
    position: number
    description: string
  }>
  platforms: Array<{
    id: string
    name: string
    type: string
    identifiers: string
    knowledge: string
    first_seen_at: number
    last_seen_at: number
    workflow_count: number
  }>
  taskPlatforms: Array<{ task_id: string; platform_id: string }>
  executionPlatforms: Array<{ task_execution_id: string; platform_id: string }>
}

export function getSessionResultsForSync(): PendingSessionResults | null {
  const database = getDatabase()

  // Check if tables exist (they're created lazily by Prompt B)
  const tasksTableExists = database
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'tasks'")
    .get()
  if (!tasksTableExists) return null

  const tasks = database
    .prepare("SELECT id, name, description, confidence, occurrence_count, first_seen_at, last_seen_at FROM tasks WHERE sync_status = 'pending'")
    .all() as PendingSessionResults['tasks']

  const taskExecutions = database
    .prepare("SELECT id, task_id, workflow_id, start_position, end_position, started_at, ended_at, context FROM task_executions WHERE sync_status = 'pending'")
    .all() as PendingSessionResults['taskExecutions']

  const steps = database
    .prepare("SELECT id, task_execution_id, capture_id, position, description FROM steps WHERE sync_status = 'pending'")
    .all() as PendingSessionResults['steps']

  const platforms = database
    .prepare("SELECT id, name, type, identifiers, knowledge, first_seen_at, last_seen_at, workflow_count FROM platforms WHERE sync_status = 'pending'")
    .all() as PendingSessionResults['platforms']

  // If nothing is pending, skip
  if (tasks.length === 0 && taskExecutions.length === 0 && steps.length === 0 && platforms.length === 0) {
    return null
  }

  // Get join tables for the pending tasks/executions
  const taskIds = tasks.map((t) => t.id)
  const executionIds = taskExecutions.map((e) => e.id)

  let taskPlatforms: PendingSessionResults['taskPlatforms'] = []
  let executionPlatforms: PendingSessionResults['executionPlatforms'] = []

  if (taskIds.length > 0) {
    const placeholders = taskIds.map(() => '?').join(', ')
    taskPlatforms = database
      .prepare(`SELECT task_id, platform_id FROM task_platforms WHERE task_id IN (${placeholders})`)
      .all(...taskIds) as PendingSessionResults['taskPlatforms']
  }

  if (executionIds.length > 0) {
    const placeholders = executionIds.map(() => '?').join(', ')
    executionPlatforms = database
      .prepare(`SELECT task_execution_id, platform_id FROM task_execution_platforms WHERE task_execution_id IN (${placeholders})`)
      .all(...executionIds) as PendingSessionResults['executionPlatforms']
  }

  return { tasks, taskExecutions, steps, platforms, taskPlatforms, executionPlatforms }
}

export function markSessionResultsSynced(
  taskIds: string[],
  taskExecutionIds: string[],
  stepIds: string[],
  platformIds: string[]
): void {
  const database = getDatabase()

  const transaction = database.transaction(() => {
    const updateTask = database.prepare("UPDATE tasks SET sync_status = 'synced' WHERE id = ?")
    const updateExecution = database.prepare("UPDATE task_executions SET sync_status = 'synced' WHERE id = ?")
    const updateStep = database.prepare("UPDATE steps SET sync_status = 'synced' WHERE id = ?")
    const updatePlatform = database.prepare("UPDATE platforms SET sync_status = 'synced' WHERE id = ?")

    for (const id of taskIds) updateTask.run(id)
    for (const id of taskExecutionIds) updateExecution.run(id)
    for (const id of stepIds) updateStep.run(id)
    for (const id of platformIds) updatePlatform.run(id)
  })

  transaction()
}

export function markSessionResultStepsFailed(stepIds: string[]): void {
  if (stepIds.length === 0) {
    return
  }

  const database = getDatabase()
  const transaction = database.transaction((ids: string[]) => {
    const updateStep = database.prepare("UPDATE steps SET sync_status = 'failed' WHERE id = ?")
    for (const id of ids) {
      updateStep.run(id)
    }
  })

  transaction(stepIds)
}

// ============================================================================
// Local Task & Platform Queries (for instant UI loading)
// ============================================================================

interface LocalTaskRow {
  id: string
  name: string
  description: string
  confidence: number
  user_verified: number
  occurrence_count: number
  first_seen_at: number
  last_seen_at: number
  platform_names: string | null
}

interface LocalPlatformRow {
  id: string
  name: string
  type: string
  identifiers: string
  knowledge: string
  first_seen_at: number
  last_seen_at: number
  workflow_count: number
}

interface LocalTaskDetailRow {
  id: string
  name: string
  description: string
  confidence: number
  occurrence_count: number
  user_verified: number
  first_seen_at: number
  last_seen_at: number
}

interface LocalTaskPlatformDetailRow {
  id: string
  name: string
  type: string
  identifiers: string
  knowledge: string
}

interface LocalExecutionRow {
  id: string
  task_id: string
  workflow_id: string
  started_at: number
  ended_at: number
  context: string | null
  workflow_name: string | null
  workflow_started_at: number | null
}

interface LocalStepRow {
  id: string
  position: number
  description: string
  capture_id: string | null
}

interface LocalAgentNoteRow {
  id: string
  task_id: string
  content: string
  source: string | null
  created_at: number
  sync_status: string
}

/**
 * Get all tasks from local SQLite with their platform names.
 * Uses GROUP_CONCAT to avoid N+1 queries.
 */
export function getLocalTasks(): Array<{
  id: string
  user_id: string
  name: string
  description: string
  first_seen_at: number
  last_seen_at: number
  occurrence_count: number
  platforms: string[]
  confidence: number
  user_verified: boolean
}> {
  const database = getDatabase()

  const rows = database.prepare(`
    SELECT t.id, t.name, t.description, t.confidence, t.user_verified,
           t.occurrence_count, t.first_seen_at, t.last_seen_at,
           GROUP_CONCAT(p.name) as platform_names
    FROM tasks t
    LEFT JOIN task_platforms tp ON tp.task_id = t.id
    LEFT JOIN platforms p ON tp.platform_id = p.id
    GROUP BY t.id
    ORDER BY t.last_seen_at DESC
  `).all() as LocalTaskRow[]

  return rows.map((row) => ({
    id: row.id,
    user_id: '',
    name: row.name,
    description: row.description,
    first_seen_at: row.first_seen_at,
    last_seen_at: row.last_seen_at,
    occurrence_count: row.occurrence_count,
    platforms: row.platform_names ? row.platform_names.split(',') : [],
    confidence: row.confidence,
    user_verified: row.user_verified === 1,
  }))
}

/**
 * Get all platforms from local SQLite.
 */
export function getLocalPlatforms(): Array<{
  id: string
  user_id: string
  name: string
  type: 'app' | 'website' | 'both'
  identifiers: { bundleIds?: string[]; domains?: string[] }
  knowledge: string
  first_seen_at: number
  last_seen_at: number
  workflow_count: number
}> {
  const database = getDatabase()

  const rows = database.prepare(`
    SELECT id, name, type, identifiers, knowledge,
           first_seen_at, last_seen_at, workflow_count
    FROM platforms
    ORDER BY last_seen_at DESC
  `).all() as LocalPlatformRow[]

  return rows.map((row) => {
    let identifiers: { bundleIds?: string[]; domains?: string[] } = {}
    try {
      identifiers = JSON.parse(row.identifiers)
    } catch {
      // ignore invalid JSON
    }

    return {
      id: row.id,
      user_id: '',
      name: row.name,
      type: row.type as 'app' | 'website' | 'both',
      identifiers,
      knowledge: row.knowledge,
      first_seen_at: row.first_seen_at,
      last_seen_at: row.last_seen_at,
      workflow_count: row.workflow_count,
    }
  })
}

/**
 * Get full task detail from local SQLite (task + platforms + executions + steps).
 */
export function getLocalTaskDetail(taskId: string): {
  task: {
    id: string
    name: string
    description: string
    confidence: number
    occurrence_count: number
    user_verified: boolean
    first_seen_at?: string
    last_seen_at?: string
    platforms: Array<{
      id: string
      name: string
      type: string
      identifiers: { bundleIds?: string[]; domains?: string[] }
      knowledge: string
    }>
  }
  agent_notes: Array<{
    id: string
    content: string
    source: string | null
    created_at: string
  }>
  executions: Array<{
    id: string
    workflow_id: string
    workflow_name: string | null
    workflow_started_at: string
    started_at: string
    context: { specificGoal?: string; inputs?: string[]; outcome?: string } | null
    steps: Array<{
      id: string
      position: number
      description: string
      captureId: string | null
    }>
  }>
} | null {
  const database = getDatabase()

  // Get task
  const task = database.prepare(`
    SELECT id, name, description, confidence, occurrence_count, user_verified,
           first_seen_at, last_seen_at
    FROM tasks WHERE id = ?
  `).get(taskId) as LocalTaskDetailRow | undefined
  if (!task) return null

  // Get platforms for this task
  const taskPlatforms = database.prepare(`
    SELECT p.id, p.name, p.type, p.identifiers, p.knowledge
    FROM task_platforms tp
    JOIN platforms p ON tp.platform_id = p.id
    WHERE tp.task_id = ?
  `).all(taskId) as LocalTaskPlatformDetailRow[]

  // Get executions (latest 5)
  const executions = database.prepare(`
    SELECT te.id, te.task_id, te.workflow_id, te.started_at, te.ended_at, te.context,
           w.summary as workflow_name, w.started_at as workflow_started_at
    FROM task_executions te
    LEFT JOIN workflows w ON te.workflow_id = w.id
    WHERE te.task_id = ?
    ORDER BY te.started_at DESC
    LIMIT 5
  `).all(taskId) as LocalExecutionRow[]

  // Get steps for each execution
  const stepsStmt = database.prepare(`
    SELECT s.id, s.position, s.description, s.capture_id
    FROM steps s
    WHERE s.task_execution_id = ?
    ORDER BY s.position ASC
    LIMIT 30
  `)

  const executionResults = executions.map((exec) => {
    const steps = stepsStmt.all(exec.id) as LocalStepRow[]

    let context: { specificGoal?: string; inputs?: string[]; outcome?: string } | null = null
    if (exec.context) {
      try {
        context = JSON.parse(exec.context)
      } catch {
        // ignore invalid JSON
      }
    }

    return {
      id: exec.id,
      workflow_id: exec.workflow_id,
      workflow_name: exec.workflow_name || null,
      workflow_started_at: exec.workflow_started_at
        ? new Date(exec.workflow_started_at).toISOString()
        : new Date(exec.started_at).toISOString(),
      started_at: new Date(exec.started_at).toISOString(),
      context,
      steps: steps.map((step) => ({
        id: step.id,
        position: step.position,
        description: step.description,
        captureId: step.capture_id || null,
      })),
    }
  })

  // Get agent notes for this task
  const agentNotes = getLocalAgentNotes(taskId)

  return {
    task: {
      id: task.id,
      name: task.name,
      description: task.description,
      confidence: task.confidence,
      occurrence_count: task.occurrence_count,
      user_verified: task.user_verified === 1,
      first_seen_at: new Date(task.first_seen_at).toISOString(),
      last_seen_at: new Date(task.last_seen_at).toISOString(),
      platforms: taskPlatforms.map((p) => {
        let identifiers: { bundleIds?: string[]; domains?: string[] } = {}
        try {
          identifiers = JSON.parse(p.identifiers)
        } catch {
          // ignore
        }
        return {
          id: p.id,
          name: p.name,
          type: p.type,
          identifiers,
          knowledge: p.knowledge,
        }
      }),
    },
    agent_notes: agentNotes,
    executions: executionResults,
  }
}

/**
 * Update a task in local SQLite and mark it for sync.
 */
export function updateLocalTask(
  taskId: string,
  updates: { name?: string; description?: string; user_verified?: boolean }
): void {
  const database = getDatabase()

  const setClauses: string[] = []
  const values: unknown[] = []

  if (updates.name !== undefined) {
    setClauses.push('name = ?')
    values.push(updates.name)
  }
  if (updates.description !== undefined) {
    setClauses.push('description = ?')
    values.push(updates.description)
  }
  if (updates.user_verified !== undefined) {
    setClauses.push('user_verified = ?')
    values.push(updates.user_verified ? 1 : 0)
  }

  if (setClauses.length === 0) return

  // Always mark as pending so sync picks up the change
  setClauses.push("sync_status = 'pending'")
  values.push(taskId)

  database.prepare(`UPDATE tasks SET ${setClauses.join(', ')} WHERE id = ?`).run(...values)
}

/**
 * Delete a task from local SQLite.
 * FK cascades handle task_platforms, task_executions, steps, etc.
 */
export function deleteLocalTask(taskId: string): void {
  const database = getDatabase()
  database.prepare('DELETE FROM tasks WHERE id = ?').run(taskId)
}

// ============================================================================
// Agent Note Operations
// ============================================================================

/**
 * Delete an agent note from local SQLite by its ID.
 */
export function deleteLocalAgentNote(noteId: string): void {
  const database = getDatabase()
  database.prepare(`UPDATE agent_notes SET sync_status = 'pending_delete' WHERE id = ?`).run(noteId)
}

/**
 * Upsert an agent note into local SQLite (for sync from cloud).
 */
export function upsertLocalAgentNote(note: {
  id: string
  task_id: string
  content: string
  source: string | null
  created_at: number
  sync_status?: string
}): void {
  const database = getDatabase()
  database.prepare(`
    INSERT OR REPLACE INTO agent_notes (id, task_id, content, source, created_at, sync_status)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    note.id,
    note.task_id,
    note.content,
    note.source,
    note.created_at,
    note.sync_status ?? 'synced'
  )
}

/**
 * Create a user-authored agent note in local SQLite.
 * Returns the created note. Enforces 10-note limit per task.
 */
export function createLocalAgentNote(
  taskId: string,
  content: string
): { id: string; task_id: string; content: string; source: string; created_at: number } {
  const database = getDatabase()

  // Enforce 10-note limit
  const count = database.prepare(
    'SELECT COUNT(*) as cnt FROM agent_notes WHERE task_id = ?'
  ).get(taskId) as { cnt: number } | undefined
  if (count && count.cnt >= 10) {
    throw new Error('NOTE_LIMIT_REACHED')
  }

  const id = randomUUID()
  const createdAt = Date.now()
  database.prepare(`
    INSERT INTO agent_notes (id, task_id, content, source, created_at, sync_status)
    VALUES (?, ?, ?, 'user', ?, 'pending')
  `).run(id, taskId, content, createdAt)

  return { id, task_id: taskId, content, source: 'user', created_at: createdAt }
}

/**
 * Get agent notes for a task from local SQLite.
 */
export function getLocalAgentNotes(taskId: string): Array<{
  id: string
  content: string
  source: string | null
  created_at: string
}> {
  const database = getDatabase()
  const rows = database.prepare(`
    SELECT id, content, source, created_at
    FROM agent_notes
    WHERE task_id = ? AND sync_status != 'pending_delete'
    ORDER BY created_at DESC
    LIMIT 10
  `).all(taskId) as LocalAgentNoteRow[]

  return rows.map((row) => ({
    id: row.id,
    content: row.content,
    source: row.source,
    created_at: new Date(row.created_at).toISOString(),
  }))
}

/**
 * Get all agent notes with sync_status = 'pending' (for upload to cloud).
 */
export function getPendingAgentNotes(): Array<{
  id: string
  task_id: string
  content: string
  source: string | null
}> {
  const database = getDatabase()
  return database.prepare(`
    SELECT id, task_id, content, source
    FROM agent_notes
    WHERE sync_status = 'pending'
    ORDER BY created_at ASC
  `).all() as Array<{ id: string; task_id: string; content: string; source: string | null }>
}

/**
 * Mark an agent note as synced to cloud.
 */
export function markAgentNoteSynced(noteId: string): void {
  const database = getDatabase()
  database.prepare(`UPDATE agent_notes SET sync_status = 'synced' WHERE id = ?`).run(noteId)
}

/**
 * Get all agent notes pending deletion (for cloud delete propagation).
 */
export function getPendingDeleteAgentNotes(): Array<{ id: string; task_id: string }> {
  const database = getDatabase()
  return database.prepare(`
    SELECT id, task_id FROM agent_notes WHERE sync_status = 'pending_delete'
  `).all() as Array<{ id: string; task_id: string }>
}

/**
 * Hard-delete an agent note row after cloud deletion succeeds.
 */
export function hardDeleteAgentNote(noteId: string): void {
  const database = getDatabase()
  database.prepare('DELETE FROM agent_notes WHERE id = ?').run(noteId)
}

// ============================================================================
// Question Operations
// ============================================================================

export function createQuestion(input: LocalQuestionInput): LocalQuestion {
  const database = getDatabase()
  const stmt = database.prepare(`
    INSERT INTO questions (id, user_id, workflow_id, analysis_id, capture_id, question_text, suggested_answers, status, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)
  stmt.run(
    input.id,
    input.user_id ?? '',
    input.workflow_id,
    input.analysis_id ?? null,
    input.capture_id ?? null,
    encryptField(input.question_text),
    input.suggested_answers ? JSON.stringify(input.suggested_answers) : null,
    input.status ?? 'pending',
    input.expires_at ?? null,
    input.created_at ?? Date.now()
  )
  return getQuestion(input.id)!
}

export function getQuestion(id: string): LocalQuestion | null {
  const database = getDatabase()
  const stmt = database.prepare('SELECT * FROM questions WHERE id = ?')
  return decryptQuestionRow(stmt.get(id) as LocalQuestion | undefined)
}

export function getQuestionForUser(id: string, userId: string): LocalQuestion | null {
  const database = getDatabase()
  const stmt = database.prepare('SELECT * FROM questions WHERE id = ? AND user_id = ?')
  return decryptQuestionRow(stmt.get(id, userId) as LocalQuestion | undefined)
}

export function getPendingQuestions(): LocalQuestion[] {
  const database = getDatabase()
  const now = Date.now()
  const stmt = database.prepare(
    "SELECT * FROM questions WHERE status = 'pending' AND (snoozed_until IS NULL OR snoozed_until <= ?) ORDER BY created_at ASC"
  )
  return decryptQuestionRows(stmt.all(now) as LocalQuestion[])
}

export function getPendingQuestionsForUser(userId: string): LocalQuestion[] {
  const database = getDatabase()
  const now = Date.now()
  const stmt = database.prepare(
    "SELECT * FROM questions WHERE user_id = ? AND status = 'pending' AND (snoozed_until IS NULL OR snoozed_until <= ?) ORDER BY created_at ASC"
  )
  return decryptQuestionRows(stmt.all(userId, now) as LocalQuestion[])
}

export function getQuestionsForWorkflow(workflowId: string): LocalQuestion[] {
  const database = getDatabase()
  const stmt = database.prepare(
    'SELECT * FROM questions WHERE workflow_id = ? ORDER BY created_at ASC'
  )
  return decryptQuestionRows(stmt.all(workflowId) as LocalQuestion[])
}

export function answerQuestion(id: string, answer: string): LocalQuestion | null {
  const database = getDatabase()
  const stmt = database.prepare(`
    UPDATE questions SET answer = ?, answered_at = ?, status = 'answered' WHERE id = ?
  `)
  stmt.run(encryptField(answer), Date.now(), id)
  return getQuestion(id)
}

export function answerPendingQuestionForUser(
  id: string,
  userId: string,
  answer: string
): LocalQuestion | null {
  const database = getDatabase()
  const now = Date.now()
  const stmt = database.prepare(`
    UPDATE questions
    SET answer = ?, answered_at = ?, status = 'answered'
    WHERE id = ? AND user_id = ? AND status = 'pending'
  `)
  const result = stmt.run(encryptField(answer), now, id, userId)
  if (result.changes === 0) {
    return null
  }
  return getQuestionForUser(id, userId)
}

export function dismissQuestion(id: string): LocalQuestion | null {
  const database = getDatabase()
  const stmt = database.prepare("UPDATE questions SET status = 'dismissed' WHERE id = ?")
  stmt.run(id)
  return getQuestion(id)
}

export function dismissPendingQuestionForUser(id: string, userId: string): LocalQuestion | null {
  const database = getDatabase()
  const stmt = database.prepare(
    "UPDATE questions SET status = 'dismissed' WHERE id = ? AND user_id = ? AND status = 'pending'"
  )
  const result = stmt.run(id, userId)
  if (result.changes === 0) {
    return null
  }
  return getQuestionForUser(id, userId)
}

export function snoozePendingQuestionForUser(
  id: string,
  userId: string,
  snoozedUntil: number
): LocalQuestion | null {
  const database = getDatabase()
  const stmt = database.prepare(
    "UPDATE questions SET snoozed_until = ?, status = 'pending' WHERE id = ? AND user_id = ? AND status = 'pending'"
  )
  const result = stmt.run(snoozedUntil, id, userId)
  if (result.changes === 0) {
    return null
  }
  return getQuestionForUser(id, userId)
}

export function getQuestionStatsForUser(userId: string): {
  total: number
  pending: number
  answered: number
  expired: number
  dismissed: number
  answeredToday: number
  askedToday: number
} {
  const database = getDatabase()
  const now = Date.now()
  const todayStart = new Date()
  todayStart.setHours(0, 0, 0, 0)
  const todayMs = todayStart.getTime()

  const total = (
    database
      .prepare('SELECT COUNT(*) as count FROM questions WHERE user_id = ?')
      .get(userId) as { count: number }
  ).count
  const pending = (
    database
      .prepare(
        "SELECT COUNT(*) as count FROM questions WHERE user_id = ? AND status = 'pending' AND (snoozed_until IS NULL OR snoozed_until <= ?)"
      )
      .get(userId, now) as { count: number }
  ).count
  const answered = (
    database
      .prepare("SELECT COUNT(*) as count FROM questions WHERE user_id = ? AND status = 'answered'")
      .get(userId) as { count: number }
  ).count
  const expired = (
    database
      .prepare("SELECT COUNT(*) as count FROM questions WHERE user_id = ? AND status = 'expired'")
      .get(userId) as { count: number }
  ).count
  const dismissed = (
    database
      .prepare("SELECT COUNT(*) as count FROM questions WHERE user_id = ? AND status = 'dismissed'")
      .get(userId) as { count: number }
  ).count
  const answeredToday = (
    database
      .prepare(
        "SELECT COUNT(*) as count FROM questions WHERE user_id = ? AND status = 'answered' AND answered_at >= ?"
      )
      .get(userId, todayMs) as { count: number }
  ).count
  const askedToday = (
    database
      .prepare('SELECT COUNT(*) as count FROM questions WHERE user_id = ? AND created_at >= ?')
      .get(userId, todayMs) as { count: number }
  ).count

  return { total, pending, answered, expired, dismissed, answeredToday, askedToday }
}

// ============================================================================
// Capture-Workflow Operations
// ============================================================================

export function getCapturesForWorkflow(workflowId: string): LocalCapture[] {
  const database = getDatabase()
  const stmt = database.prepare(`
    SELECT captures.*, task_sessions.name AS task_session_name
    FROM captures
    LEFT JOIN task_sessions ON captures.task_session_id = task_sessions.id
    WHERE captures.workflow_id = ?
    ORDER BY captures.position ASC
  `)
  return decryptCaptureRows(stmt.all(workflowId) as LocalCapture[])
}

// ============================================================================
// Workflow Detail Operations (Prompt B data)
// ============================================================================

interface LocalTask {
  id: string
  name: string
  description: string
  confidence: number
  user_verified: number
  occurrence_count: number
  first_seen_at: number
  last_seen_at: number
}

interface LocalTaskExecution {
  id: string
  task_id: string
  workflow_id: string
  start_position: number
  end_position: number
  started_at: number
  ended_at: number
  context: string | null
}

interface LocalStep {
  id: string
  task_execution_id: string
  capture_id: string | null
  position: number
  description: string
}

interface LocalPlatform {
  id: string
  name: string
  type: string
  identifiers: string
  knowledge: string
  first_seen_at: number
  last_seen_at: number
  workflow_count: number
}

/**
 * Get the full detail for a workflow including tasks, executions, steps, platforms,
 * analyses, and questions. Returns everything needed for the Overview tab.
 */
export function getWorkflowDetail(workflowId: string): {
  workflow: {
    id: string
    name: string
    status: WorkflowStatus
    started_at: number
    ended_at: number | null
    capture_count: number
    analysis_count: number
    ai_summary: string | null
  } | null
  tasks: Array<{
    id: string
    name: string
    description: string
    confidence: number
    occurrenceCount: number
    userVerified: boolean
    context: { specificGoal?: string; inputs?: string[]; outcome?: string } | null
    steps: Array<{ id: string; position: number; description: string; captureId: string | null }>
    platforms: Array<{ id: string; name: string; type: string; identifiers: Record<string, unknown>; knowledge: string }>
  }>
  platforms: Array<{ id: string; name: string; type: string; identifiers: Record<string, unknown>; knowledge: string; workflowCount: number }>
  analyses: LocalAnalysis[]
  questions: LocalQuestion[]
} {
  const database = getDatabase()
  const workflow = database.prepare(`
    SELECT
      w.id,
      COALESCE(ts.name, 'Workflow ' || strftime('%H:%M', w.started_at / 1000, 'unixepoch')) as name,
      w.status,
      w.started_at,
      w.ended_at,
      w.capture_count,
      w.analysis_count,
      w.summary as ai_summary
    FROM workflows w
    LEFT JOIN task_sessions ts ON ts.id = w.id
    WHERE w.id = ?
    LIMIT 1
  `).get(workflowId) as {
    id: string
    name: string
    status: WorkflowStatus
    started_at: number
    ended_at: number | null
    capture_count: number
    analysis_count: number
    ai_summary: string | null
  } | undefined

  // Decrypt the encrypted summary field
  if (workflow) {
    workflow.ai_summary = decryptField(workflow.ai_summary)
  }

  // Check if Prompt B tables exist
  const tableCheck = database.prepare(
    "SELECT name FROM sqlite_master WHERE type='table' AND name='task_executions'"
  ).get()
  if (!tableCheck) {
    return {
      workflow: workflow ?? null,
      tasks: [],
      platforms: [],
      analyses: getAnalysesForWorkflow(workflowId),
      questions: getQuestionsForWorkflow(workflowId),
    }
  }

  // Get task executions for this workflow
  const executions = database.prepare(
    'SELECT * FROM task_executions WHERE workflow_id = ? ORDER BY start_position ASC'
  ).all(workflowId) as LocalTaskExecution[]

  // Build tasks with their execution data
  const tasks = executions.map((execution) => {
    // Get the task record
    const task = database.prepare('SELECT * FROM tasks WHERE id = ?').get(execution.task_id) as LocalTask | undefined

    if (!task) {
      return null
    }

    // Parse context JSON
    let context: { specificGoal?: string; inputs?: string[]; outcome?: string } | null = null
    if (execution.context) {
      try {
        const parsed = JSON.parse(execution.context)
        context = {
          specificGoal: parsed.specificGoal || parsed.specific_goal,
          inputs: parsed.inputs,
          outcome: parsed.outcome,
        }
      } catch { /* ignore parse errors */ }
    }

    // Get steps for this execution
    const steps = database.prepare(
      'SELECT * FROM steps WHERE task_execution_id = ? ORDER BY position ASC'
    ).all(execution.id) as LocalStep[]

    // Get platforms linked to this execution
    const platformRows = database.prepare(`
      SELECT p.* FROM platforms p
      INNER JOIN task_execution_platforms tep ON p.id = tep.platform_id
      WHERE tep.task_execution_id = ?
    `).all(execution.id) as LocalPlatform[]

    const platforms = platformRows.map((p) => ({
      id: p.id,
      name: p.name,
      type: p.type,
      identifiers: safeJsonParse(p.identifiers),
      knowledge: p.knowledge,
    }))

    return {
      id: task.id,
      name: task.name,
      description: task.description,
      confidence: task.confidence,
      occurrenceCount: task.occurrence_count,
      userVerified: task.user_verified === 1,
      context,
      steps: steps.map((s) => ({
        id: s.id,
        position: s.position,
        description: s.description,
        captureId: s.capture_id,
      })),
      platforms,
    }
  }).filter((t): t is NonNullable<typeof t> => t !== null)

  // Deduplicate tasks that appear in multiple executions
  const deduplicatedTasks = Array.from(
    tasks.reduce((map, task) => {
      const existing = map.get(task.id)
      if (existing) {
        existing.steps.push(...task.steps)
        const platformIds = new Set(existing.platforms.map(p => p.id))
        for (const p of task.platforms) {
          if (!platformIds.has(p.id)) {
            existing.platforms.push(p)
          }
        }
      } else {
        map.set(task.id, { ...task, steps: [...task.steps], platforms: [...task.platforms] })
      }
      return map
    }, new Map<string, (typeof tasks)[0]>())
    .values()
  )

  // Get all platforms linked to this workflow via task_execution_platforms
  const allPlatforms = database.prepare(`
    SELECT DISTINCT p.* FROM platforms p
    INNER JOIN task_execution_platforms tep ON p.id = tep.platform_id
    INNER JOIN task_executions te ON tep.task_execution_id = te.id
    WHERE te.workflow_id = ?
  `).all(workflowId) as LocalPlatform[]

  const platforms = allPlatforms.map((p) => ({
    id: p.id,
    name: p.name,
    type: p.type,
    identifiers: safeJsonParse(p.identifiers),
    knowledge: p.knowledge,
    workflowCount: p.workflow_count,
  }))

  return {
    workflow: workflow ?? null,
    tasks: deduplicatedTasks,
    platforms,
    analyses: getAnalysesForWorkflow(workflowId),
    questions: getQuestionsForWorkflow(workflowId),
  }
}

function safeJsonParse(str: string): Record<string, unknown> {
  try {
    return JSON.parse(str)
  } catch {
    return {}
  }
}

// ============================================================================
// Sync Queue Operations
// ============================================================================

export function addToSyncQueue(captureId: string, priority: QueuePriority = 'standard'): void {
  const database = getDatabase()
  const stmt = database.prepare(`
    INSERT OR REPLACE INTO sync_queue (capture_id, priority, created_at)
    VALUES (?, ?, ?)
  `)
  stmt.run(captureId, priority, Date.now())
}

export function removeFromSyncQueue(captureId: string): void {
  const database = getDatabase()
  const stmt = database.prepare('DELETE FROM sync_queue WHERE capture_id = ?')
  stmt.run(captureId)
}

export function getNextSyncBatch(
  batchSize: number = 10
): { items: SyncQueueItem[]; captures: LocalCapture[] } {
  const database = getDatabase()

  // Get items prioritized by: immediate > standard > background, then by created_at
  const priorityOrder = `
    CASE priority
      WHEN 'immediate' THEN 1
      WHEN 'standard' THEN 2
      WHEN 'background' THEN 3
      ELSE 4
    END
  `

  const stmt = database.prepare(`
    SELECT sq.*, c.*
    FROM sync_queue sq
    JOIN captures c ON sq.capture_id = c.id
    WHERE c.sync_status = 'pending'
    ORDER BY ${priorityOrder}, sq.created_at ASC
    LIMIT ?
  `)

  const rows = stmt.all(batchSize) as (SyncQueueItem & LocalCapture)[]

  const items: SyncQueueItem[] = rows.map((row) => ({
    id: row.id,
    capture_id: row.capture_id,
    priority: row.priority as QueuePriority,
    created_at: row.created_at
  }))

  const captures: LocalCapture[] = rows.map((row) => ({
    id: row.capture_id,
    timestamp: row.timestamp,
    screenshot_path: row.screenshot_path,
    active_app: decryptField(row.active_app),
    active_url: decryptField(row.active_url),
    trigger_type: row.trigger_type,
    mouse_position: row.mouse_position,
    created_at: row.created_at,
    sync_status: row.sync_status as SyncStatus,
    sync_attempts: row.sync_attempts,
    last_sync_attempt: row.last_sync_attempt,
    task_session_id: row.task_session_id ?? null,
    workflow_id: row.workflow_id ?? null,
    position: row.position ?? null
  }))

  return { items, captures }
}

export function getSyncQueueCount(): number {
  const database = getDatabase()
  const stmt = database.prepare('SELECT COUNT(*) as count FROM sync_queue')
  const row = stmt.get() as { count: number }
  return row.count
}

export function markBatchAsPending(captureIds: string[]): void {
  const database = getDatabase()
  const stmt = database.prepare('UPDATE captures SET sync_status = ? WHERE id = ?')

  const transaction = database.transaction((ids: string[]) => {
    for (const id of ids) {
      stmt.run('pending', id)
    }
  })

  transaction(captureIds)
}

export function markBatchAsSyncing(captureIds: string[]): void {
  const database = getDatabase()
  const stmt = database.prepare('UPDATE captures SET sync_status = ? WHERE id = ?')

  const transaction = database.transaction((ids: string[]) => {
    for (const id of ids) {
      stmt.run('syncing', id)
    }
  })

  transaction(captureIds)
}

export function markBatchAsSynced(captureIds: string[]): void {
  const database = getDatabase()

  const updateCapture = database.prepare(
    'UPDATE captures SET sync_status = ? WHERE id = ?'
  )
  const removeFromQueue = database.prepare('DELETE FROM sync_queue WHERE capture_id = ?')

  const transaction = database.transaction((ids: string[]) => {
    for (const id of ids) {
      updateCapture.run('synced', id)
      removeFromQueue.run(id)
    }
  })

  transaction(captureIds)
}

export function markBatchAsFailed(captureIds: string[]): void {
  const database = getDatabase()
  const stmt = database.prepare(`
    UPDATE captures
    SET sync_status = ?, sync_attempts = sync_attempts + 1, last_sync_attempt = ?
    WHERE id = ?
  `)

  const now = Date.now()
  const transaction = database.transaction((ids: string[]) => {
    for (const id of ids) {
      stmt.run('failed', now, id)
    }
  })

  transaction(captureIds)
}

export function requeueFailedCaptures(maxAttempts: number = 3): number {
  const database = getDatabase()

  // Reset status to pending for failed captures that haven't exceeded max attempts
  const stmt = database.prepare(`
    UPDATE captures
    SET sync_status = 'pending'
    WHERE sync_status = 'failed' AND sync_attempts < ?
  `)

  const result = stmt.run(maxAttempts)
  return result.changes
}

export function requeueInFlightCaptures(): number {
  const database = getDatabase()

  // Recover captures left in "syncing" after app restart/crash.
  const stmt = database.prepare(`
    UPDATE captures
    SET sync_status = 'pending'
    WHERE sync_status = 'syncing'
  `)

  const result = stmt.run()
  return result.changes
}

// ============================================================================
// Database Backup
// ============================================================================

export function backupDatabase(): boolean {
  try {
    const database = getDatabase()
    const backupPath = getBackupPath()

    // Use SQLite's backup API via better-sqlite3
    database.backup(backupPath).then(() => {
      log.info({ backupPath }, 'database backup completed')
      updateLocalSettings({ last_backup_at: Date.now() })
    })

    return true
  } catch (error) {
    log.error({ err: error }, 'database backup failed')
    return false
  }
}

export function shouldBackup(): boolean {
  const settings = getLocalSettings()
  const lastBackup = settings.last_backup_at

  if (!lastBackup) {
    return true
  }

  const hoursSinceBackup = (Date.now() - lastBackup) / (1000 * 60 * 60)
  return hoursSinceBackup >= settings.backup_interval_hours
}

// ============================================================================
// Utility Functions
// ============================================================================

export function getAppDataPathExport(): string {
  return getAppDataPath()
}

export function getDatabasePathExport(): string {
  return getDatabasePath()
}
