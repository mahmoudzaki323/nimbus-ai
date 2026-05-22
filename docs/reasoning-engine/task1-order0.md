# Task 1: Prisma Schema Migration

## Order
0

## Dependencies
None

## Description

Rewrite `prisma/schema.prisma` to implement the new data model. This is the foundational database schema that all backend endpoints, sync logic, and MCP API depend on.

### What to create (new models):

1. **Workflow** — Recording session container (replaces Sequence)
   - Fields: `id`, `userId`, `status` (recording|processing|completed|error), `startedAt`, `endedAt`, `captureCount`, `analysisCount`, `totalTokensUsed`, `summary`, `errorMessage`
   - Relations: `user`, `captures[]`, `analyses[]`, `taskExecutions[]`, `questions[]`, `apiUsages[]`
   - Indexes: `[userId, startedAt DESC]`, `[userId, status]`

2. **Analysis** — Single Prompt A response
   - Fields: `id`, `workflowId`, `captureId`, `position`, `rawResponse`, `understanding`, `confidence` (Float), `understandingChanged` (Boolean), `inputContext` (Json), `latencyMs`, `tokensUsed` (Json)
   - Relations: `workflow`, `capture`, `questions[]`
   - Indexes: `[workflowId, position]`, `[captureId]`

3. **Platform** — App/website knowledge accumulator
   - Fields: `id`, `userId`, `name`, `type` (app|website|both), `identifiers` (Json: {bundleIds, domains}), `knowledge` (String, default ""), `firstSeenAt`, `lastSeenAt`, `workflowCount`
   - Relations: `user`, `taskPlatforms[]`, `executionPlatforms[]`
   - Unique constraint: `[userId, name]`

4. **TaskExecution** — One instance of performing a Task in a Workflow
   - Fields: `id`, `taskId`, `workflowId`, `userId`, `startPosition`, `endPosition`, `startedAt`, `endedAt`, `context` (Json: {specificGoal, inputs, outcome, notes})
   - Relations: `task`, `workflow`, `user`, `steps[]`, `executionPlatforms[]`
   - Indexes: `[taskId, startedAt DESC]`, `[workflowId]`, `[userId]`

5. **Step** — Single action within a TaskExecution (replaces SequenceStep)
   - Fields: `id`, `taskExecutionId`, `captureId`, `position`, `description` (free-form AI narrative)
   - Relations: `taskExecution`, `capture`
   - Indexes: `[taskExecutionId, position]`, `[captureId]`

6. **TaskPlatform** — Join table (Task <-> Platform, many-to-many)
   - Composite PK: `[taskId, platformId]`

7. **TaskExecutionPlatform** — Join table (TaskExecution <-> Platform)
   - Composite PK: `[taskExecutionId, platformId]`

### What to modify (existing models):

1. **Capture** — Clean up
   - Add: `workflowId` (String), `position` (Int)
   - Add relation: `workflow` (Workflow), `analyses[]` (Analysis), `stepReferences[]` (Step)
   - Remove: `ocrText`, `uiElements`, `screenState`, `appCategory`, `processedAt`, `taskId`, `sequenceId`, `positionInSequence`
   - Keep: `id`, `userId`, `timestamp` (BigInt), `screenshotUrl`, `screenshotHash`, `activeApp`, `activeUrl`, `triggerType`, `mousePosition`, `keyboardModifiers`, `screenDimensions`, `createdAt`
   - Indexes: `[userId, timestamp DESC]`, `[workflowId, position]`, `[screenshotHash]`

2. **Task** — Rework
   - Keep: `id`, `userId`, `name`, `confidence`, `userVerified`, `parentTaskId`, self-referential subtask relations
   - Add: `description` (String, default ""), `occurrenceCount` (Int), `firstSeenAt`, `lastSeenAt`
   - Add relations: `executions[]` (TaskExecution), `taskPlatforms[]` (TaskPlatform)
   - Remove: `intent`, `prerequisites`, `outcomes`, `appContexts`, `urlPatterns`, `isReusablePattern`, `firstOccurrence`, `lastOccurrence`
   - Indexes: `[userId, lastSeenAt DESC]`, `[userId, name]`, `[parentTaskId]`

3. **Question** — Modify links
   - Add: `workflowId` (String), `analysisId` (String, optional)
   - Add relations: `workflow` (Workflow), `analysis` (Analysis, optional)
   - Remove: `captureId`, `questionType`
   - Keep: `id`, `userId`, `questionText`, `suggestedAnswers`, `status`, `answer`, `answeredAt`, `expiresAt`, `createdAt`
   - Indexes: `[userId, status]`, `[workflowId]`, `[analysisId]`

4. **ApiUsage** — Modify references
   - Change: `sequenceId` → `workflowId` (String, optional)
   - Add: `source` (String, default "desktop")
   - Add relation: `workflow` (Workflow, optional)
   - Update `operation` values to: "prompt_a" | "prompt_b" | "platform_update"

5. **User** — Add new relations
   - Add: `workflows[]`, `platforms[]`, `taskExecutions[]`

### What to remove (entire models):

1. **Sequence** — Replaced by Workflow
2. **SequenceStep** — Replaced by Step

### Migration strategy:

Use a two-phase migration approach as described in spec Section 14.1:
- Phase 1 migration: Create all new models, add new fields to existing models (nullable initially for `workflowId` on Capture/Question), keep old models alive
- Phase 2 migration (later, after old data discarded): Drop Sequence, SequenceStep, and removed columns from Capture

For this task, implement Phase 1 only. Leave Sequence and SequenceStep in the schema but mark them with comments as deprecated.

## Acceptance Criteria

- [ ] `prisma/schema.prisma` contains all 7 new models with correct fields, types, relations, and indexes
- [ ] Existing models (Capture, Task, Question, ApiUsage, User) are modified as specified
- [ ] Sequence and SequenceStep are marked as deprecated (not yet removed)
- [ ] `npm run db:generate` succeeds (Prisma client generates without errors)
- [ ] `npm run db:migrate` creates a valid migration file
- [ ] All relations (foreign keys, many-to-many joins) are correctly defined with cascade deletes where specified

## Technical Notes

- The full Prisma schema details are in spec Section 7.1
- `workflowId` on Capture and Question should be nullable initially (`String?`) since existing data won't have it — Phase 2 will make it required
- Use `@default(uuid())` for all id fields
- Use `@default(now())` for createdAt, `@updatedAt` for updatedAt
- Platform has a unique constraint on `[userId, name]` — prevents duplicate platforms per user
- Task keeps its self-referential `parentTaskId` relation (subtask hierarchy unchanged)
- Refer to the existing `prisma/schema.prisma` for current field names and types before modifying

## Execution Log

### Phase 1 Migration Completed

**New models created (7):**
1. **Workflow** — Recording session container with status, capture/analysis counts, token usage, summary
2. **Analysis** — Prompt A response with rawResponse, understanding, confidence, inputContext, latencyMs, tokensUsed
3. **Platform** — App/website knowledge accumulator with name, type, identifiers, knowledge text, unique constraint on [userId, name]
4. **TaskExecution** — Instance of performing a Task in a Workflow with start/end positions, context JSON
5. **Step** — Single action within a TaskExecution with free-form description narrative
6. **TaskPlatform** — Join table (Task <-> Platform) with composite PK [taskId, platformId]
7. **TaskExecutionPlatform** — Join table (TaskExecution <-> Platform) with composite PK [taskExecutionId, platformId]

**Existing models modified:**
- **User** — Added relations: workflows[], platforms[], taskExecutions[], apiUsages[]
- **Capture** — Added workflowId (nullable), position (nullable), workflow relation, analyses[], stepReferences[]. Deprecated fields (ocrText, uiElements, screenState, appCategory, processedAt, sequenceId, taskId, positionInSequence) kept with DEPRECATED comments. New index on [workflowId, position].
- **Task** — Added firstSeenAt, lastSeenAt, description (required, default ""), confidence (required, default 0.0). Added executions[], taskPlatforms[] relations. Deprecated fields (intent, prerequisites, outcomes, appContexts, urlPatterns, isReusablePattern, firstOccurrence, lastOccurrence) kept with DEPRECATED comments. Renamed relation from "TaskHierarchy" to "TaskSubtasks". New index on [userId, lastSeenAt DESC].
- **Question** — Added workflowId (nullable), analysisId (nullable), workflow and analysis relations. Made captureId and questionType nullable (deprecated). New indexes on [workflowId] and [analysisId].
- **ApiUsage** — Added workflowId (nullable), source (default "desktop"), workflow relation, user relation. Changed costCents from Int to Float. Added defaults for service ("grok") and model ("grok-4-1-fast"). Kept sequenceId as deprecated. New index on [workflowId].

**Deprecated models (kept for Phase 1):**
- **Sequence** — Marked with DEPRECATED comments, "DO NOT use in new code"
- **SequenceStep** — Marked with DEPRECATED comments, "DO NOT use in new code"

**Cascade deletes configured on:**
- All new models cascade delete from parent (User, Workflow, Task, TaskExecution, Platform, Capture)
- Question.analysis uses SetNull (not Cascade) since analysis deletion shouldn't delete questions
- ApiUsage.workflow uses SetNull (not Cascade)

**Migration file:** `prisma/migrations/20260206045759_reasoning_engine_phase1/migration.sql`

**Verification:**
- `npm run db:generate` — Prisma client generated successfully (v7.3.0)
- `npm run db:migrate` — Migration applied successfully to PostgreSQL database

## Status
- [x] Todo
- [x] In Progress
- [x] Complete
