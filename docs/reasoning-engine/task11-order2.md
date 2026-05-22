# Task 11: MCP API Redesign

## Order
2

## Dependencies
- Task 1 (Prisma Schema Migration) — needs new data models for queries
- Task 7 (Backend New API Endpoints) — needs data to be stored in the new format
- Task 8 (OpenSearch Re-indexing) — needs search functions for tasks and platforms

## Description

Implement the new 5-tool MCP API that AI agents use to query the user's recorded knowledge. This replaces the old 4-tool API (search-workflows, get-workflow-steps, get-context, ask-user) with tools designed around the new data model (tasks, platforms, executions).

### Tool 1: `nimbus_search_tasks`

**File**: `backend/src/handlers/mcp/search-tasks.ts` (new, replaces `search-workflows.ts`)

**Input:**
```json
{
  "query": "string (required)",
  "platform_filter": "string (optional)",
  "limit": "number (optional, default 5, max 20)"
}
```

**Logic:**
1. Search OpenSearch `tasks` index with `query` against `name` and `description`, scoped by `userId`
2. If `platform_filter` provided, filter results by joining `TaskPlatform` → `Platform` where `Platform.name` contains the filter
3. For each matched task, fetch associated platform names from `TaskPlatform` join
4. Return sorted by relevance score

**Output:**
```json
{
  "tasks": [{
    "id": "uuid",
    "name": "string",
    "description": "string",
    "confidence": 0.95,
    "occurrence_count": 12,
    "last_performed": "ISO 8601",
    "platforms": ["Canvas LMS", "Finder"]
  }],
  "total_matches": 1
}
```

### Tool 2: `nimbus_get_task`

**File**: `backend/src/handlers/mcp/get-task.ts` (new, replaces `get-workflow-steps.ts`)

**Input:**
```json
{
  "task_id": "string (required)",
  "include_executions": "number (optional, default 0, max 5)"
}
```

**Logic:**
1. Fetch Task by ID (validate user ownership)
2. Fetch linked Platforms via `TaskPlatform` join, include platform `knowledge`
3. Fetch subtasks (child Tasks where `parentTaskId` matches)
4. If `include_executions > 0`:
   - Fetch N most recent `TaskExecution` records (ordered by `startedAt` DESC)
   - For each execution, fetch Steps (ordered by `position`)
   - For each Step, include `capture.screenshotUrl`
   - Format `context` as a summary string (combine specificGoal + outcome)

**Output:**
```json
{
  "task": {
    "id": "uuid",
    "name": "string",
    "description": "string",
    "confidence": 0.95,
    "occurrence_count": 12,
    "platforms": [{ "id": "uuid", "name": "string", "knowledge": "string" }],
    "subtasks": [{ "id": "uuid", "name": "string", "description": "string" }]
  },
  "recent_executions": [{
    "id": "uuid",
    "performed_at": "ISO 8601",
    "context": "string",
    "steps": [{
      "position": 1,
      "description": "string",
      "screenshot_url": "string"
    }]
  }]
}
```

### Tool 3: `nimbus_search_platforms`

**File**: `backend/src/handlers/mcp/search-platforms.ts` (new)

**Input:**
```json
{
  "query": "string (required)",
  "limit": "number (optional, default 5, max 20)"
}
```

**Logic:**
1. Search OpenSearch `platforms` index with `query` against `name` and `knowledge`, scoped by `userId`
2. For each matched platform, fetch top 5 related tasks (via `TaskPlatform` join, ordered by `Task.occurrenceCount` DESC)

**Output:**
```json
{
  "platforms": [{
    "id": "uuid",
    "name": "string",
    "type": "website",
    "knowledge": "string",
    "workflow_count": 8,
    "last_seen": "ISO 8601",
    "related_tasks": [{ "id": "uuid", "name": "string", "occurrence_count": 15 }]
  }],
  "total_matches": 1
}
```

### Tool 4: `nimbus_get_platform`

**File**: `backend/src/handlers/mcp/get-platform.ts` (new)

**Input:**
```json
{
  "platform_id": "string (required)",
  "include_tasks": "boolean (optional, default false)"
}
```

**Logic:**
1. Fetch Platform by ID (validate user ownership)
2. If `include_tasks`, fetch all linked Tasks via `TaskPlatform` join

**Output:**
```json
{
  "platform": {
    "id": "uuid",
    "name": "string",
    "type": "string",
    "identifiers": { "bundleIds": [], "domains": [] },
    "knowledge": "string",
    "workflow_count": 15,
    "first_seen": "ISO 8601",
    "last_seen": "ISO 8601"
  },
  "tasks": [{ "id": "uuid", "name": "string", "occurrence_count": 12 }]
}
```

### Tool 5: `nimbus_ask_user` (MODIFIED)

**File**: `backend/src/handlers/mcp/ask-user.ts` (modify existing)

**Input:**
```json
{
  "question": "string (required)",
  "context": "string (optional)",
  "suggested_answers": ["string"]
}
```

**Logic:**
1. Create Question record in PostgreSQL
   - No `workflowId` or `analysisId` (this is agent-initiated, not AI-during-session)
   - `status`: "pending"
   - `expiresAt`: 24 hours from now
2. Return question_id

**Output:**
```json
{ "question_id": "uuid", "status": "queued" }
```

**Polling endpoint**: `GET /mcp/v1/questions/:id`
- Returns question with current status, answer if answered

### MCP tool registration:

Update the MCP tool router/handler to:
- Register the 4 new tools
- Remove the 3 old tools (search-workflows, get-workflow-steps, get-context)
- Keep ask-user (modified)
- All tools use existing rate limiting (100/min, 1000/hr, 10000/day)
- All tools require API key authentication (existing `ApiKey` model)

### Delete old MCP handlers:

- `backend/src/handlers/mcp/search-workflows.ts` (if not already deleted in Task 4)
- `backend/src/handlers/mcp/get-workflow-steps.ts` (if not already deleted in Task 4)
- `backend/src/handlers/mcp/get-context.ts` (if not already deleted in Task 4)

## Acceptance Criteria

- [ ] `nimbus_search_tasks` searches tasks by query with optional platform filter
- [ ] `nimbus_get_task` returns full task details with platforms, subtasks, and optional recent executions with steps and screenshots
- [ ] `nimbus_search_platforms` searches platforms with related tasks
- [ ] `nimbus_get_platform` returns full platform knowledge with optional task list
- [ ] `nimbus_ask_user` creates questions with 24h expiry, returns question_id for polling
- [ ] All tools validate API key authentication
- [ ] All tools are scoped by userId (user can only query their own data)
- [ ] Rate limiting applies to all tools (100/min, 1000/hr, 10000/day)
- [ ] Old MCP tools are removed
- [ ] OpenSearch is used for search (with PostgreSQL fallback)
- [ ] `npm run build` succeeds
- [ ] `npm run typecheck` passes

## Technical Notes

- Follow the existing MCP handler pattern from the old `search-workflows.ts` etc. for request/response formatting
- Use `backend/src/lib/auth.ts` for API key validation
- Use `backend/src/lib/rate-limit.ts` for rate limiting
- Use `backend/src/lib/opensearch.ts` for search (the new functions from Task 8)
- Use `backend/src/lib/db.ts` for Prisma queries
- For `get_task` with executions, use Prisma's `include` for eager loading:
  ```typescript
  prisma.task.findUnique({
    where: { id },
    include: {
      taskPlatforms: { include: { platform: true } },
      subtasks: true,
      executions: {
        take: includeExecutions,
        orderBy: { startedAt: 'desc' },
        include: {
          steps: { orderBy: { position: 'asc' }, include: { capture: { select: { screenshotUrl: true } } } }
        }
      }
    }
  })
  ```
- For `search_tasks`, the OpenSearch results return IDs; use Prisma to fetch full task details + platform names
- Spec Section 9 has full request/response examples for all 5 tools

## Execution Log
[Agent will fill this in during execution]

## Status
- [ ] Todo
- [ ] In Progress
- [ ] Complete
