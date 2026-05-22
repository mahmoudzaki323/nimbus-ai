# Task 2: Local SQLite Schema Changes

## Order
0

## Dependencies
None

## Description

Update the local Better-SQLite3 database schema in `src/main/storage/database.ts` to support workflows, analyses, and questions locally. This is the local storage foundation that the session manager and AI service write to before syncing to the cloud.

### New tables to create:

1. **`workflows`** table
   ```sql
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
     created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now') * 1000)
   );
   ```
   Indexes: `status`, `sync_status`

2. **`analyses`** table
   ```sql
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
   ```
   Indexes: `[workflow_id, position]`, `sync_status`

3. **`questions`** table
   ```sql
   CREATE TABLE IF NOT EXISTS questions (
     id TEXT PRIMARY KEY,
     workflow_id TEXT NOT NULL,
     analysis_id TEXT,
     question_text TEXT NOT NULL,
     suggested_answers TEXT,
     status TEXT NOT NULL DEFAULT 'pending',
     answer TEXT,
     answered_at INTEGER,
     expires_at INTEGER,
     created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now') * 1000),
     FOREIGN KEY (workflow_id) REFERENCES workflows(id),
     FOREIGN KEY (analysis_id) REFERENCES analyses(id)
   );
   ```
   Indexes: `status`, `workflow_id`

### Modify existing `captures` table:

- Add `workflow_id TEXT REFERENCES workflows(id)` column
- Add `position INTEGER` column
- The old `task_session_id` column can remain for now (SQLite column drops are complex) but should be ignored in new code

### CRUD operations to add:

Add methods to the Database class for:

**Workflows:**
- `createWorkflow(workflow)` — insert new workflow
- `getWorkflow(id)` — get by ID
- `updateWorkflow(id, updates)` — update status, ended_at, summary, etc.
- `getActiveWorkflow()` — get workflow with status "recording"
- `getWorkflowsForSync()` — get workflows where sync_status = 'pending'
- `markWorkflowSynced(id)` — set sync_status = 'synced'

**Analyses:**
- `createAnalysis(analysis)` — insert new analysis
- `getAnalysesForWorkflow(workflowId)` — get all analyses ordered by position
- `getAnalysesForSync()` — get analyses where sync_status = 'pending'
- `markAnalysisSynced(id)` — set sync_status = 'synced'

**Questions:**
- `createQuestion(question)` — insert new question
- `getQuestion(id)` — get by ID
- `getPendingQuestions()` — get questions where status = 'pending'
- `getQuestionsForWorkflow(workflowId)` — get all questions for a workflow
- `answerQuestion(id, answer)` — set answer, answeredAt, status = 'answered'
- `dismissQuestion(id)` — set status = 'dismissed'

**Captures (modified):**
- Update `saveCapture` to include `workflow_id` and `position`
- Add `getCapturesForWorkflow(workflowId)` — get captures ordered by position

### Storage service updates:

Update `src/main/storage/service.ts` to expose the new database operations through the higher-level service API.

## Acceptance Criteria

- [ ] All 3 new tables created with correct schema and indexes in the `initializeDatabase()` method
- [ ] `captures` table has `workflow_id` and `position` columns added via ALTER TABLE
- [ ] All CRUD methods listed above are implemented on the Database class
- [ ] `StorageService` exposes the new operations
- [ ] Existing capture save/get operations still work (backwards compatible)
- [ ] WAL mode and foreign keys remain enabled
- [ ] `input_context` and `tokens_used` columns store JSON as TEXT (SQLite doesn't have a JSON type)
- [ ] `suggested_answers` column stores JSON array as TEXT

## Technical Notes

- Current database file: `src/main/storage/database.ts`
- Database path: `~/Library/Application Support/nimbus/nimbus.db`
- The database uses WAL mode and foreign keys are enforced
- SQLite stores booleans as integers (0/1) — `understanding_changed` uses INTEGER
- Use the same prepared statement pattern as existing operations
- The `sync_status` column on workflows and analyses follows the same pattern as captures: `pending` → `syncing` → `synced` → `failed`
- The `task_sessions` table currently exists — leave it in place for now, it will be cleaned up in a later task
- Refer to spec Section 7.2 for complete SQL DDL

## Execution Log

### Changes Made

**`src/main/storage/types.ts`**:
- Added `WorkflowStatus` type (`'recording' | 'processing' | 'completed' | 'error'`)
- Added `LocalWorkflow` interface (matches the `workflows` table schema)
- Added `LocalWorkflowInput` interface (for creating workflows)
- Added `WorkflowUpdate` interface (for partial updates)
- Added `LocalAnalysis` interface (matches the `analyses` table schema, with JSON fields as strings)
- Added `LocalAnalysisInput` interface (with typed `input_context` and `tokens_used` objects, `understanding_changed` as boolean)
- Added `QuestionStatus` type (`'pending' | 'answered' | 'expired' | 'dismissed'`)
- Added `LocalQuestion` interface (matches the `questions` table schema)
- Added `LocalQuestionInput` interface (with `suggested_answers` as typed array)
- Added `workflow_id` and `position` fields to `LocalCapture` and `LocalCaptureInput`

**`src/main/storage/database.ts`**:
- Added imports for all new types
- Added `ensureWorkflowSchema()` function called during `initDatabase()` that:
  - Creates `workflows` table with indexes on `status` and `sync_status`
  - Creates `analyses` table with indexes on `[workflow_id, position]` and `sync_status`
  - Creates `questions` table with indexes on `status` and `workflow_id`
  - Adds `workflow_id` and `position` columns to `captures` via ALTER TABLE (with existence checks)
  - Creates composite index on `captures(workflow_id, position)`
- Added Workflow CRUD: `createWorkflow`, `getWorkflow`, `updateWorkflow`, `getActiveWorkflow`, `getWorkflowsForSync`, `markWorkflowSynced`
- Added Analysis CRUD: `createAnalysis`, `getAnalysis` (private), `getAnalysesForWorkflow`, `getAnalysesForSync`, `markAnalysisSynced`
- Added Question CRUD: `createQuestion`, `getQuestion`, `getPendingQuestions`, `getQuestionsForWorkflow`, `answerQuestion`, `dismissQuestion`
- Added `getCapturesForWorkflow(workflowId)` for workflow-scoped capture queries
- Updated `saveCapture` to include `workflow_id` and `position` in the INSERT statement

**`src/main/storage/service.ts`**:
- Added imports for all new types
- Added pass-through methods for all workflow operations
- Added pass-through methods for all analysis operations
- Added pass-through methods for all question operations
- Added `getCapturesForWorkflow` pass-through

**`docs/SYSTEM-OVERVIEW.md`**:
- Updated Local Storage section to document workflows, analyses, and questions tables

### Notes
- All new tables use `CREATE TABLE IF NOT EXISTS` and `CREATE INDEX IF NOT EXISTS` for idempotent initialization
- ALTER TABLE columns check for existence before adding (safe for existing databases)
- Foreign keys are enforced (WAL mode and `PRAGMA foreign_keys = ON` already set)
- `input_context` and `tokens_used` stored as JSON TEXT (SQLite has no native JSON type)
- `suggested_answers` stored as JSON array TEXT
- `understanding_changed` stored as INTEGER (0/1) per SQLite boolean convention
- `task_sessions` table left in place as spec requires — will be cleaned up in a later task
- All TypeScript compiles cleanly (no new errors introduced)

## Status
- [x] Complete
