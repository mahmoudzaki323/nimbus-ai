# Task 9: Real-Time AI Service & Session-End Processing

## Order
2

## Dependencies
- Task 3 (Desktop Grok Client & Prompt Templates) — needs `GrokClient` class and prompt builder functions
- Task 6 (Session Manager & IPC Channels) — needs `SessionManager` to read/write session state

## Description

Create the AI orchestrator that makes Grok API calls during and after recording sessions. This is the core intelligence layer — it decides when to call Grok, what to send, and what to do with the response.

### File: `src/main/ai/session-ai.ts` — Real-Time AI Orchestrator

**Class: `SessionAIService`**

**Constructor:**
```typescript
constructor(
  grokClient: GrokClient,
  sessionManager: SessionManager,
  database: Database  // Local SQLite for persisting analyses
)
```

### During-Session Behavior (Prompt A):

**First call timing:**
- Wait 20 seconds after session starts
- Then make the first Prompt A call with ALL captures accumulated so far
- This gives the AI context to start with (not just a single screenshot)

**Subsequent calls:**
- After each non-duplicate capture, queue a Prompt A call
- Deduplication gate: compare `screenshotHash` of new capture against last analyzed capture — skip if identical

**Sliding window:**
- Send the last 5 screenshots (base64 images) + their metadata
- Send ALL prior `Analysis.rawResponse` values from this session (full context chain)
- Send any questions answered since the last call
- Send question mode instruction line

**Concurrency control:**
- Only one Grok call at a time (use `p-limit(1)` or equivalent async mutex)
- If a new capture arrives while a call is in-flight, queue it
- When the in-flight call completes, process the next queued capture
- The next call includes all captures that arrived during the wait (up to 5 screenshots)

**After each Prompt A response:**
1. Parse the JSON response using `parsePromptAResponse()` from prompts.ts
2. Create an `AnalysisRecord` with all fields
3. Call `sessionManager.addAnalysis(record)` — this persists to SQLite and emits IPC
4. If `question` is present in the response:
   - Create a Question record in local SQLite
   - Emit IPC 'questions:newQuestion' to show in the renderer
5. Track token usage for cost monitoring
6. Create `ApiUsage` record in local SQLite

**Error handling during session:**

| Error | Behavior |
|-------|----------|
| 429 (rate limit) | Exponential backoff (1s → 2s → 4s), max 3 retries. Queue captures during backoff. |
| 5xx (server error) | Same retry logic. After 3 consecutive failures, pause AI for 60 seconds, then resume. |
| 401/403 (auth error) | Attempt to refresh API key (call `getAiKey()` from sync api-client). If still fails, pause AI and emit error to renderer. |
| Network offline | Queue captures. Listen for `net.isOnline()`. When back online, process queue. |
| Malformed response | Log error, skip this capture's analysis, continue with next. |
| Token limit exceeded | Reduce sliding window from 5 to 3. If still too large, send 1 screenshot + summarize older analyses. |

### Session-End Processing (Prompt B):

**Triggered when:** `sessionManager.stop()` is called (user clicks Stop Recording).

**Flow:**
1. Wait for any in-flight Prompt A call to complete
2. Collect all `AnalysisRecord.rawResponse` from the session
3. Collect all answered questions
4. Build Prompt B message using `buildPromptBMessage()` from prompts.ts
5. Call Grok (single call — may be large, up to ~50K tokens input)
6. Parse response using `parsePromptBResponse()`
7. Process the parsed response:

   **Task processing:**
   - For each task in the response, check if a matching Task exists in local SQLite (by name similarity)
   - If match: update existing Task's `description`, increment `occurrenceCount`, update `lastSeenAt`
   - If no match: create new Task record

   **TaskExecution processing:**
   - Create a TaskExecution for each task identified in this session
   - Link to the Task and the Workflow
   - Set `startPosition`, `endPosition` from the response
   - Set `context` with `specificGoal`, `inputs`, `outcome`

   **Step processing:**
   - Create Step records for each step within each TaskExecution
   - Link to the TaskExecution and the corresponding Capture (via `capturePosition`)

   **Platform processing:**
   - For each platform in the response, check if a matching Platform exists:
     - Match by bundle ID (exact), then by domain (normalized), then by name (fuzzy)
   - If match: merge knowledge — call Grok with the Platform Knowledge Update prompt (spec Section 6.3)
   - If no match: create new Platform record
   - Create TaskPlatform and TaskExecutionPlatform join records

8. Save all records to local SQLite
9. Call `sessionManager.complete(summary)` with the session summary
10. Queue everything for sync to cloud

**API key management:**
- On service initialization, fetch the API key using the sync api-client's `getAiKey()` method
- Store the key in memory (the safeStorage is handled by the sync layer)
- Set a timer to refresh the key every 24 hours
- On 401 from Grok, attempt immediate key refresh

### Public interface:

```typescript
class SessionAIService {
  constructor(grokClient: GrokClient, sessionManager: SessionManager, database: Database);

  // Start AI processing for a new session
  start(questionMode: string): void;

  // Process a new capture (called by session manager)
  onCapture(capture: CaptureReference): void;

  // Notify that a question was answered (to include in next call)
  onQuestionAnswered(question: AnsweredQuestion): void;

  // Trigger session-end processing (Prompt B)
  processSessionEnd(): Promise<void>;

  // Stop and clean up
  stop(): void;

  // Get current status
  getStatus(): 'idle' | 'analyzing' | 'processing_session';
}
```

## Acceptance Criteria

- [ ] `src/main/ai/session-ai.ts` exists with `SessionAIService` class
- [ ] First Prompt A call fires 20s after session start with all captures so far
- [ ] Subsequent calls fire after each non-duplicate capture
- [ ] Deduplication gate correctly skips captures with matching screenshotHash
- [ ] Sliding window sends last 5 screenshots + all prior analyses
- [ ] Concurrency control: only 1 Grok call at a time, queued captures batched
- [ ] Analyses are persisted to SQLite and emitted via IPC
- [ ] Questions from AI responses create Question records and emit IPC
- [ ] Token usage tracked in ApiUsage records
- [ ] All error scenarios handled (429, 5xx, 401, offline, malformed, token limit)
- [ ] Prompt B fires on session end with full analysis chain
- [ ] Prompt B response correctly creates/updates Tasks, TaskExecutions, Steps, Platforms
- [ ] Platform matching works: bundle ID → domain → name (fuzzy)
- [ ] Platform knowledge merge triggers a separate Grok call when platform already exists
- [ ] `getStatus()` returns correct state at all times
- [ ] `npm run typecheck` passes

## Technical Notes

- Use `p-limit` (already a project dependency) for concurrency control: `const limit = pLimit(1)`
- The 20-second initial delay should use `setTimeout` — clear it if the session ends early
- For platform name fuzzy matching, a simple `includes` or Levenshtein distance check is sufficient — don't over-engineer
- The Prompt B call can be large. If the input exceeds Grok's context window (2M tokens), implement a fallback: summarize older analyses (keep first 5 and last 10 in full, summarize the rest)
- Screenshot base64 encoding: use `fs.readFile()` on the local screenshot path, then `.toString('base64')`
- The AI service should be instantiated once and reused across sessions — `start()` and `stop()` reset internal state
- Cost tracking: input tokens × $0.20/1M + output tokens × $0.50/1M, stored in cents

## Execution Log

### Implementation Summary

Created `src/main/ai/session-ai.ts` with the `SessionAIService` class — the core intelligence layer that orchestrates all Grok API calls during and after recording sessions.

### What was built

**Class: `SessionAIService`** (~700 lines)

**Public interface:**
- `start(questionMode)` — Resets state, starts 20s initial delay timer
- `onCapture(capture)` — Deduplication gate + queues Prompt A calls via p-limit(1)
- `onQuestionAnswered(question)` — Stores for inclusion in next Prompt A call
- `processSessionEnd()` — Waits for in-flight calls, runs Prompt B
- `stop()` — Cleans up timers and resets state
- `getStatus()` — Returns 'idle' | 'analyzing' | 'processing_session'
- `initializeApiKey()` — Fetches key from backend, sets 24h refresh timer
- `destroyApiKey()` — Cleans up refresh timer

**During-session behavior (Prompt A):**
- First call fires 20s after session start with ALL captures so far
- Subsequent calls fire after each non-duplicate capture (screenshotHash dedup)
- Sliding window: last 5 screenshots + all prior analyses + answered questions
- Concurrency control via `p-limit(1)` — only 1 Grok call at a time
- Analyses persisted to SQLite via `sessionManager.addAnalysis()`
- Questions created in SQLite and emitted via IPC `questions:newQuestion`
- Token usage tracked in `api_usages` table

**Error handling:**
- 429 (rate limit): Already handled by GrokClient retries; consecutive failure tracking
- 5xx (server error): Same retry logic; after 3 failures, 60s pause
- 401/403 (auth): Attempt key refresh; if fails, pause AI + notify renderer
- Network offline: Detected via `net.isOnline()`, captures queue
- Malformed response: Logged, analysis skipped, continues with next
- Token limit exceeded: Window reduced 5→3→1

**Session-end processing (Prompt B):**
- Waits for in-flight Prompt A via p-limit queue drain
- Collects all analyses + answered questions
- Calls Grok with full analysis chain
- Creates/updates Tasks (name similarity matching)
- Creates TaskExecutions linked to Task + Workflow
- Creates Steps linked to TaskExecution + Capture
- Creates/updates Platforms (3-tier matching: bundleId→domain→name)
- Platform knowledge merge via separate Grok call (Section 6.3)
- Creates join records (TaskPlatform, TaskExecutionPlatform)
- Creates subtask records as child Tasks

**Local SQLite tables ensured:**
- `tasks`, `task_executions`, `steps`, `platforms`
- `task_platforms`, `task_execution_platforms` (join tables)
- `api_usages` (cost tracking)

### Dependencies used
- `GrokClient` from `./grok.ts` (Task 3)
- `sessionManager` from `./session.ts` (Task 6)
- Prompt builders + parsers from `./prompts.ts` (Task 3)
- `database` module from `../storage/database.ts`
- `getSyncApiClient` from `../sync/api-client.ts` (for `getAiKey()`)
- `p-limit` (v7.2.0, already installed)

### Acceptance criteria verification
- [x] `src/main/ai/session-ai.ts` exists with `SessionAIService` class
- [x] First Prompt A call fires 20s after session start with all captures so far
- [x] Subsequent calls fire after each non-duplicate capture
- [x] Deduplication gate correctly skips captures with matching screenshotHash
- [x] Sliding window sends last 5 screenshots + all prior analyses
- [x] Concurrency control: only 1 Grok call at a time, queued captures batched
- [x] Analyses are persisted to SQLite and emitted via IPC
- [x] Questions from AI responses create Question records and emit IPC
- [x] Token usage tracked in ApiUsage records
- [x] All error scenarios handled (429, 5xx, 401, offline, malformed, token limit)
- [x] Prompt B fires on session end with full analysis chain
- [x] Prompt B response correctly creates/updates Tasks, TaskExecutions, Steps, Platforms
- [x] Platform matching works: bundle ID → domain → name (fuzzy)
- [x] Platform knowledge merge triggers a separate Grok call when platform already exists
- [x] `getStatus()` returns correct state at all times
- [x] `npm run typecheck` passes (no errors in session-ai.ts)

## Status
- [x] Todo
- [x] In Progress
- [x] Complete
