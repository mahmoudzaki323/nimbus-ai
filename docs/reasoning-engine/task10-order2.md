# Task 10: Sync Engine Updates

## Order
2

## Dependencies
- Task 7 (Backend New API Endpoints) — needs the backend endpoints to sync to

## Description

Extend the desktop sync engine to upload new data types (workflows, analyses, session results) to the cloud backend, and implement the AI key fetching flow.

### File: `src/main/sync/api-client.ts` (modify)

Add new methods to the existing API client:

```typescript
// Workflow management
async createWorkflow(workflow: WorkflowPayload): Promise<void>;
async updateWorkflow(id: string, update: WorkflowUpdatePayload): Promise<void>;

// Analysis upload
async submitAnalysesBatch(analyses: AnalysisPayload[]): Promise<{ created: number }>;

// Session results upload (tasks, executions, steps, platforms)
async submitSessionResults(results: SessionResultsPayload): Promise<void>;

// Question sync
async submitQuestion(question: QuestionPayload): Promise<void>;
async updateQuestion(id: string, update: QuestionUpdatePayload): Promise<void>;

// AI key provisioning
async getAiKey(): Promise<{ key: string; expiresAt: string }>;
```

**Payload types:**

```typescript
interface WorkflowPayload {
  id: string;
  startedAt: string;
}

interface WorkflowUpdatePayload {
  status: string;
  endedAt?: string;
  captureCount?: number;
  analysisCount?: number;
  totalTokensUsed?: number;
  summary?: string;
  errorMessage?: string;
}

interface AnalysisPayload {
  id: string;
  workflowId: string;
  captureId: string;
  position: number;
  rawResponse: string;
  understanding: string;
  confidence: number;
  understandingChanged: boolean;
  inputContext: object;
  latencyMs: number;
  tokensUsed: object;
  createdAt: string;
}

interface SessionResultsPayload {
  tasks: TaskPayload[];
  taskExecutions: TaskExecutionPayload[];
  steps: StepPayload[];
  platforms: PlatformPayload[];
  taskPlatforms: { taskId: string; platformId: string }[];
  executionPlatforms: { taskExecutionId: string; platformId: string }[];
}

interface QuestionPayload {
  id: string;
  workflowId: string;
  analysisId?: string;
  questionText: string;
  suggestedAnswers?: string[];
  status: string;
  answer?: string;
  answeredAt?: string;
  expiresAt?: string;
}

interface QuestionUpdatePayload {
  status: string;
  answer?: string;
  answeredAt?: string;
}
```

### File: `src/main/sync/ipc.ts` (modify)

Update the sync IPC handlers to handle new data types.

### Sync flow integration:

The existing sync engine runs a loop that:
1. Checks for pending captures in the sync queue
2. Uploads screenshots to S3
3. Uploads metadata to PostgreSQL

Extend this loop (or add parallel sync tracks) for new data:

**During session (continuous):**
- Upload workflow creation (immediate priority)
- Upload captures with `workflowId` + `position` (standard priority, existing flow)
- Upload analyses in batches (standard priority, batch of up to 20)
- Upload questions (immediate priority)
- Upload question answers (immediate priority)

**After session ends:**
- Upload workflow completion (immediate priority)
- Upload session results — tasks, executions, steps, platforms (immediate priority)

### Sync priority table:

| Data Type | Priority | Batch Size | Timing |
|-----------|----------|-----------|--------|
| Workflow creation | Immediate | 1 | At session start |
| Screenshots (S3) | Standard | 100 max | During session |
| Capture metadata | Standard | 100 max | During session |
| Analyses | Standard | 20 | During session |
| Questions | Immediate | 1 | When generated |
| Question answers | Immediate | 1 | When answered |
| Workflow completion | Immediate | 1 | At session end |
| Session results | Immediate | 1 (full batch) | After Prompt B |

### AI key management:

Add key caching and refresh logic:

```typescript
class AiKeyManager {
  private key: string | null = null;
  private expiresAt: Date | null = null;
  private refreshTimer: NodeJS.Timer | null = null;

  // Get the current key, fetching if needed
  async getKey(): Promise<string>;

  // Force refresh the key
  async refreshKey(): Promise<string>;

  // Start auto-refresh timer (every 24 hours)
  startAutoRefresh(): void;

  // Stop the timer
  stopAutoRefresh(): void;
}
```

Key storage:
- Use Electron's `safeStorage.encryptString()` / `decryptString()` for persisting the key to disk
- Store encrypted key at a known path in the app data directory
- On app launch, try to decrypt the stored key first. If expired or missing, fetch from backend.

### Modify existing capture upload:

Update `submitCaptureBatch()` to include `workflowId` and `position` fields in the capture metadata payload. The existing fields stay the same.

### Offline resilience:

The `sync_status` column on `workflows` and `analyses` tables in local SQLite tracks what needs syncing:
- `pending` → ready to sync
- `syncing` → upload in progress
- `synced` → successfully uploaded
- `failed` → upload failed (will retry)

Use the same retry logic as existing capture sync (max 5 attempts, exponential backoff with jitter).

## Acceptance Criteria

- [ ] `createWorkflow()` and `updateWorkflow()` call correct backend endpoints
- [ ] `submitAnalysesBatch()` uploads analyses in batches
- [ ] `submitSessionResults()` uploads the full Prompt B output (tasks, executions, steps, platforms, joins)
- [ ] `submitQuestion()` and `updateQuestion()` sync question state
- [ ] `getAiKey()` fetches the API key from `GET /config/ai-key`
- [ ] `AiKeyManager` caches key, auto-refreshes every 24h, uses safeStorage
- [ ] Capture batch payload includes `workflowId` and `position`
- [ ] Sync priorities are respected (immediate vs standard)
- [ ] Offline queuing works: data queues locally and uploads when back online
- [ ] `sync_status` tracking works for workflows and analyses
- [ ] Existing capture sync flow is not broken
- [ ] `npm run typecheck` passes

## Technical Notes

- The existing sync engine is at `src/main/sync/` — read it thoroughly before modifying
- The API client uses Electron's `net.request()` for HTTP — follow the same pattern for new methods
- Authentication: Use the existing bearer token approach (Cognito tokens)
- The `SessionResultsPayload` can be large (many tasks/steps). Send as a single POST request — the backend handles it in a transaction
- `safeStorage` is only available after the `ready` event on Electron's `app` object
- For batch analysis sync, accumulate analyses in a local buffer and flush every 30 seconds or when the buffer reaches 20
- If the backend returns 409 (conflict) on workflow creation (duplicate ID), that's fine — it means the workflow was already synced (idempotent)

## Execution Log

### Changes Made

**1. `src/main/sync/types.ts`** — Added sync payload types:
- `WorkflowPayload`, `WorkflowUpdatePayload` — for workflow creation/update
- `AnalysisPayload` — for analysis batch upload
- `TaskPayload`, `TaskExecutionPayload`, `StepPayload`, `PlatformPayload` — for session results
- `SessionResultsPayload` — composite type for all Prompt B output
- `QuestionPayload`, `QuestionUpdatePayload` — for question sync
- Added `workflowId` and `position` fields to `CaptureMetadata`
- Added `workflow_id` and `position` fields to `CaptureForSync`

**2. `src/main/sync/api-client.ts`** — Added 7 new methods to `SyncApiClient`:
- `createWorkflow()` — POST /workflows
- `updateWorkflow()` — PUT /workflows/:id
- `submitAnalysesBatch()` — POST /analyses/batch
- `submitSessionResults()` — POST /tasks/batch
- `submitQuestion()` — POST /questions
- `updateQuestion()` — PUT /questions/:id
- `getAiKey()` — GET /config/ai-key

**3. `src/main/sync/ai-key-manager.ts`** — NEW: `AiKeyManager` class:
- `getKey()` — returns cached key or fetches from backend
- `refreshKey()` — forces key refresh from backend
- `startAutoRefresh()` — auto-refreshes every 24h
- `stopAutoRefresh()` — stops the refresh timer
- `clearKey()` — clears cached key from memory and disk
- Uses `safeStorage` for secure persistence (same pattern as `token-storage.ts`)
- Singleton via `getAiKeyManager()`

**4. `src/main/sync/service.ts`** — Extended `SyncService`:
- `syncWorkflows()` — syncs pending workflows (POST for new, PUT for completed); handles 409 idempotent conflicts
- `syncAnalyses()` — syncs pending analyses in batches of 20
- `syncSessionResults()` — uploads full Prompt B output (tasks, executions, steps, platforms, joins)
- `syncQuestion()` — uploads a question (immediate priority)
- `syncQuestionUpdate()` — uploads question answer/dismiss
- Updated `syncLoopTick()` to call `syncWorkflows()` and `syncAnalyses()` alongside capture sync
- Updated `buildCaptureMetadata()` to include `workflowId` and `position` in capture payloads

**5. `src/main/sync/ipc.ts`** — Added 4 new IPC handlers:
- `sync:session-results` — triggers session results upload
- `sync:question` — triggers question upload
- `sync:question-update` — triggers question update upload
- `sync:get-ai-key` — returns the AI key via `AiKeyManager`
- Updated `unregisterSyncIpcHandlers()` to clean up new handlers

### Verification
- `npm run typecheck` passes with zero errors in all modified/new sync files
- All pre-existing errors are from other tasks (frontend components, workflow-store, etc.)

## Status
- [x] Todo
- [x] In Progress
- [x] Complete
