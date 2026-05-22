# Race Condition Audit Report

**Date:** March 2026
**Scope:** Full codebase — desktop app (main process, renderer, IPC), sync engine, AI service, storage layer, backend Lambdas
**Findings:** 36 race conditions (10 Critical, 16 High, 10 Medium)

---

## Table of Contents

- [Critical Severity](#critical-severity)
- [High Severity](#high-severity)
- [Medium Severity](#medium-severity)
- [Top 5 Recommended Fixes](#top-5-recommended-fixes)

---

## Critical Severity

These can cause data loss, silent corruption, or security-relevant failures. Should be fixed before the next release.

---

### 1. Callback Registration Race in Capture Engine

**Location:** `src/main/capture/engine.ts:536-539, 612-615` + `src/main/capture/event-detector.ts`

**What happens:** Event callbacks (`handleClick`, `handleKeypress`, `handleAppSwitch`, `handleUrlChange`) are registered during `startCaptureEngine()` and cleared during `stopCaptureEngine()`. But event detection (uIOhook) starts before callbacks are assigned and stops after they're cleared. If a click or keypress fires in that gap, the callback is `null` when invoked.

**Significance:** This is a startup/shutdown ordering bug. During the brief window between event detection starting and callbacks being registered (or between clearing and stopping), any hardware event that fires will hit a null callback. In JavaScript's single-threaded model, this window is small but real — especially on slower machines where the async setup steps take longer.

**Impact:**
- Null reference exceptions crash the capture pipeline silently
- Events during startup are lost (first few clicks/keypresses of a recording session)
- Events during shutdown can trigger captures on a session that's already ended

---

### 2. Session Token Check-Then-Act in performCapture()

**Location:** `src/main/capture/engine.ts:123, 143, 212, 253`

**What happens:** `performCapture()` snapshots `captureSessionToken` at the start, then checks it at multiple async boundaries (after `getActiveWindow()`, after `captureScreen()`, after `saveCaptureToStorage()`). Between any two of these checkpoints, `stopCaptureEngine()` can run, increment the token, and set the engine to idle. But the capture function continues executing with stale context.

**Significance:** `getActiveWindow()` alone can take 3+ seconds (it has a timeout). During that entire wait, a stop command can execute. When `performCapture()` resumes, it checks the token — but the damage is already done: it's working with an old window context, potentially capturing screen data that belongs to a terminated session.

**Impact:**
- Stale screenshots saved to a session that's already ended
- Wasted CPU/disk I/O on captures that should have been aborted
- In the worst case, a capture from after the user stopped recording gets attributed to the old session and synced to cloud

---

### 3. capturesSinceLastAnalysis Counter Not Atomic

**Location:** `src/main/ai/session-ai.ts:213, 216, 220`

**What happens:** `onCapture()` increments `capturesSinceLastAnalysis`, checks if it reached the threshold (5), then resets to 0 and queues Prompt A. Multiple rapid `onCapture()` calls can interleave: one call increments to 5 and resets to 0, while another call that read the value mid-update sees 0 and returns without triggering.

**Significance:** This is the core timing mechanism for AI analysis. Prompt A is supposed to fire every 5 captures to build understanding of what the user is doing. If the counter is corrupted, analyses either fire too often (wasting API quota) or too rarely (missing important user actions). Since `onCapture()` is called from both periodic timers and event callbacks, interleaving is not theoretical — it happens whenever a click coincides with a periodic capture.

**Impact:**
- Prompt A fires at unpredictable intervals (0-10+ captures instead of every 5)
- AI understanding degrades because it sees inconsistent batches of screenshots
- API quota consumed unevenly, potentially hitting rate limits during bursts

---

### 4. Multiple Simultaneous API Key Refreshes

**Location:** `src/main/ai/session-ai.ts:486-510, 1337`

**What happens:** When Prompt A fails with a 401/403 error, `handlePromptAError()` calls `refreshApiKey()` without awaiting it. If two AI calls fail around the same time (e.g., key expires mid-batch), both trigger `refreshApiKey()` concurrently. Each refresh overwrites `this.aiClient` and `this.apiKey` independently, leaving the object in an inconsistent state where the client and key don't match.

**Significance:** The AI service is the most expensive subsystem. An inconsistent API key state means every subsequent AI call fails, which triggers the consecutive failure counter, which eventually pauses AI for 60 seconds. During that pause, the user is recording but getting zero AI analysis. When the pause ends, the first call might work (if either refresh succeeded) or fail again (if both corrupted each other), restarting the cycle.

**Impact:**
- All AI processing stops until the state self-corrects or the session ends
- User records an entire workflow with no AI understanding generated
- Consecutive failure counter may also be corrupted (see finding #14), compounding the issue

---

### 5. Read-Then-Write Gap in Sync Batch Processing

**Location:** `src/main/sync/service.ts:391, 404` + `src/main/storage/database.ts:2812-2862, 2885-2895`

**What happens:** The sync engine fetches a batch of pending captures with `getNextSyncBatch()` (a SELECT), then later marks them as 'syncing' with `markBatchAsSyncing()` (an UPDATE). These are two separate database calls with async operations in between. If the `isSyncing` guard fails or a network-online trigger fires, a second `processBatch()` can grab the same captures before they're marked as 'syncing'.

**Significance:** This is a classic TOCTOU (time-of-check-to-time-of-use) race. The sync loop runs every 5 seconds. Under normal conditions, `isSyncing` prevents overlap. But edge cases — network reconnection triggers, slow database queries, or the finally block timing — can allow two batches to overlap. When they do, both batches contain the same 50 captures.

**Impact:**
- Same captures uploaded to S3 twice, doubling bandwidth usage
- Pre-signed upload URLs may expire or be consumed by the first upload, causing the second to fail
- Failed second upload triggers error handling that requeues captures back to 'pending', creating a retry loop

---

### 6. Network Goes Offline Mid-Upload

**Location:** `src/main/sync/service.ts:273-306, 642-700`

**What happens:** Network status is checked on a 10-second timer, but uploads run independently. If the network drops 3 seconds into a batch upload, the 5 concurrent S3 uploads keep trying until they individually timeout (60 seconds each). The error handler tries to requeue captures to 'pending', but if that requeue operation itself fails (DB locked, app shutting down), captures remain stuck in 'syncing' status with no recovery path until app restart.

**Significance:** The sync engine has a `requeueInFlightCaptures()` function that runs on startup to recover from exactly this scenario. But that means captures can be stuck for hours or days if the user doesn't restart the app. During that time, the stuck captures aren't retried, and new captures accumulate in the queue.

**Impact:**
- Captures stuck in 'syncing' state indefinitely (hours to days)
- User's cloud data falls behind, making MCP queries return stale results
- No user-visible indication that sync is stuck — the UI may show "synced" while data is missing

---

### 7. Database Backup Async Without Await

**Location:** `src/main/storage/database.ts:2966-2981`

**What happens:** `backupDatabase()` calls `database.backup(backupPath)` which returns a Promise, chains a `.then()` for logging, and immediately returns `true`. The actual backup operation runs in the background while the database continues accepting writes. The backup can contain partially-committed data.

**Significance:** SQLite's backup API is designed to be safe when used correctly — it takes a consistent snapshot. But better-sqlite3's `.backup()` is async and the function returns before the snapshot completes. Any writes that happen between the backup starting and the snapshot being taken can create an inconsistent backup file. The function returning `true` makes callers believe the backup succeeded.

**Impact:**
- Backup files may be silently corrupted — containing half-written transactions
- Users rely on backups for data recovery, but corrupted backups provide false confidence
- If the app crashes and the user restores from the "latest" backup, they get inconsistent data

---

### 8. No Pre-Flight Storage Limit Check in saveCapture()

**Location:** `src/main/storage/service.ts:216-300` + `src/main/storage/metrics.ts:299-317`

**What happens:** `saveCapture()` writes a compressed screenshot to disk and inserts metadata into SQLite without checking whether the storage limit (10GB default) has been exceeded. Storage enforcement runs reactively on a timer. If multiple captures arrive simultaneously when storage is near the limit, all of them write to disk before enforcement runs.

**Significance:** The capture engine fires captures every 1-10 seconds, plus on every click and keypress. During active use, 3-5 captures can arrive within a 1-second window. Each compressed WebP screenshot is 100-500KB. While a single overshoot is small, the lack of any pre-write check means the limit is purely advisory — enforcement always runs after the fact.

**Impact:**
- Storage can exceed the configured limit, potentially filling the user's disk
- On machines with limited SSD space, this can cause system-wide issues (OS warnings, other apps failing)
- Reactive cleanup deletes synced captures to recover, but if nothing has synced yet, cleanup has nothing to delete

---

### 9. Token Refresh Concurrency — No Lock

**Location:** `src/main/sync/api-client.ts:78-109`

**What happens:** `getValidAccessToken()` checks if tokens are expired, then calls `tryRefreshToken()`. Multiple concurrent API requests (sync uploads run 5 at a time) can all detect expiry simultaneously and all call `tryRefreshToken()` in parallel. Supabase may reject some of the concurrent refresh attempts, causing those requests to fail with auth errors.

**Significance:** This is the auth layer for all cloud communication. The sync engine makes 5 concurrent S3 uploads plus metadata API calls. If the token expires during a batch, all 5+ concurrent requests detect the expiry and race to refresh. Supabase refresh tokens are single-use — the first refresh succeeds and invalidates the old refresh token, causing subsequent refresh attempts to fail. Those failed refreshes return `null`, which propagates as an auth failure.

**Impact:**
- 4 out of 5 concurrent requests fail with auth errors after a token refresh
- Failed requests trigger retry logic, which detects expired tokens again, creating a retry storm
- In the worst case, the user is silently logged out because the refresh token is consumed but the new tokens aren't stored (race between storage writes)

---

### 10. Logout During Active Recording/Sync

**Location:** `src/main/auth/supabase-service.ts:373-378` + `src/main/recording-control.ts`

**What happens:** `signOut()` calls `clearSession()` which immediately deletes stored tokens. But the capture engine, AI service, and sync engine are all still running. In-flight sync uploads get 401 errors, attempt token refresh (tokens are gone), and fail. The AI service continues processing with an API key that may be tied to the now-logged-out session.

**Significance:** There is no coordinated shutdown sequence for logout. The capture engine doesn't check auth state. The sync engine only discovers the problem when its next API call fails. The AI service has its own API key (fetched from backend) which may still be valid even after Supabase logout, creating a window where captures are analyzed but can't be synced.

**Impact:**
- Orphaned captures in the sync queue from the logged-out session — they'll never sync
- AI processing continues, consuming API quota for a logged-out user
- If another user logs in on the same machine, stale captures from the previous user could be attributed to the new user
- Potential data leak: captures taken after logout intent but before engine stops could sync to the old user's cloud storage

---

## High Severity

These cause degraded functionality, resource waste, or poor user experience. Should be prioritized for the next sprint.

---

### 11. captureInProgress Flag Non-Atomic Check-Set

**Location:** `src/main/capture/engine.ts:117-122`

**What happens:** `performCapture()` checks `if (captureInProgress) return` then sets `captureInProgress = true`. In JavaScript, this is technically safe within a single synchronous block. However, because `performCapture()` is called from multiple sources (periodic timer, click callback, keypress callback, app switch callback), and the function is `async`, multiple invocations can be queued on the microtask queue. If two triggers fire in the same event loop tick, both can read `captureInProgress = false` before either sets it to `true`.

**Significance:** While JavaScript is single-threaded, the async nature of `performCapture()` means the guard only prevents re-entry after the first `await`. Two synchronous calls in the same tick both pass the guard. In practice, this happens when a click event coincides with a periodic timer — both queue `performCapture()` calls that execute in the same microtask batch.

**Impact:**
- Two captures run simultaneously, doubling CPU and disk I/O
- Both captures may get the same screenshot (duplicate data in DB)
- Resource exhaustion under heavy click activity (rapid clicking + periodic captures = unbounded concurrency)

---

### 12. Callback Mutations During Event Handling

**Location:** `src/main/capture/engine.ts:536-539, 612-615` + `src/main/capture/event-detector.ts:154-155, 187-188`

**What happens:** During `stopCaptureEngine()`, callbacks are set to `null` at lines 612-615, but event detection isn't stopped until line 603. The ordering means events can fire after callbacks are nulled. In `event-detector.ts`, the callback is checked (`if (clickCallback)`) and then invoked — but between the check and the invocation, the callback reference can change if another async operation clears it.

**Significance:** This is a variant of finding #1 but focused on the shutdown path specifically. The stop sequence clears callbacks after stopping event detection, which is the correct order. But if event detection stop is async (e.g., uIOhook.stop() takes time), events can still arrive during the cleanup window.

**Impact:**
- Null reference errors logged during normal recording stop
- Captures attempted on a stopped engine, causing confusing log entries
- In rare cases, a capture from the stopped session is saved with no associated workflow

---

### 13. URL Polling State Machine Race

**Location:** `src/main/capture/url-tracker.ts:245-273`

**What happens:** `startUrlPolling()` checks if polling is active for the same bundle ID, stops existing polling if the bundle ID changed, then starts a new interval. If called twice rapidly (e.g., two app switches in quick succession), the first call's initial `pollUrl()` (line 262) can complete after the second call has already reassigned `pollingInterval`, corrupting the state machine.

**Significance:** URL tracking is critical for the privacy filter. If URL polling enters an inconsistent state, the privacy filter may not detect that the user navigated to a blocked URL (banking, healthcare, etc.). The URL cache (500ms) provides some protection, but a corrupted polling state means no new URL checks happen at all.

**Impact:**
- URL polling silently stops, so new URL navigations aren't tracked
- Privacy filter misses blocked URLs — sensitive content captured and potentially synced
- Incorrect URL attribution in captures (screenshot shows bank website but URL field shows previous site)

---

### 14. Consecutive Failures Counter Race

**Location:** `src/main/ai/session-ai.ts:1323, 1340, 1378-1387`

**What happens:** `handlePromptAError()` increments `consecutiveFailures`, then potentially resets it to 0 in two different async paths: a `refreshApiKey().then()` callback and a `setTimeout()` callback for the 60-second pause. These two reset paths race against each other and against new error increments.

**Significance:** The consecutive failure counter is the circuit breaker for AI processing. When it reaches 3, AI pauses for 60 seconds to avoid hammering a broken API. If the counter is reset prematurely (by a key refresh completing), the circuit breaker is defeated. If it's reset twice (by both the timeout and the key refresh), the counter underflows to 0 and the next single failure doesn't trigger a pause.

**Impact:**
- Circuit breaker bypassed — AI keeps calling a failing API, burning quota
- Or conversely, circuit breaker over-triggers — AI pauses for 60 seconds on the first failure because the counter is in a bad state
- API rate limiting on the provider side (Gemini) may kick in if the circuit breaker fails, blocking the user entirely

---

### 15. Window Size Shrink/Reset Race (Token Limit Loop)

**Location:** `src/main/ai/session-ai.ts:752-755, 1360-1367`

**What happens:** When a Prompt A call hits a token limit error, `handlePromptAError()` shrinks `currentWindowSize` from 5 to 3 (or 3 to 1). But `processPromptA()` has a `finally` block that resets `currentWindowSize` back to 5 if it's less than the default. The finally block runs after the error handler, undoing the shrink.

**Significance:** Token limit errors happen when the AI context is too large (too many screenshots or too much analysis text). The shrink mechanism is designed to progressively reduce context size until calls succeed. But the finally block's reset creates a loop: shrink to 3, reset to 5, next call hits token limit again, shrink to 3, reset to 5, indefinitely. Each failed call wastes an API request and adds latency.

**Impact:**
- Infinite retry loop — each cycle wastes one API call and ~2-5 seconds
- AI processing effectively stops for long sessions where context has grown large
- API quota consumed rapidly with zero useful output

---

### 16. Concurrent Upload Map Collision

**Location:** `src/main/sync/service.ts:651-697`

**What happens:** If two sync batches contain the same capture (due to finding #5), both build an `uploadMap` with the same capture ID. Both attempt to upload using the same pre-signed S3 URL. The first upload consumes the URL; the second gets an expired/invalid URL error.

**Significance:** This is a downstream consequence of finding #5 (read-then-write gap). The pre-signed URLs are generated per-capture and are single-use. When the second upload fails, the error handler marks the capture as needing retry, but the first upload already succeeded. The capture ends up uploaded once but marked as failed, triggering unnecessary retries.

**Impact:**
- Wasted S3 PUT requests (cost: ~$0.005 per 1000, but adds up)
- Error logs filled with URL expiry errors that mask real issues
- Retry logic kicks in for already-uploaded captures, wasting bandwidth

---

### 17. Cleanup Doesn't Coordinate with In-Flight Syncs

**Location:** `src/main/storage/database.ts:1126-1131` + `src/main/storage/service.ts:117-124`

**What happens:** The cleanup timer (every 6 hours) deletes captures older than 360 days with `sync_status = 'synced'`. But it doesn't check whether the sync engine is currently processing a batch that references those captures. If a capture was just marked 'synced' by an in-flight batch, and cleanup runs at that exact moment, the capture is deleted while the sync engine still holds a reference to it.

**Significance:** In practice, the 360-day retention makes this unlikely for the delete-by-age path. But the storage limit enforcement path (`enforceStorageLimit`) deletes the oldest synced captures regardless of age, and runs whenever storage exceeds the limit. That path is more likely to race with active sync operations.

**Impact:**
- Orphaned entries in the sync_queue table (references deleted captures)
- Sync engine errors when trying to process already-deleted captures
- Database integrity degradation over time (orphaned rows accumulate)

---

### 18. Backup Timer Fires Just Before DB Close on Shutdown

**Location:** `src/main/storage/service.ts:87-100, 106-115`

**What happens:** During app shutdown, `shutdownStorage()` calls `stopBackgroundTasks()` (clears the backup timer interval) then `closeDatabase()`. But if the backup timer fires in the milliseconds before `clearInterval()` executes, `backupDatabase()` starts an async operation. The database is closed while the backup's `.then()` callback is still queued. When the callback executes, it tries to call `updateLocalSettings()` on a closed database.

**Significance:** This is a narrow race window (milliseconds), but it happens on every app quit. Electron's shutdown sequence is not deterministic — the event loop may process queued microtasks between `stopBackgroundTasks()` and `closeDatabase()`. On slower machines or under memory pressure, this window widens.

**Impact:**
- Unhandled exception during shutdown (database closed error)
- `last_backup_at` not updated — next launch may trigger an unnecessary backup
- In extreme cases, the error prevents clean shutdown, leaving the database in WAL mode without a checkpoint

---

### 19. Concurrent IPC Handlers Produce Inflated Storage Metrics

**Location:** `src/main/storage/ipc.ts:124-150`

**What happens:** If the renderer requests storage stats (`storage:get-stats`) while a `storage:save-capture` handler is mid-flight (writing a screenshot to disk), the stats calculation scans the filesystem and counts the partially-written file. The reported storage usage is higher than actual.

**Significance:** Storage metrics drive the UI display and the storage limit enforcement logic. Inflated metrics can trigger cleanup operations that delete synced captures prematurely. The user sees their storage usage jump up and then back down, which is confusing.

**Impact:**
- Storage limit enforcement triggered prematurely, deleting captures that shouldn't be deleted
- UI shows incorrect storage usage, confusing users
- If the partially-written file is later compressed (smaller than raw), the next stats read shows a decrease, creating a "bouncing" storage display

---

### 20. Storage Enforcement Loop Interleaved with New Writes

**Location:** `src/main/storage/service.ts:895-939`

**What happens:** `enforceStorageLimit()` runs a loop: check storage, delete oldest synced captures, re-check storage. But between iterations, the capture engine continues writing new captures to disk. If captures arrive faster than they're deleted, the loop never converges — each iteration deletes some captures but new ones fill the gap.

**Significance:** The capture engine writes at least one capture every 1-10 seconds during recording. The enforcement loop's async deletes take time (file I/O per capture). Under heavy recording activity, the loop can delete captures indefinitely without reducing storage below the limit.

**Impact:**
- Enforcement loop runs much longer than expected, blocking other storage operations
- Captures deleted that shouldn't have been (recent synced captures removed to make room)
- In extreme cases, all synced captures are deleted but storage is still over limit because unsynced captures can't be deleted

---

### 21. Window Destroyed Between isDestroyed() Check and send()

**Location:** `src/main/ipc-handlers.ts:150-154` + `src/main/window-manager.ts:112-114`

**What happens:** `sendToRenderer()` checks `mainWindow && !mainWindow.isDestroyed()` then calls `mainWindow.webContents.send()`. Between the check and the send, the window can be destroyed (user closes the window, app quit sequence). Electron throws "Object has been destroyed" which is unhandled.

**Significance:** This is a well-known Electron race condition. It's especially common during recording stop (which sends multiple IPC events to update the UI) while the user is also closing the app. The crash is usually non-fatal (Electron catches it), but it can interrupt cleanup operations and leave the app in a bad state.

**Impact:**
- Unhandled exception crashes the main process (or logs a scary error)
- IPC events lost during shutdown — renderer doesn't get the final state update
- If the crash interrupts cleanup, the database may not be properly closed

---

### 22. Rapid Start/Stop Recording Creates Duplicate Workflows

**Location:** `src/main/ipc-handlers.ts:544-587` + `src/main/recording-control.ts:92-176`

**What happens:** The `recording:start` IPC handler has no debounce or guard. If the user clicks "Start Recording" rapidly (or if the renderer sends the IPC message multiple times due to a re-render), each call creates a new workflow session. The capture engine's own guard (`if (engineState !== 'idle') return`) prevents duplicate engines, but the workflow session is created before the engine starts.

**Significance:** Workflow sessions are the top-level organizational unit for user data. Duplicate workflows create confusion in the UI (multiple empty workflows), waste database space, and can cause the AI service to initialize multiple times (each workflow triggers a new AI session).

**Impact:**
- Multiple empty workflow records in the database
- AI service starts multiple sessions, each consuming resources
- UI shows duplicate entries in the workflow list
- Cloud sync uploads empty workflows, cluttering the user's history

---

### 23. Question Panel State Race (Main vs Renderer)

**Location:** `src/main/questions/service.ts:513-530` + `src/main/floating-window.ts:175-198`

**What happens:** When a question is ready for the user, the main process expands the floating window (changes bounds) and sends an IPC message to the renderer to display the question content. These are two independent operations with no coordination. The window expands immediately, but the renderer needs time to receive the IPC message, update state, and render.

**Significance:** The user sees an expanded floating window with no content for a brief moment (100-300ms). If questions arrive in rapid succession, the window can show the wrong question — the bounds expand for question A, but the IPC message for question B arrives before A renders.

**Impact:**
- Visual glitch: expanded window with empty or wrong content
- User may answer the wrong question if they click quickly
- Expand/collapse animations are out of sync, creating a janky feel

---

### 24. Auth State Listener Race in Zustand Store

**Location:** `src/renderer/stores/auth-store.ts:409-487`

**What happens:** The auth store listens to multiple IPC channels: `auth:state-changed`, `auth:callback-event`, and `auth:oauth-error`. Each listener calls `useAuthStore.setState()` independently. If multiple IPC events arrive in the same tick, Zustand batches the updates, but intermediate states are visible to React components during rendering.

**Significance:** Auth state drives route guards, API call authorization, and UI display. An inconsistent intermediate state (e.g., `isAuthenticated: false` with `user` still set) causes components to render incorrectly and may trigger API calls with invalid credentials.

**Impact:**
- Auth-gated routes flicker (briefly show login page then dashboard, or vice versa)
- Components read stale `user` data after logout, potentially displaying PII
- API calls initiated during the inconsistent state fail with 401 errors

---

### 25. Rate Limit Check-Then-Increment Not Atomic (DynamoDB)

**Location:** `backend/src/lib/rate-limit.ts:67-219`

**What happens:** Rate limiting uses a two-phase approach: first, a `GetCommand` reads the current count; second, after the request completes, an `UpdateCommand` increments the count. Between the Get and the Update, other concurrent Lambda invocations can also read the stale count and pass the rate limit check.

**Significance:** MCP endpoints are rate-limited per API key on a 24-hour rolling window. The rate limit is the primary defense against API abuse. Because Lambda invocations run concurrently (up to hundreds in parallel), the window between check and increment can be exploited by sending many concurrent requests. Each request sees the pre-increment count and passes.

**Impact:**
- Rate limits are bypassable with concurrent requests
- A single API key can make significantly more requests than the configured limit
- Backend resources (database connections, OpenAI API calls) are consumed beyond expected limits

---

### 26. Task occurrenceCount Direct Assignment Instead of Increment

**Location:** `backend/src/handlers/tasks/batch.ts:86-107`

**What happens:** The task batch upsert sets `occurrenceCount` to the value provided by the client, rather than atomically incrementing the database value. If two concurrent requests both observe `occurrenceCount = 5` and both send `occurrenceCount = 6`, the database ends up at 6 instead of 7.

**Significance:** Task occurrence count is used by MCP search to rank results — more frequent tasks appear higher. Undercounting makes important tasks appear less important. The desktop app sends batch updates at session end, and multiple users (or multiple sessions ending simultaneously) can race.

**Impact:**
- Task frequency statistics systematically undercounted
- MCP search returns less relevant results because frequently-used tasks are ranked lower
- Over time, the undercount accumulates, making the data increasingly inaccurate

---

## Medium Severity

These cause minor data inconsistencies, cosmetic issues, or affect non-critical functionality.

---

### 27. Active Window Poll Completes After Pause

**Location:** `src/main/capture/active-window.ts:450-485`

**What happens:** `startWindowPolling()` calls `pollActiveWindow()` immediately (async), then sets up the interval. If the user pauses recording before that first poll completes, the poll result updates `previousActiveApp` after the pause is in effect. The paused state expects window tracking to be frozen.

**Significance:** The active window is used for privacy filtering (blocking password managers, private browsing). If window state updates after pause, the privacy filter may not activate when it should. The window is narrow (500ms for `getActiveWindow()` to complete) and the impact is limited to the single poll that was already in-flight.

**Impact:**
- One stale window update after pause — minor inconsistency
- Privacy filter could miss blocking a password manager for one capture cycle
- Statistics show incorrect active app for the pause moment

---

### 28. Statistics Mutations from Concurrent Paths

**Location:** `src/main/capture/engine.ts:313-334, 449-459`

**What happens:** The `statistics` object is mutated from two paths: `updateStatistics()` (called per-capture) and the stats update timer (every 60 seconds). Both modify `capturesInLastHour` array and `statistics` properties. While JavaScript is single-threaded, array operations like `.filter()` create new arrays, and the assignment can interleave with reads from the other path.

**Significance:** Statistics are display-only — they're shown in the UI and logged, but don't drive any business logic. The worst case is a temporarily incorrect captures-per-hour count that self-corrects on the next timer tick.

**Impact:**
- UI briefly shows incorrect capture rate
- Log entries contain slightly wrong statistics
- No data loss or functional impact

---

### 29. Pending Answered Questions Splice Race

**Location:** `src/main/ai/session-ai.ts:682, 233`

**What happens:** `processPromptA()` calls `this.pendingAnsweredQuestions.splice(0)` to drain all pending answers into the current AI call. If `onQuestionAnswered()` pushes a new answer between the splice and the AI call being built, that answer is lost — it was pushed to an already-spliced array and won't be included in the next call either.

**Significance:** User answers to AI questions are important context for Prompt A. A lost answer means the AI continues without user clarification, potentially misunderstanding the user's workflow. However, the question will expire after 24 hours anyway, and the AI can re-ask if needed.

**Impact:**
- User's answer to an AI question is silently lost
- AI may ask the same question again (annoying but not harmful)
- Slight degradation in AI understanding quality for the affected session

---

### 30. p-limit Null During Initialization

**Location:** `src/main/ai/session-ai.ts:164-169, 222-226`

**What happens:** `initializeLimit()` is async (loads the p-limit ESM module). If captures arrive before the module loads, `this.limit` is `null`, and `onCapture()` skips the analysis with a warning log. The race window is the time between `start()` being called and p-limit finishing its dynamic import.

**Significance:** p-limit is a small module and dynamic import typically completes in <50ms. The first Prompt A call is delayed by 30 seconds anyway (first call wait), so this race is mostly theoretical — captures that arrive during initialization won't trigger Prompt A regardless. The warning log is the only observable effect.

**Impact:**
- Log warning about uninitialized limit (noise in logs)
- In theory, captures could be missed if p-limit load takes >30 seconds (extremely unlikely)
- No practical impact under normal conditions

---

### 31. Shutdown Flag Set After Services Stopped

**Location:** `src/main/storage/database.ts:157-174` + `src/main/index.ts`

**What happens:** During app cleanup, services (capture, sync, AI) are stopped first, then `markDatabaseShuttingDown()` is called, then `shutdownStorage()` closes the database. But stopped services may still have queued async callbacks that try to access the database. They get "Database is shutting down" exceptions instead of completing gracefully.

**Significance:** The shutdown sequence is mostly correct — services are stopped before the database is closed. But async operations that were started before the stop signal can complete after the shutdown flag is set. These operations get an exception, which is caught and logged, but the operation is lost.

**Impact:**
- Noisy error logs during shutdown
- Last few operations (final stats update, final analysis save) may be lost
- Database is left in a clean state regardless (SQLite handles this), so no corruption

---

### 32. Token Storage Concurrent Read/Write

**Location:** `src/main/auth/token-storage.ts:19-32`

**What happens:** Auth tokens are stored using electron-store, which uses JSON file I/O. If `getStoredSession()` reads the file while `storeSession()` is writing it, the read can get partial JSON. This is unlikely on local filesystems (writes are typically atomic for small files) but possible under heavy I/O load or on network-mounted drives.

**Significance:** Auth tokens are small (<2KB of JSON), and modern filesystems handle small writes atomically. The realistic risk is very low. The main concern is during token refresh, where a read for an API call coincides with a write from the refresh operation.

**Impact:**
- Corrupted session JSON causes auth failure on next read
- Self-correcting: next successful auth refresh overwrites the corrupted file
- Very unlikely under normal filesystem conditions

---

### 33. Sync Status Updates Arrive Out of Order

**Location:** `src/renderer/stores/sync-store.ts:85-115`

**What happens:** The sync engine sends status updates via IPC. If two updates are sent in quick succession (e.g., `pending=50` then `pending=55`), IPC delivery order is not guaranteed. The renderer may process `pending=55` first, then `pending=50`, showing the user a decreasing count that looks like sync progress reversed.

**Significance:** IPC in Electron is generally ordered (same channel, same sender), so this race is mostly theoretical. It becomes more likely if status updates are sent from different code paths (sync tick vs. network reconnect) that interleave.

**Impact:**
- UI shows briefly incorrect sync status (cosmetic)
- User may think sync is regressing and manually trigger a retry
- No data loss or functional impact

---

### 34. User Auto-Creation TOCTOU (Backend)

**Location:** `backend/src/lib/auth.ts:132-171`

**What happens:** `getUserIdFromSub()` checks if a user exists (`findUnique`), then creates one if not found. Two concurrent Lambda invocations for the same new user can both find no existing user and both attempt to create, causing a P2002 unique constraint violation on the second attempt.

**Significance:** This only happens on a user's very first API call (when their database record doesn't exist yet). After the first successful creation, all subsequent calls find the existing record. The P2002 error is unhandled, causing a 500 response. But the user's record was created by the first request, so retrying the failed request succeeds.

**Impact:**
- One-time 500 error on first API call for new users
- Automatic retry (desktop app retries on 500) resolves the issue
- User experiences a brief delay on first sync after account creation

---

### 35. Question Create Idempotency Not Atomic (Backend)

**Location:** `backend/src/handlers/questions/create.ts:43-81`

**What happens:** The question creation endpoint checks if a question with the given ID exists, then either updates or creates it. Two concurrent sync requests for the same question can both find it missing and both attempt to create, causing a unique constraint violation.

**Significance:** Questions are synced from the desktop app to the cloud for the MCP ask/answer flow. Concurrent syncs are rare (the sync engine serializes requests), but can happen during network reconnection bursts. The P2002 error causes a 500 response, but the question was created by the first request.

**Impact:**
- Occasional 500 error during question sync
- Question is still created successfully (by the winning request)
- Retry logic in the sync engine resolves the issue automatically

---

### 36. Duplicate Embedding Generation on Concurrent Requests (Backend)

**Location:** `backend/src/handlers/tasks/batch.ts:150-179`

**What happens:** When tasks are synced in a batch, embeddings are generated for each task. If two concurrent batch requests include the same task, both generate embeddings independently. The second set of embeddings overwrites the first in the database.

**Significance:** OpenAI embedding generation costs money (~$0.00002 per embedding). Duplicate generation wastes API calls but produces identical results (embeddings are deterministic for the same input). The cost is negligible per occurrence but can add up if batch syncs are frequently duplicated.

**Impact:**
- Unnecessary OpenAI API costs (small per occurrence)
- No data inconsistency (embeddings are deterministic)
- Slight increase in Lambda execution time for redundant work

---

## Top 5 Recommended Fixes

These fixes address the highest-impact issues and often resolve multiple findings at once.

### 1. Atomic Sync Batch Fetch+Mark

**Resolves:** #5 (read-then-write gap), #16 (upload collision), partially #6 (stuck captures)

Combine `getNextSyncBatch()` and `markBatchAsSyncing()` into a single SQLite transaction that atomically selects pending captures and updates their status. This eliminates the window where two sync ticks can grab the same batch.

```typescript
// Instead of two calls:
const { captures } = getNextSyncBatch(batchSize)
markBatchAsSyncing(captureIds)

// Single atomic operation:
const { captures } = getAndMarkNextSyncBatch(batchSize)
```

### 2. Token Refresh Lock (Promise Deduplication)

**Resolves:** #9 (sync API client), #4 (AI service), partially #14 (failure counter)

Add a `refreshPromise` guard so only one token refresh runs at a time. All concurrent callers await the same promise.

```typescript
private refreshPromise: Promise<boolean> | null = null

private async tryRefreshToken(): Promise<boolean> {
  if (this.refreshPromise) return this.refreshPromise
  this.refreshPromise = this.doRefresh()
  return this.refreshPromise.finally(() => { this.refreshPromise = null })
}
```

Apply the same pattern to both `api-client.ts` (Supabase tokens) and `session-ai.ts` (AI API key).

### 3. Recording Start/Stop Guard + Callback Ordering

**Resolves:** #22 (duplicate workflows), #1 (callback registration), #12 (callback mutations), #11 (captureInProgress)

Add a lock flag in the recording IPC handler and fix the start/stop ordering so callbacks are registered before event detection starts and cleared after it stops.

```typescript
let isTransitioning = false

ipcMain.handle('recording:start', async (_event, payload) => {
  if (isTransitioning) return { success: false, error: 'Recording state is transitioning' }
  isTransitioning = true
  try {
    return startRecording(payload)
  } finally {
    isTransitioning = false
  }
})
```

### 4. Await Backup + Fix Shutdown Ordering

**Resolves:** #7 (backup corruption), #8 (no storage check), #18 (backup vs close), #31 (shutdown flag)

Make `backupDatabase()` async and await it. Set the shutdown flag before stopping services. Add a pre-flight storage check in `saveCapture()`.

```typescript
export async function backupDatabase(): Promise<boolean> {
  const database = getDatabase()
  await database.backup(backupPath)
  updateLocalSettings({ last_backup_at: Date.now() })
  return true
}
```

### 5. Coordinated Logout Sequence

**Resolves:** #10 (logout during recording), partially #9 (token refresh), #24 (auth store race)

Before clearing tokens, stop all active subsystems and wait for in-flight operations to complete.

```typescript
export async function signOut(): Promise<void> {
  // 1. Stop capture engine (no new captures)
  if (isRecording()) stopRecording()

  // 2. Pause sync and wait for in-flight uploads
  await getSyncService().pause()

  // 3. Stop AI processing
  stopAISession()

  // 4. Now safe to clear auth
  await getSupabaseClient().auth.signOut()
  await clearSession()
}
```
