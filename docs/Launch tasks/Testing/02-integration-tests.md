# Order: 2
# Depends on: 01-backend-handler-tests, 01-desktop-main-process-tests
# Parallel group: None (sole Order 2 testing task)
# Status: COMPLETED

## Summary
Create integration tests that verify the full data pipeline: capture creation through AI analysis through sync through cloud storage through MCP query.

## Why This Matters
Unit tests verify individual functions in isolation, but the real risk is at the boundaries: Does the capture engine produce data that the AI service can process? Does the sync service upload data that the backend can store? Does the MCP handler return data that matches what was synced? Integration tests catch schema mismatches, serialization bugs, and protocol errors that unit tests miss entirely.

## Current State
**Integration tests**: 280 tests across 6 files, all passing. Run via `npm run test:integration`.

**The pipeline** (5 stages):
1. Capture engine (`src/main/capture/engine.ts`) produces capture records with screenshots
2. AI service (`src/main/ai/session-ai-service.ts`) processes captures into analyses (Prompt A) and tasks (Prompt B)
3. Sync service (`src/main/sync/service.ts`) uploads screenshots to S3 and syncs metadata to backend
4. Backend handlers (`backend/src/handlers/`) store data in PostgreSQL
5. MCP handlers (`backend/src/handlers/mcp/`) query and return data to AI agents

**Shared types**: `src/shared/types.ts` defines the data structures that flow between stages. Any mismatch between what one stage produces and what the next expects causes silent failures.

## Steps

1. **Create integration test directory**: `tests/integration/` in the project root.

2. **Create test database setup utility** (`tests/integration/setup.ts`):
   - For desktop side: Create a temporary SQLite database file (not the user's real database)
   - For backend side: Use a test PostgreSQL database (or mock Prisma client at the integration boundary)
   - Create seed data helpers that produce valid records at each pipeline stage

3. **Test Stage 1 to 2: Capture to AI analysis** (`tests/integration/capture-to-ai.test.ts`):
   - Create a capture record matching the schema in `src/main/storage/database.ts`
   - Feed it to the AI service's analysis function (mock the actual Grok API call but use real parsing logic)
   - Verify the returned analysis matches the expected Prompt A response schema
   - Verify invalid AI responses trigger the documented fallback behavior (raw text as understanding, confidence 0)
   - Verify the analysis references the correct capture ID and workflow ID

4. **Test Stage 2 to 3: Analysis to Sync** (`tests/integration/analysis-to-sync.test.ts`):
   - Create a set of analyses in the local SQLite database
   - Run the sync service's analysis sync function with a mock backend API
   - Verify the HTTP request payloads match the backend's expected schema (`backend/src/handlers/analyses/batch.ts` input)
   - Verify sync_status is updated from 'pending' to 'synced' on success
   - Verify failed syncs leave sync_status as 'pending' with incremented retry count

5. **Test Stage 3 to 4: Sync to Backend Storage** (`tests/integration/sync-to-backend.test.ts`):
   - Use the capture batch handler directly with mock Prisma
   - Feed it payloads that match what the sync service produces
   - Verify captures are stored with correct S3 paths
   - Verify workflow associations are maintained
   - Verify analysis batch handler stores analyses linked to correct captures

6. **Test Stage 4 to 5: Backend Storage to MCP Query** (`tests/integration/backend-to-mcp.test.ts`):
   - Seed a mock Prisma database with tasks, executions, steps, and platforms
   - Call each MCP search handler with various queries
   - Verify `nimbus_search_tasks` returns tasks matching the seeded data
   - Verify `nimbus_get_task` returns full task details with executions
   - Verify `nimbus_search_platforms` returns platforms with related tasks
   - Verify `nimbus_get_platform` returns platform knowledge text
   - Verify `nimbus_get_workflow_steps` returns steps in correct order

7. **Test Prompt B post-processing** (`tests/integration/prompt-b-postprocessing.test.ts`):
   - Mock a Prompt B response with tasks and platforms
   - Run the task/platform matching logic
   - Verify exact name match finds existing task and increments occurrence_count
   - Verify fuzzy match (substring) finds existing task
   - Verify no match creates a new task
   - Verify platform matching by bundle ID, domain, and name
   - Verify platform knowledge merge call is attempted

8. **Test End-to-End Data Shape Consistency** (`tests/integration/data-shapes.test.ts`):
   - Define the expected shape at each pipeline boundary using Zod schemas or type assertions
   - Generate a capture record, transform it through each stage, and verify the final MCP response contains the original data (screenshot URL, app name, timestamp, AI analysis text)
   - This catches drift between local types and cloud types

9. **Add integration test script to `package.json`**:
   ```json
   "test:integration": "vitest run --config vitest.integration.config.ts"
   ```

10. **Create `vitest.integration.config.ts`** with longer timeouts (integration tests may be slower):
    ```ts
    import { defineConfig } from 'vitest/config'
    export default defineConfig({
      test: {
        include: ['tests/integration/**/*.test.ts'],
        testTimeout: 30000,
      },
    })
    ```

## Verification
- `npm run test:integration` passes with zero failures
- Each pipeline stage boundary has at least one test
- Tests use real parsing/transformation logic, only mocking external services (Grok API, S3, PostgreSQL)
- Data shape consistency test proves a capture can flow from creation to MCP query without schema errors
- Tests are deterministic (no flaky timing-dependent assertions)

## Estimated Effort
3-4 days (Setup + utilities: 0.5 day; capture-to-AI: 0.5 day; sync tests: 1 day; backend-to-MCP: 1 day; data shape + Prompt B: 0.5 day; polish: 0.5 day)

## Implementation Details

### Files Created
| File | Tests | Purpose |
|------|-------|---------|
| `tests/integration/setup.ts` | — | Test factories with seed data for every pipeline stage |
| `tests/integration/capture-to-ai.test.ts` | 34 | Prompt A/B parsing, fallback behavior, capture data shapes |
| `tests/integration/analysis-to-sync.test.ts` | 61 | LocalCapture/Analysis→sync payloads, type coercions, retry shapes |
| `tests/integration/sync-to-backend.test.ts` | 58 | Payload schema validation, MCP Zod schemas, cross-reference IDs |
| `tests/integration/backend-to-mcp.test.ts` | 29 | Prisma→MCP output shapes, deduplication, sorting, response wrapper |
| `tests/integration/prompt-b-postprocessing.test.ts` | 29 | Task/platform matching rules, knowledge merge fallback |
| `tests/integration/data-shapes.test.ts` | 69 | Full pipeline shape trace, UUID/timestamp validation, JSON roundtrip |
| `vitest.integration.config.ts` | — | Standalone vitest config with 30s timeout |

### Infrastructure
- `vitest.config.ts` updated with `integration` project
- `package.json` updated with `test:integration` script
- All tests use local type definitions (no Electron/native module imports)
- External services (Gemini API, S3, PostgreSQL) are mocked; real parsing/transformation logic is tested

### Verification Results
```
Test Files  6 passed (6)
     Tests  280 passed (280)
  Duration  1.05s
```
