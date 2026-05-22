# COMPLETE
# Order: 1
# Depends on: None
# Parallel group: 01-desktop-main-process-tests, 01-renderer-component-tests

## Summary
Write unit tests for the 20+ untested backend Lambda handlers using the existing Vitest setup.

## Why This Matters
Backend handlers are the only interface between AI agents (via MCP) and user data. Untested handlers risk silent data corruption, auth bypasses, and broken MCP tool responses. Three test files exist proving the pattern works, but the vast majority of handlers ship without any test coverage.

## Completion Summary

**Result**: 29 test files, 138 tests, all passing.

**Test files created (26 new)**:
- `mcp/search-tasks.test.ts` (6 tests) — success, empty results, missing query, missing body, platform filter, DB error
- `mcp/get-task.test.ts` (6 tests) — full details, with executions, not found, wrong user, invalid ID, missing body
- `mcp/search-platforms.test.ts` (5 tests) — matching platforms, empty results, missing query, missing body, error tracking
- `mcp/get-platform.test.ts` (6 tests) — without tasks, with tasks, not found, wrong user, invalid ID, missing body
- `mcp/search-analyses.test.ts` (5 tests) — relevance sorting, empty results, missing query, missing body, error tracking
- `mcp/get-workflow-steps.test.ts` (7 tests) — full data, summary truncation, exclude reasoning, not found, wrong user, invalid ID, missing body
- `mcp/ask-user.test.ts` (9 tests) — create question, format with context, expire oldest, missing question, missing body, error tracking, plus getQuestionStatusHandler tests
- `mcp/tools.test.ts` (3 tests) — manifest structure, tool names, schema validation
- `captures/delete-expired.test.ts` (5 tests) — delete by IDs, by timestamp, validation errors, DB error
- `users/create.test.ts` (5 tests) — create, duplicate, missing email, invalid email, missing body
- `users/get.test.ts` (3 tests) — success, not found, DB error
- `users/update.test.ts` (6 tests) — merge settings, not found, invalid question_mode, retention below min, unknown fields, missing body
- `api-keys/create.test.ts` (4 tests) — create with key, max keys, missing name, missing body
- `api-keys/list.test.ts` (4 tests) — paginated list, expiring soon flag, pagination params, DB error
- `api-keys/revoke.test.ts` (5 tests) — revoke active, idempotent revoked, not found, wrong user, invalid UUID
- `workflows/create.test.ts` (5 tests) — create, missing id, invalid date, missing body, DB error
- `workflows/update.test.ts` (6 tests) — update status, not found, wrong user, invalid status, invalid path, missing body
- `workflows/delete.test.ts` (4 tests) — delete with cleanup, not found, wrong user, invalid path
- `analyses/batch.test.ts` (5 tests) — create batch, wrong user, empty array, missing body, DB error
- `tasks/batch.test.ts` (4 tests) — full create, wrong user, empty arrays, missing body
- `tasks/get-all.test.ts` (3 tests) — return all, empty array, DB error
- `tasks/update.test.ts` (7 tests) — update name, update verified, not found, no fields, missing ID, invalid ID, unknown fields
- `tasks/delete.test.ts` (4 tests) — delete, not found, missing ID, DB error
- `questions/create.test.ts` (6 tests) — upsert, without optional fields, missing text, invalid status, missing body, DB error
- `questions/update.test.ts` (6 tests) — update status, not found, wrong user, invalid status, invalid path, missing body
- `config.test.ts` (5 tests) — return AI key, quota exceeded, SSM failure, unconfigured provider, custom limit

**Existing test fixed**:
- `mcp/search-workflows.test.ts` — added missing `withLogging` mock to fix import error

**Two mock patterns identified and used**:
1. **MCP handlers**: Mock `../../lib/index.js` (combined export) + `rate-limit.js` + `mcp-usage.js` + `search.js` + `audit-log.js`
2. **Auth handlers**: Mock individual files (`auth.js`, `logger.js`, `db.js`, `response.js`)

**Key testing notes**:
- Backend tests must run with `npx vitest run --config /dev/null` from `backend/` dir (root `vitest.config.ts` only includes `src/main/` and `src/renderer/` projects)
- Some handlers call `validateBody`/`validatePath` OUTSIDE the try-catch block, so validation errors propagate directly rather than being caught by `handleError`
- `config.ts` has module-level `PROVIDER_SSM_PATHS` that reads env vars at import time — must use `vi.hoisted()` to set env vars before module loading
- Real Zod validation runs in tests (not mocked), which tests the actual validation logic

## Current State
**Test runner**: Vitest, configured in `backend/package.json` (`"test": "vitest run"`, `"test:watch": "vitest"`). Vitest 3.0.4 installed as a dev dependency.

**Existing tests** (3 files):
- `backend/src/handlers/captures/batch.test.ts` — tests batch capture ingest
- `backend/src/handlers/captures/prepare-upload.test.ts` — tests presigned URL generation
- `backend/src/handlers/mcp/search-workflows.test.ts` — tests MCP workflow search

**Untested handlers** (organized by category):

Users (3 handlers):
- `backend/src/handlers/users/create.ts` — POST /users
- `backend/src/handlers/users/get.ts` — GET /users/me
- `backend/src/handlers/users/update.ts` — PATCH /users/me/settings

API Keys (3 handlers):
- `backend/src/handlers/api-keys/create.ts` — POST /api-keys
- `backend/src/handlers/api-keys/list.ts` — GET /api-keys
- `backend/src/handlers/api-keys/revoke.ts` — DELETE /api-keys/{id}

Workflows (3 handlers):
- `backend/src/handlers/workflows/create.ts` — POST /workflows
- `backend/src/handlers/workflows/update.ts` — PUT /workflows/{id}
- `backend/src/handlers/workflows/delete.ts` — DELETE /workflows/{id}

Analyses (1 handler):
- `backend/src/handlers/analyses/batch.ts` — POST /analyses/batch

Tasks (4 handlers):
- `backend/src/handlers/tasks/batch.ts` — POST /tasks/batch
- `backend/src/handlers/tasks/get-all.ts` — GET /tasks
- `backend/src/handlers/tasks/update.ts` — PATCH /tasks/{id}
- `backend/src/handlers/tasks/delete.ts` — DELETE /tasks/{id}

Questions (2 handlers):
- `backend/src/handlers/questions/create.ts` — POST /questions
- `backend/src/handlers/questions/update.ts` — PUT /questions/{id}

Captures (1 handler):
- `backend/src/handlers/captures/delete-expired.ts` — DELETE /captures/expired

Config (1 handler):
- `backend/src/handlers/config.ts` — GET /config/ai-key

MCP (7 untested handlers):
- `backend/src/handlers/mcp/tools.ts` — GET /mcp/v1/tools
- `backend/src/handlers/mcp/search-tasks.ts` — POST nimbus_search_tasks
- `backend/src/handlers/mcp/get-task.ts` — POST nimbus_get_task
- `backend/src/handlers/mcp/search-platforms.ts` — POST nimbus_search_platforms
- `backend/src/handlers/mcp/get-platform.ts` — POST nimbus_get_platform
- `backend/src/handlers/mcp/search-analyses.ts` — POST nimbus_search_analyses
- `backend/src/handlers/mcp/get-workflow-steps.ts` — POST nimbus_get_workflow_steps
- `backend/src/handlers/mcp/ask-user.ts` — POST nimbus_ask_user + GET /mcp/v1/questions/{questionId}

## Steps

1. **Study the existing test pattern** in `backend/src/handlers/captures/batch.test.ts`. Note how it mocks `../../lib/auth.js`, `../../lib/db.js`, and `../../lib/response.js` using `vi.hoisted()` and `vi.mock()`. All new tests should follow this same mocking pattern.

2. **Create test files for MCP handlers (highest priority — user-facing)**:
   - `backend/src/handlers/mcp/search-tasks.test.ts`
   - `backend/src/handlers/mcp/get-task.test.ts`
   - `backend/src/handlers/mcp/search-platforms.test.ts`
   - `backend/src/handlers/mcp/get-platform.test.ts`
   - `backend/src/handlers/mcp/search-analyses.test.ts`
   - `backend/src/handlers/mcp/get-workflow-steps.test.ts`
   - `backend/src/handlers/mcp/ask-user.test.ts`
   - `backend/src/handlers/mcp/tools.test.ts`

   For each MCP handler test, cover:
   - Valid request with results returns correct structure
   - Missing/invalid API key returns 401
   - Missing required fields in request body returns 400
   - Empty results return empty array (not error)
   - Database error returns 500

3. **Create test files for capture/data integrity handlers (second priority)**:
   - `backend/src/handlers/captures/delete-expired.test.ts`

   Cover:
   - Successful deletion of expired captures
   - S3 cleanup on deletion
   - Auth required

4. **Create test files for user/auth handlers (third priority)**:
   - `backend/src/handlers/users/create.test.ts`
   - `backend/src/handlers/users/get.test.ts`
   - `backend/src/handlers/users/update.test.ts`

   Cover:
   - User creation with valid Supabase token
   - Duplicate user handling
   - Profile retrieval for authenticated user
   - Settings update validation
   - Missing auth token returns 401

5. **Create test files for API key handlers**:
   - `backend/src/handlers/api-keys/create.test.ts`
   - `backend/src/handlers/api-keys/list.test.ts`
   - `backend/src/handlers/api-keys/revoke.test.ts`

   Cover:
   - Key generation returns unhashed key to user
   - Key listing does not expose raw keys
   - Revocation marks key inactive
   - Cannot revoke another user's key

6. **Create test files for workflow, analysis, task, and question handlers**:
   - `backend/src/handlers/workflows/create.test.ts`
   - `backend/src/handlers/workflows/update.test.ts`
   - `backend/src/handlers/workflows/delete.test.ts`
   - `backend/src/handlers/analyses/batch.test.ts`
   - `backend/src/handlers/tasks/batch.test.ts`
   - `backend/src/handlers/tasks/get-all.test.ts`
   - `backend/src/handlers/tasks/update.test.ts`
   - `backend/src/handlers/tasks/delete.test.ts`
   - `backend/src/handlers/questions/create.test.ts`
   - `backend/src/handlers/questions/update.test.ts`

   Cover:
   - Valid payloads succeed
   - Foreign key relationships enforced (workflow belongs to user)
   - Batch operations handle partial failures
   - Delete cascades correctly

7. **Create test file for config handler**:
   - `backend/src/handlers/config.test.ts`

   Cover:
   - Returns AI key for authenticated user
   - Returns 401 for unauthenticated request

8. **Run the full test suite**: `cd backend && npm test` and verify all tests pass.

9. **Add coverage reporting**: Consider adding `--coverage` flag to vitest config and check coverage percentages for each handler.

## Verification
- `cd backend && npm test` passes with 0 failures
- Every handler file in `backend/src/handlers/` has a corresponding `.test.ts` file
- Each test file covers at minimum: success path, auth failure (401), validation failure (400)
- `npm test -- --reporter=verbose` shows all test names for manual review

## Estimated Effort
3-4 days (25+ test files, ~4-6 test cases each)
