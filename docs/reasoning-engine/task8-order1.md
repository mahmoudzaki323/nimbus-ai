# Task 8: OpenSearch Re-indexing

## Order
1

## Dependencies
- Task 1 (Prisma Schema Migration) — needs new models to know what to index

## Description

Modify the OpenSearch integration to index AI-generated descriptions (tasks, platforms, analyses) instead of OCR text. This is the search backend that powers the MCP API's `search_tasks` and `search_platforms` tools.

### File: `backend/src/lib/opensearch.ts` (modify)

### New indices to create:

1. **`tasks` index**
   - Document type: Task
   - Searchable fields: `name` (text, high boost), `description` (text)
   - Additional fields (stored, not searched): `id`, `userId`, `confidence`, `occurrenceCount`, `lastSeenAt`
   - Mapping:
     ```json
     {
       "mappings": {
         "properties": {
           "id": { "type": "keyword" },
           "userId": { "type": "keyword" },
           "name": { "type": "text", "boost": 2 },
           "description": { "type": "text" },
           "confidence": { "type": "float" },
           "occurrenceCount": { "type": "integer" },
           "lastSeenAt": { "type": "date" }
         }
       }
     }
     ```

2. **`platforms` index**
   - Document type: Platform
   - Searchable fields: `name` (text, high boost), `knowledge` (text)
   - Additional fields: `id`, `userId`, `type`, `workflowCount`, `lastSeenAt`
   - Mapping:
     ```json
     {
       "mappings": {
         "properties": {
           "id": { "type": "keyword" },
           "userId": { "type": "keyword" },
           "name": { "type": "text", "boost": 3 },
           "knowledge": { "type": "text" },
           "type": { "type": "keyword" },
           "workflowCount": { "type": "integer" },
           "lastSeenAt": { "type": "date" }
         }
       }
     }
     ```

3. **`analyses` index**
   - Document type: Analysis
   - Searchable fields: `understanding` (text)
   - Additional fields: `id`, `userId`, `workflowId`, `confidence`, `createdAt`
   - Mapping:
     ```json
     {
       "mappings": {
         "properties": {
           "id": { "type": "keyword" },
           "userId": { "type": "keyword" },
           "workflowId": { "type": "keyword" },
           "understanding": { "type": "text" },
           "confidence": { "type": "float" },
           "createdAt": { "type": "date" }
         }
       }
     }
     ```

### New operations to add:

```typescript
// Index a task document
async function indexTask(userId: string, task: { id, name, description, confidence, occurrenceCount, lastSeenAt }): Promise<void>;

// Index a platform document
async function indexPlatform(userId: string, platform: { id, name, knowledge, type, workflowCount, lastSeenAt }): Promise<void>;

// Index an analysis document
async function indexAnalysis(userId: string, analysis: { id, workflowId, understanding, confidence, createdAt }): Promise<void>;

// Search tasks by query (for MCP nimbus_search_tasks)
async function searchTasks(userId: string, query: string, limit?: number): Promise<Array<{ id: string; score: number }>>;

// Search platforms by query (for MCP nimbus_search_platforms)
async function searchPlatforms(userId: string, query: string, limit?: number): Promise<Array<{ id: string; score: number }>>;

// Batch index multiple tasks
async function indexTasksBatch(userId: string, tasks: Task[]): Promise<void>;

// Batch index multiple platforms
async function indexPlatformsBatch(userId: string, platforms: Platform[]): Promise<void>;

// Batch index multiple analyses
async function indexAnalysesBatch(userId: string, analyses: Analysis[]): Promise<void>;

// Delete old OCR-based indices (cleanup)
async function deleteOcrIndices(): Promise<void>;
```

### Search behavior:

- All searches are scoped by `userId` (user can only search their own data)
- Use OpenSearch's `multi_match` query for searching across multiple text fields
- `name` fields get higher boost than `description`/`knowledge` fields
- Return results sorted by relevance score
- PostgreSQL fallback: If OpenSearch is unavailable, fall back to Prisma `contains` queries (same as current behavior)

### Remove old operations:

- Remove any functions that index OCR text from captures
- Remove any functions that search OCR text
- Remove capture-based search indices

### Index initialization:

Add an `ensureIndices()` function that creates the three new indices if they don't exist (with the mappings above). This should be called on backend startup.

## Acceptance Criteria

- [ ] Three new OpenSearch indices defined: `tasks`, `platforms`, `analyses`
- [ ] Index mappings include proper text analysis for `name`, `description`, `knowledge`, `understanding`
- [ ] `indexTask()`, `indexPlatform()`, `indexAnalysis()` functions work correctly
- [ ] `searchTasks()` and `searchPlatforms()` return ranked results scoped by userId
- [ ] Batch indexing functions handle multiple documents efficiently
- [ ] Old OCR-based indexing functions are removed
- [ ] `ensureIndices()` creates indices on startup if missing
- [ ] PostgreSQL fallback works when OpenSearch is unavailable
- [ ] `npm run build` succeeds
- [ ] `npm run typecheck` passes

## Technical Notes

- The existing OpenSearch client and connection logic in `backend/src/lib/opensearch.ts` should be preserved — only the index definitions, mappings, and operations change
- OpenSearch uses the same query DSL as Elasticsearch — use `multi_match` for text search
- User scoping: Add a `must` filter on `userId` in all queries
- The `boost` values on `name` fields ensure that exact name matches rank higher than description matches
- Batch operations should use OpenSearch's `_bulk` API for efficiency
- Error handling: Log and continue if indexing fails — data is safe in PostgreSQL

## Execution Log

### What was done:

1. **Rewrote `backend/src/lib/opensearch.ts`** — fully replaced the old OCR-based OpenSearch integration with the new AI-description-based system:

   **Removed:**
   - `SearchOptions` interface (old query options with appFilter, timeRange)
   - `CaptureSearchResult` interface (OCR text search results)
   - `SearchResponse<T>` generic wrapper
   - `searchCaptures()` function (searched OCR text in captures index)
   - `indexCapture()` function (indexed OCR text + screen state)
   - `createIndexes()` function (created old `tasks` + `captures` indices with OCR mappings)
   - Old `searchTasks()` function (searched `name`, `description`, `intent`, `app_contexts`)
   - Old `indexTask()` function (indexed `intent`, `step_count`, `app_contexts`, `preview_url`)

   **Added:**
   - Three new index definitions with proper mappings:
     - `tasks` index: `name` (text, boost 2), `description` (text), `confidence` (float), `occurrenceCount` (integer), `lastSeenAt` (date)
     - `platforms` index: `name` (text, boost 3), `knowledge` (text), `type` (keyword), `workflowCount` (integer), `lastSeenAt` (date)
     - `analyses` index: `understanding` (text), `workflowId` (keyword), `confidence` (float), `createdAt` (date)
   - All indices include `id` (keyword) and `userId` (keyword) for scoping
   - `ensureIndices()` — creates all three indices on startup if they don't exist
   - `indexTask(userId, task)` — indexes a single task document
   - `indexPlatform(userId, platform)` — indexes a single platform document
   - `indexAnalysis(userId, analysis)` — indexes a single analysis document
   - `indexTasksBatch(userId, tasks)` — bulk indexes tasks via `_bulk` API
   - `indexPlatformsBatch(userId, platforms)` — bulk indexes platforms via `_bulk` API
   - `indexAnalysesBatch(userId, analyses)` — bulk indexes analyses via `_bulk` API
   - `searchTasks(userId, query, limit)` — searches tasks with `multi_match` on `name^2` + `description`, filtered by `userId`
   - `searchPlatforms(userId, query, limit)` — searches platforms with `multi_match` on `name^3` + `knowledge`, filtered by `userId`
   - `deleteOcrIndices()` — deletes the old `captures` index
   - PostgreSQL fallback for both `searchTasks` and `searchPlatforms` using Prisma `contains` queries
   - Type interfaces: `TaskDocument`, `PlatformDocument`, `AnalysisDocument`, `TaskSearchResult`, `PlatformSearchResult`, `AnalysisSearchResult`

2. **Preserved:** OpenSearch client connection logic (`getOpenSearchClient`), AWS SigV4 auth, health check

3. **Build verification:** `npm run build` succeeds. Zero new TypeScript errors introduced (14 pre-existing errors in unrelated files remain unchanged).

4. **No import breakage:** Confirmed no other backend files imported the removed functions.

## Status
- [x] Todo
- [x] In Progress
- [x] Complete
