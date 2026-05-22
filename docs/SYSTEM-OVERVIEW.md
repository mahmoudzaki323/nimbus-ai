# Nimbus System Overview

Nimbus is a background screen recorder designed to capture user workflows for AI agent consumption. It continuously records screenshots, tracks application context, and uses AI to build semantic understanding of how and why users perform tasks.

---

## What Nimbus Does

Nimbus watches what you do on your computer and teaches AI agents how to replicate your workflows. It captures screenshots, understands what you're doing in real-time using AI, and organizes your activity into reusable task patterns with platform knowledge.

When you start recording, Nimbus:
1. Captures screenshots at regular intervals and on user events (clicks, keypresses, app switches, URL changes)
2. Sends each screenshot to the Gemini AI model for real-time analysis
3. Builds a rolling understanding of what you're doing and why
4. When you stop recording, organizes the session into structured tasks, steps, and platform knowledge

AI agents can then query this knowledge via the MCP API to learn how to perform tasks on your behalf.

---

## Authentication and Account Security

Nimbus uses Supabase Auth for identity with:
- Email/password sign-up and sign-in
- Email verification and password recovery emails
- Google OAuth sign-in (system browser + deep-link callback)

Desktop auth callbacks are handled through the custom protocol `nimbus://auth/callback` in the Electron main process. Callback parsing is strict (`nimbus://auth/callback` host/path only), and OAuth callbacks (code/token-based) are validated against a one-time `state` value captured from the outbound Supabase auth URL before browser launch. Email-link callbacks (for example `type=signup`/`magiclink`) do not require OAuth `state`, so verification/recovery links are not incorrectly rejected. After callback processing, main emits an auth callback event (`oauth`, `recovery`, `email_change`, or `unknown`) so the UI can route correctly; auth state is broadcast for sign-in callbacks that establish a session (`oauth` and token-hash `unknown` callback flow).

For reliability, callback flow is buffered in main process memory and can be consumed by renderer on startup. This prevents losing recovery/email-change context when a deep link is opened before renderer listeners attach (cold launch edge case).

### Password Recovery (Production Flow)

1. User requests reset from "Forgot password".
2. Supabase sends email with a recovery link that returns to `nimbus://auth/callback`.
3. Nimbus establishes the recovery session from callback tokens.
4. UI routes to in-app reset form.
5. User sets a new password in-app.
   - Recovery form enforces the same password policy as sign-up (8+ chars, uppercase, lowercase, number) with a live checklist.
   - Sign-up, recovery, and in-app change-password forms share the same live password checklist, live password-match indicator, and mismatch highlighting on the confirm-password field.
6. Nimbus signs out and requires fresh sign-in with the new password.

### Password Change (Secure Change Enabled)

Nimbus uses Supabase secure password-change flow:
1. User enters current password in Settings.
2. Nimbus verifies current password and requests Supabase reauthentication (email OTP/nonce).
   - Current-password verification runs through an isolated auth client so failed checks do not disturb the active app session.
   - The verification path does not perform a sign-out operation, avoiding accidental session invalidation.
   - For social-only accounts (no email/password provider), current-password verification is skipped and the flow relies on the Supabase reauthentication nonce challenge.
3. User enters nonce from email.
4. User enters new password.
5. Nimbus calls `updateUser` with `password + nonce`.
6. If current password is wrong, the dialog stays open and shows inline red error text.
   - Password dialog close events are ignored while a password-change request is in flight, and action buttons are non-submit buttons to avoid accidental modal dismissal.
   - In-session account security actions (password/email change) use local component loading state instead of global auth-route loading state, so protected routes do not remount during these actions.

This avoids immediate password mutation without an inbox challenge.

### Email Change (Secure Change Enabled)

From Settings:
1. User enters new email + current password.
2. Nimbus verifies current password.
3. Nimbus requests `updateUser({ email })` with redirect to `nimbus://auth/callback`.
4. Supabase secure email-change flow sends confirmation to both old and new addresses.
5. On completion callback, Nimbus refreshes auth user state in-app.

---

## Recording Flow

### Starting a Recording

Recording starts instantly with zero friction — no naming dialog, no prompts. Clicking "Start Recording" (Dashboard), "New Session" (Library), or using any other entry point begins recording immediately. The session is assigned a default timestamp name like "Workflow 1:45 PM" and marked as auto-named. After recording ends, Prompt B auto-renames the session based on AI analysis (see "Session Auto-Naming" below). Users can manually rename at any time.

When you start recording from Dashboard, Library, Tray, Mini Panel, or Cmd+Shift+R:
1. Nimbus creates a new local workflow session with a timestamp-based default name (or reuses an ongoing paused session)
2. The session is marked as auto-named in an in-memory tracker
3. The capture engine enters `recording` state (start or resume)
4. The in-memory AI session is started if not already recording, reusing the same workflow session ID to avoid creating duplicate records
5. If a previous in-memory AI workflow is still marked `processing`, Nimbus starts a fresh session instead of blocking the new recording start
6. The floating mini panel is shown automatically when recording begins
7. The AI service waits 30 seconds before its first analysis call, to accumulate initial context
8. If startup fails partway through (for example, AI session initialization fails), Nimbus rolls capture state back to its previous state and removes any workflow session that was just created for that failed start
9. Session completion/error updates are correlated to the correct workflow session ID, so a late completion from an older processing session does not overwrite a newly started recording session
10. Session lifecycle IPC events (`session:started`, `session:processing`, `session:completed`, `session:error`) carry explicit `sessionId` payloads, and renderer state updates are scoped to that ID
11. Processing-session backlog is bounded in memory with timeout/eviction safeguards; stale processing sessions are marked as errored instead of accumulating indefinitely
12. If resume fails, Nimbus returns capture to `paused` instead of leaving it in a partially resumed state

Power transitions (lock/suspend/wake) use the same coordinated recording control path:
1. On lock or suspend, Nimbus pauses recording through the orchestrator
2. On wake/active, Nimbus only auto-resumes if Nimbus initiated the pause
3. Auto-resume failure is surfaced and does not silently force a state change

### During Recording

```
Capture triggered (every 3s, on click, keypress, app switch, URL change)
  -> Screenshot saved to local SQLite (linked to the active session via both task_session_id AND workflow_id)
  -> Screenshot queued for S3 upload (existing sync engine)
  -> Persisted capture reference sent to Session AI Orchestrator

Session AI Service calls AI model (Prompt A)
  First call: 30s after session start, all captures so far
  Subsequent: every 5 non-duplicate captures, last 5 screenshots + all prior analyses
  -> Analysis saved locally + queued for sync
  -> If question generated -> stored + shown to user
```

Each capture records:
- Screenshot image (WebP, compressed)
- Active application (bundle ID, name, window title)
- Active URL (if in a browser)
- What triggered the capture (click, keypress, app switch, URL change, periodic)
- Mouse position and keyboard modifiers
- Screen dimensions (actual display dimensions from Electron screen API)
- Screenshot hash (MD5 hash of screenshot buffer for content identification)

Captures are assigned monotonic positions atomically at the database level within each workflow to prevent race conditions during high-frequency capture scenarios. The position assignment uses a retry mechanism with exponential backoff for collision handling.

### Stopping a Recording

Sessions are capped at 40 minutes. When this limit is reached, Nimbus automatically stops the recording, runs the standard session-end flow (Prompt B), and notifies the user via a native OS notification and an in-app toast. Paused time counts toward the 40-minute limit because the session remains allocated. The user can immediately start a new recording session afterward.

When you click Stop Recording (or the 40-minute auto-stop triggers):
1. Nimbus runs a coordinated stop flow used by Dashboard, Floating Mini Panel, and Tray:
   - Stops the capture engine (if it is recording or paused)
   - Ends the active local workflow session
   - Signals Session AI Orchestrator to complete the session
2. Workflow status changes to `processing`
3. Session AI makes one final Gemini call (Prompt B) with accumulated analyses and answered questions. Prompt B calls Gemini directly from the desktop (not through the backend proxy) because API Gateway has a hard 29-second timeout and Prompt B can take 30-90s for complex sessions. The direct key is fetched from `GET /config/ai-key` and cached in memory for 24 hours. If the direct key is unavailable, Prompt B falls back to the proxy
4. Prompt B organizes the session into tasks, steps, platform knowledge, and workflow summary
5. All results are saved locally and synced to the cloud
6. Workflow status changes to `completed` (or `error` with explicit reason)
7. On startup, workflows left in `processing` or `recording` state are recovered via the workflow recovery state machine. Workflows stuck in `recording` (from force quit/crash where `stopRecording()` never ran) are first transitioned to `processing` with `ended_at` set, then recovered normally. Recovery detects whether the workflow has analyses (can run Prompt B completion) or is missing analyses (cannot recover — marked as `error` with clear message instead of using fake data). Unrecoverable workflows are marked `error` with deterministic recovery errors explaining why recovery failed. Recovery defers if a recording is currently active (to avoid clobbering the active session's AI service state) — deferred workflows stay in `processing` and are recovered on next launch.
8. Recovery fails closed if partial Prompt-B artifacts are already present while workflow status is still `processing` (for example existing `task_executions` rows). Nimbus marks the workflow `error` instead of silently forcing `completed`, preventing hidden duplicate/partial intelligence state.

### Quota Enforcement on Recording

Recording requires AI to analyze captures — without AI, recordings produce unusable data. The system enforces monthly AI usage limits at two points:

**Pre-recording check**: When a user attempts to start recording (from Dashboard, Floating Panel, Tray, or keyboard shortcut), the `recording:start` IPC handler checks a cached quota status synchronously — no network call is made at recording start. The cache is refreshed at app startup, after each recording session stops, and whenever the AI key manager or usage handler detects a quota change. Since quota only changes when a session ends (new usage is recorded), the cache is always up-to-date. If exceeded, recording is blocked and the user sees an "Out of AI Usage" dialog showing when their usage resets and offering an upgrade to Pro (for free-tier users). If the user is offline or unauthenticated, the cache defaults to not-exceeded — the backend proxy will enforce the limit anyway.

**Mid-recording detection**: If quota is exceeded while recording is active (e.g. the user started near their limit), the backend AI proxy returns HTTP 429 with `error: 'quota_exceeded'`. The session AI orchestrator recognizes this as a distinct `AIQuotaExceededError` (not a regular rate limit), pauses AI processing, and broadcasts `usage:quota-exceeded` via IPC. The renderer auto-stops the recording and shows the same "Out of AI Usage" dialog.

**Quitting mid-recording**: If the user quits the app while recording is active, the `before-quit` cleanup calls `stopRecording()` (which fires Prompt B asynchronously) then awaits Prompt B completion with a 15-second timeout. If Prompt B finishes in time, the session is fully finalized with tasks/steps/platforms before the app exits. If it times out, the workflow stays in `processing` state and is recovered on next launch. This properly ends the workflow session in SQLite (sets `ended_at`), so on next launch the app does not show a stale "still recording" state. For force quit/crash scenarios where `stopRecording()` never runs, recovery on next launch detects workflows stuck in `recording` state, transitions them to `processing`, and runs Prompt B.

**Graceful async shutdown**: The `before-quit` handler uses `event.preventDefault()` to delay Electron's quit until async cleanup completes. This ensures in-flight sync ticks and other async operations finish before the SQLite database is closed, preventing a native mutex crash (`uv_mutex_destroy` on a locked mutex in better-sqlite3). The shutdown sequence first stops all services and their background timers (sync, questions, AI, auto-updater, analytics), then unregisters IPC handlers, then marks the database as shutting down, and finally closes it. The `shuttingDown` guard in the database module causes `getDatabase()` to throw immediately, so any stray callbacks after the mark fail fast instead of racing with `db.close()`. The `initDatabase()` function resets the shutdown flag, enabling proper hot-reload during development. After async cleanup finishes, `app.quit()` is re-called to proceed with the actual quit. Storage IPC handlers that the renderer may call during the brief shutdown window (workflow session list, active session, captures, settings, metrics) catch the "shutting down" error and return safe defaults (empty arrays, null) instead of propagating it to the renderer.

---

## AI Processing

All AI processing happens on the desktop in the Electron main process. The cloud does zero AI processing — it's storage only.

**Model configuration:** Each AI call type (Prompt A, Prompt B, Chat) can use a different model. Model names are stored in AWS SSM Parameter Store and served via `GET /config/ai-models`. The desktop fetches the config on startup and refreshes every 5 minutes, allowing model swaps without shipping a new build. Falls back to hardcoded defaults if the backend is unreachable.

### Prompt A: Real-Time Understanding

Called during recording, once every 5 non-duplicate captures (after the initial 30-second warmup). The system prompt opens with a Nimbus preamble explaining the system's purpose, that observations feed a knowledge base queried by AI agents via MCP, and why specificity matters — giving the model context about how its output is used downstream.

**What Gemini receives:**
- Last 5 screenshots as images (base64-encoded WebP)
- Metadata for each screenshot (app, URL, trigger type, mouse position, screen dimensions)
- All prior Analysis responses from this session
- Any questions the user answered since the last call, placed inline directly after the analysis that generated each question (questions without a matching analysis fall back to a separate section at the end)
- The user's question mode preference (one line in the system prompt)

**What Gemini returns:**
- A focused, log-entry-style observation of what is happening RIGHT NOW on screen (not a re-summary of the whole session). Each analysis describes only what changed since the last one — specific actions, UI elements, platform transitions, and immediate intent.
- Confidence score (0.0 to 1.0)
- Whether the user shifted to a clearly different task or context (not minor navigation within the same task)
- Optionally: a question for the user (with suggested answers)

**Concurrency:** Only one AI call runs at a time. If captures arrive while a call is in-flight, they queue and are included in the next call. Screenshot loading yields to the event loop between each image (`process.nextTick`) so that base64 encoding (50-150ms per image) doesn't block the main thread continuously.

**Deduplication:** The capture engine uses perceptual hashing (dHash) to skip visually similar frames before they reach AI or storage. Screenshots are resized to 9x8 via Electron's built-in `nativeImage` and converted to grayscale, producing a 64-bit gradient hash. Frames within the configurable similarity threshold (default 95%, i.e., max 3 differing bits out of 64) compared against the last 10 frames within a 10-second window are skipped. The AI service has a secondary dedup gate comparing the MD5 content hash of the previous analyzed capture.

### Prompt B: Session Organization

Called once when recording stops, and optionally re-run after all questions are resolved. **Prompt B calls Gemini directly from the desktop** (not through the backend proxy) because API Gateway has a hard 29-second timeout and Prompt B can take 30-90s for complex sessions. The desktop fetches a Gemini API key from `GET /config/ai-key` at startup (cached 24h in memory, not on disk). If the direct key is unavailable, Prompt B falls back to the proxy. The system prompt includes a Nimbus preamble explaining the knowledge base structure (tasks with steps, platforms with knowledge), that downstream AI agents consume this output via MCP tools, and guiding the model to write actionable, specific descriptions.

**What Gemini receives:**
- A **Screenshot Index** listing per-capture metadata for every screenshot in the session — one line per capture showing position number, elapsed time, app name, bundle ID, window title, URL, and trigger type. This gives Prompt B the context it needs to assign accurate `capture_position` values to steps.
- All Analysis responses (the complete chain of Prompt A outputs) from the session, each annotated with:
  - Correct screenshot range (e.g., "screenshots 18-22") derived from the actual capture IDs that went into that Prompt A call
  - Per-analysis platform metadata: `[Apps: com.google.Chrome, com.microsoft.VSCode | URLs: https://github.com/org/repo]` — deduplicated bundle IDs and URLs extracted from the captures for that analysis
- All questions asked and answered during the session, placed inline after the analysis that generated each question (unmatched questions appear in a separate section at the end)

**What Gemini returns:**
- A short `title` (max 4 words) used for session auto-naming
- Session summary
- Identified tasks with descriptions written for AI agent consumption
- Steps within each task (natural language narratives, not mechanical action objects)
- Platform knowledge (how apps and websites work)
- Confidence levels for each task identification

**Prompt B Re-run:** When recording stops, Prompt B usually runs with few or no answered questions (since questions are still pending). Once ALL questions for a completed workflow are resolved (answered, expired, or dismissed), Nimbus automatically re-runs Prompt B with the user-provided answers included. This produces significantly better task/step/platform output. Guards: the workflow must be completed and within 7 days of completion, and each workflow gets at most one re-run (tracked by `prompt_b_rerun` flag). The re-run reconstructs session state from the database and uses the existing task/platform matching logic to update (not duplicate) records.

### Session Auto-Naming

After Prompt B completes, Nimbus automatically renames sessions that still have their default timestamp name (i.e., the user hasn't manually renamed them during recording). Prompt B returns a `title` field (max 4 words) specifically for session naming. The auto-name logic is simple:
- **`title` present** → uses the title as the session name (truncated to 60 chars if needed)
- **`title` empty or missing** → keeps the original timestamp name (e.g., "Workflow 1:45 PM")

An in-memory `Set<string>` (`auto-name-tracking.ts`) tracks which sessions were auto-named at start. When a user manually renames a session (via the floating panel or library list), it's removed from this set so Prompt B won't overwrite the user's choice. The tracking is cleared after Prompt B processes each session.

### Task Matching (Post-Prompt B)

After Prompt B generates tasks, each task name is matched against existing tasks in the local database using a three-tier approach:

1. **Exact match** (case-insensitive): `LOWER(name) = LOWER(new_name)` — instant, free
2. **Substring match**: checks if one name contains the other (e.g., "Code Review" matches "Code Review on GitHub") — instant, free
3. **Semantic match** (AI-powered): if tiers 1-2 fail, all unmatched task names from the session are sent in a single batched AI call that determines whether they describe the same activity as any existing task (e.g., "Review pull request" = "Code review on GitHub"). The AI returns a confidence score per match; only matches above 0.8 confidence are accepted. Falls back to creating new tasks if the AI call fails.

When a match is found (at any tier), the existing task's `occurrence_count` is incremented, its description and confidence are updated, and a new `task_execution` is created under the existing task. When no match is found, a new task record is created with `occurrence_count = 1`.

### Platform Knowledge Updates

When Prompt B identifies a platform that already exists in the database, a separate small Gemini call merges the new observations into the existing knowledge text.

### AI Provider Selection

Nimbus supports two AI providers. The active provider is configured via the `AI_PROVIDER` env var. When unset or invalid, the code defaults to **Grok**.

| Provider | `AI_PROVIDER` value | Model | Base URL | Rate limit | Pricing (input / output per 1M tokens) |
|----------|-------------------|-------|----------|-----------|----------------------------------------|
| **xAI Grok (default)** | `grok` | `grok-4-1-fast` | `https://api.x.ai/v1` | 480 req/min | $0.20 / $0.50 |
| Google Gemini | `gemini` | `gemini-3-flash-preview` | `https://generativelanguage.googleapis.com/v1beta/openai/` | 1000 req/min | $0.50 / $3.00 |

The AI client uses the OpenAI SDK compatibility layer — the same `OpenAI` client class with each provider's `baseURL`, `model`, and `apiKey` values.

**Env vars:**
- `AI_PROVIDER` — `"grok"` (default) or `"gemini"`
- `GEMINI_API_KEY` — Google AI API key (when using Gemini)

### AI Configuration

| Setting | Value |
|---------|-------|
| Temperature | 0.3 |
| Max retries | 3 (exponential: 1s, 2s, 4s) |
| Pause after repeated failure | 60 seconds |
| Token limit window shrinking | 5 → 3 → 1 screenshots; resets to 5 on success |

### API Key Provisioning (Proxy Mode -- C-7)

The Grok AI API key is stored as a SecureString parameter in AWS SSM Parameter Store (`/nimbus/{stage}/grok-api-key`). Gemini supports up to **10 API keys** for round-robin load distribution (`/nimbus/{stage}/gemini-api-key`, `/nimbus/{stage}/gemini-api-key-2`, ... `/nimbus/{stage}/gemini-api-key-10`). Each Gemini key should be from a separate Google Cloud project to get independent rate limit quotas (RPM, TPM, RPD). Keys **never leave the backend**.

**Proxy mode (default, secure):**
1. Desktop app sends AI analysis requests to `POST /ai/proxy` on the backend
2. For Gemini: the proxy round-robins across all configured keys (1-10). If a key returns 429 (rate limit) or 5xx, the proxy automatically fails over to the next key. For Grok: single key as before.
3. The backend Lambda handler fetches the selected API key from SSM (with 5-minute in-memory cache per path)
4. Backend forwards the request to the AI provider using the key
5. Backend returns the AI provider's response to the desktop app
6. The desktop app never sees, stores, or handles the raw API key

The proxy handler enforces:
- JWT authentication (same as all other endpoints)
- Per-user rate limiting (60 requests/minute) via DynamoDB-backed distributed counters (`enforceRateLimit`), enforced globally across all Lambda instances. Rate limit headers (`X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`) are included in responses.
- Monthly usage quota check before forwarding (via shared `getUsageQuota()` helper in `backend/src/lib/quota.ts`)
- Input validation via Zod schema (model, messages, temperature, response_format)
- 5MB request payload size limit (prevents oversized image payloads from causing Lambda OOM)
- 120-second Lambda timeout (AI calls can be slow with large image payloads)
- Gemini key failover: 429/5xx → try next key; 400/401/403 → fail immediately; all keys exhausted → 502

**Fallback chain:** Proxy mode (default) -> env var fallback (`GROK_API_KEY` / `GEMINI_API_KEY` on desktop for local development) -> error.

All components that make AI API calls obtain access through `AiKeyManager`, which handles provider-aware key sourcing and proxy mode switching. In proxy mode, the `AIProxyClient` (a drop-in replacement for `AIClient`) routes all `analyze()` calls through the `SyncApiClient.proxyAiRequest()` method instead of calling the AI provider directly.

---

## Data Model

### Workflow

A complete recording session from Start to Stop. Contains all captures, analyses, task executions, and questions from that session. A single workflow can contain multiple tasks. Deleting a workflow cascade-deletes all captures, analyses, task executions, questions, and steps. Tasks and Platforms are NOT deleted (they're global, reusable entities). S3 screenshots and OpenSearch analysis documents are cleaned up asynchronously.

### Capture

A single screenshot with metadata collected at capture time. Captures are raw data — no processing results live here. The AI's understanding lives in the Analysis model, and the organized task structure lives in TaskExecution/Step.

### Analysis

A single Prompt A response — what the AI understood at one moment during the workflow. Contains the full raw AI response (source of truth) and extracted fields for querying (understanding narrative, confidence, whether understanding changed). The complete chain of analyses is sent to Prompt B for task organization.

### Task

A reusable pattern — not a one-time event. "Submit homework on Canvas" is one Task even if performed 15 times. The AI creates and refines tasks at the end of each workflow. The `description` field is a playbook-style narrative: the reusable procedure, instance-specific details separated out, prerequisites, completion criteria, and non-obvious gotchas.

### Agent Notes

Notes attached to a task that help future AI agents avoid pitfalls and save time. Both agents (via the `nimbus_add_task_note` MCP tool) and users (from the desktop UI) can create notes. Each note is plain text (max 1000 chars) with a `source` field indicating who wrote it (e.g. "claude-desktop", "cursor", or "user"). Notes are stored locally in SQLite and synced bidirectionally with the cloud: user-created notes upload to PostgreSQL via the sync service (`syncAgentNotes()`), and cloud-created notes (from MCP agents) are fetched on-demand when viewing a task detail. Users can delete notes from the TaskDetail view; agents are write-only. A maximum of 10 notes per task keeps them high-value. Notes appear in `nimbus_get_task` responses before executions so agents see tips immediately.

### TaskExecution

A specific instance of performing a task within a specific workflow. "On January 15th, the user submitted their CS101 homework" is one TaskExecution of the "Submit homework on Canvas" Task.

### Step

A single action within a task execution, described as a natural language narrative for AI agent consumption. Not `{type: "click", target: "button"}` but rather "Clicked the Submit button after attaching the file."

### Platform

An app or website the user works with, accumulating knowledge over time. Platform knowledge focuses on how to navigate the UI and what's specific to this user's setup — their projects, teams, custom views, naming conventions, and workspace layout. For internal or uncommon tools, it also covers how the platform works in general. Knowledge is free-form AI-generated text that gets richer with each workflow.

### Question

Questions come from two sources:
1. **Local (Prompt A):** AI-generated clarification questions linked to workflows, analyses, and the triggering capture frame. Generated in real-time during recording. Each question stores a `capture_id` referencing the last capture for UI context.
2. **Cloud (MCP agents):** Questions created by AI agents via `nimbus_ask_user`. These have no workflow or capture association. The desktop app polls `GET /questions/pending` every 10s via the cloud poll loop, inserts new cloud questions into local SQLite, and shows them to the user with a native notification. When the user answers or dismisses a cloud question, the response is synced back to the cloud via `PUT /questions/:id` so the agent can retrieve it via `nimbus_get_question_status`.

Each question has a `source` field (`'local'` or `'cloud'`) to distinguish its origin.

### Relationships

```
User
+-- workflows[]          -> all recording sessions
+-- tasks[]              -> all identified task patterns
+-- platforms[]          -> all apps/websites they use
+-- questions[]          -> all AI questions

Workflow (recording session)
+-- captures[]           -> all screenshots
+-- analyses[]           -> all real-time AI analyses
+-- taskExecutions[]     -> tasks identified at session end
+-- questions[]          -> questions asked during session

Task (reusable pattern)
+-- executions[]         -> every time this task was performed
+-- platforms[]          -> apps/websites involved (many-to-many)
+-- agentNotes[]         -> tips from agents and users (max 10)

TaskExecution (one instance of a task)
+-- steps[]              -> ordered actions taken
+-- task                 -> the abstract pattern
+-- workflow             -> the recording session

Platform (app/website knowledge)
+-- tasks[]              -> tasks that use this platform
+-- taskExecutions[]     -> specific executions on this platform
```

### Migration Reliability

Schema cleanup migrations that remove deprecated `sequences` models must drop `captures_sequence_id_fkey` and related `sequence_id` columns before dropping the `sequences` table. This keeps Prisma shadow-database replay deterministic during `prisma migrate dev`.
Schema history also needs explicit migrations for app-level fields such as `workflows.name` and Stripe subscription columns on `users` (`stripe_customer_id`, `stripe_subscription_id`, `subscription_updated_at`) so Prisma drift checks stay aligned across developer databases.

---

## Platform Knowledge

Platform knowledge is one of the key design insights in Nimbus. It captures how to navigate a platform's UI and what's specific to this user's instance — their configuration, projects, teams, workspace layout, and organization-specific details. For well-known platforms, generic descriptions are skipped in favor of user-specific details. For internal or uncommon tools, both general and user-specific knowledge is captured.

An agent asked to "check my grades on Canvas" might never have seen that exact task recorded. But if it knows how to navigate this user's Canvas instance (from other recordings like homework submissions), it can figure it out.

### How Knowledge Accumulates

1. First workflow on a new platform: Platform record created with initial observations
2. Subsequent workflows: Existing knowledge is merged with new observations via a small Gemini call
3. After many workflows: The knowledge becomes a comprehensive guide to using that platform

### Browser Resolution

Browsers (Safari, Chrome, Firefox, Edge, Brave, Arc, Opera) are treated as containers, not platforms. When Prompt B returns a browser as a platform, the system resolves it to the actual website(s) viewed:

1. Prompt B is explicitly instructed to identify websites by URL/domain, not browsers
2. As a safety net, post-processing detects platforms with browser bundle IDs and replaces them with website platforms derived from the session's capture URLs
3. If multiple domains were visited in the browser during a task, each becomes a separate website platform
4. If no URLs are available (URL extraction failed), the browser platform is skipped entirely

### Platform Matching

When Prompt B identifies platforms, they're matched against existing records by:
1. Bundle ID match (exact, excluding browser bundle IDs): `com.microsoft.VSCode` -> existing "VS Code" platform
2. Domain match (normalized): `canvas.university.edu` -> existing "Canvas LMS" platform
3. Name similarity (fuzzy): "Canvas" matches "Canvas LMS"

If no match, a new Platform record is created. When a match is found, the incoming platform's identifiers (bundle IDs, domains) are merged into the existing record's identifiers.

### Platform Deduplication

After all Prompt B platforms are processed, a deduplication pass runs using actual capture data:
1. Each platform's identifiers are enriched with real bundle IDs and URLs from the session's captures (matched by platform name to `activeApp.name`)
2. Platforms sharing any bundle ID or normalized domain are grouped as duplicates
3. For each duplicate group, the oldest platform (by `first_seen_at`) is kept, knowledge is merged via AI, join records are re-pointed, and duplicates are deleted

This handles cases where the AI produces different names for the same app (e.g., "VS Code" vs "Visual Studio Code") — even if name matching fails, the capture-derived bundle IDs reveal they're the same platform.

---

## Question System

The AI generates clarification questions in real-time during recording as part of its Prompt A response. Questions use 3 modes controlled in Settings > General > Question Mode:

| Mode | Behavior |
|------|----------|
| **Curious** | Only asks when persistent uncertainty across multiple screenshots can't be resolved by inference. Prefers inferring over asking. |
| **Interactive** | More willing to ask for clarification. Conversational but not excessive. |
| **Off** | Never asks questions. Always infers on its own. |

The mode is injected as a single instruction line in the Prompt A system prompt. Before asking any question, the AI must pass it through a pre-flight filter: is the answer actually ambiguous (not deducible from file names, URLs, or visible UI)? Is it about sustained activity (not a brief window switch)? Is it about current intent (not future steps)? Would the answer change the task write-up? Has the AI already answered it in a prior analysis? A question that fails any filter is suppressed.
Question mode is persisted in main-process local settings (`question_mode`) and re-read by the analyzer at runtime, so changing Settings > General > Question Mode applies to upcoming analyses without restarting the app.
If preload/main IPC isn’t available at first renderer tick, question-mode hydration retries automatically until settings are retrieved.

Questions are delivered from the desktop AI engine to the renderer via IPC events (`questions:new`, `questions:updated`) in real-time. They appear in the floating recorder panel during recording and on the dedicated Questions page. The sidebar badge shows the pending count across all pages. There is no global floating question popup on the dashboard or other pages — questions are managed exclusively through the Questions page.
When all questions for a completed workflow are resolved (answered, expired, or dismissed), a Prompt B re-run is triggered automatically — answering, dismissing, or expiring the last pending question for a workflow kicks off the check.
Question statistics and pending counts are refreshed after answer/dismiss/snooze actions so page totals reflect the latest state immediately.
Snoozed questions are excluded from the pending queue and pending-count statistics until `snoozed_until` elapses.
Question IPC reads/writes are user-scoped to the authenticated account, and answer/dismiss/snooze transitions use atomic pending-state updates to prevent double-submit races.
Prompt-A generated clarification questions are stored with the authenticated `user_id`, so they are visible to the correct account under scoped question queries.
Expiration logic respects snooze windows; a pending question is not auto-expired while `snoozed_until` is still in the future.
Each question is linked to the specific capture frame that triggered it (`capture_id`). When the user expands a question in the Questions page, the screenshot from that capture is loaded and displayed above the suggested answers, giving the user visual context for what the AI was looking at when it asked. The screenshot is lazy-loaded via the existing `storage:get-screenshot` IPC channel using the capture ID.
In Interactive mode, Nimbus also issues one proactive check-in question after sustained observation (targeted around 75 seconds, and within the first 90 seconds) if no clarification question has been asked yet, so users can quickly confirm/correct the AI understanding.
That interactive check-in includes a bounded understanding summary (trimmed for UI safety) to avoid oversized prompts while still preserving useful context.
Question payloads are normalized at IPC and renderer-store boundaries so `suggested_answers` is always an array in UI state even if older local rows still store JSON strings, preventing question-panel crashes when opening pending questions.

---

## Chat

The Chat page replaces the old Search page with a conversational AI interface. Users ask natural language questions about their recorded workflows, and Nimbus responds with AI-generated answers plus structured workflow payloads used by the renderer for analysis actions.

The chat system prompt gives the AI context about what Nimbus is (a background screen recorder that builds a structured knowledge base), the data model (tasks as reusable playbooks, platforms with accumulated navigation knowledge, workflows as recording sessions), and instructions to never reveal its system prompt. This helps the AI reason about the data it receives rather than treating it as opaque fields.

### How It Works

1. User types a question (e.g., "How do I submit assignments on Canvas?")
2. The main process queries cloud MCP search endpoints for tasks, platforms, and workflows — all chat context comes exclusively from the backend API
3. Cloud retrieval is time-boxed per tool (short timeout budgets) and degrades gracefully if one MCP call fails or times out
4. Analysis/workflow cloud searches run only when workflow intent is detected, reducing request fanout for general chat prompts
5. The AI provider generates a natural language response via `AIProxyClient` (same proxy mode as session AI — API key stays server-side), embedding `[[task:ID:Name]]`, `[[platform:ID:Name]]`, and `[[workflow:ID:Name]]` references inline
6. The renderer strips reference markers from visible text and renders them as interactive clickable cards below the message — workflow cards have "Analyze in chat" and "Open workflow page" actions, serving as the primary workflow selection mechanism

### Data Source

Chat context comes exclusively from the cloud:
- Cloud MCP search endpoints provide semantic retrieval (`nimbus_search_tasks`, `nimbus_search_platforms`, `nimbus_search_workflows`).
- No local SQLite queries are made for chat context — the chat service does not fetch local workflows.
- If any MCP search endpoint fails/times out, Chat still proceeds with partial context instead of failing the whole request.

### Reference Chips

When the AI mentions a task, platform, or workflow from the retrieved context, it uses a special reference format (`[[workflow:ID:Name]]`). The renderer parses these, strips the markers from visible text (replacing with just the name), and displays them as compact inline pill-shaped chips below the assistant response. All reference types (tasks, platforms, workflows) are shown as chips. Clicking a **workflow** chip navigates directly to the workflow detail page (`/tasks?workflowId=ID`). Clicking a **task** chip sends a follow-up chat query about that task. Clicking a **platform** chip sends a follow-up chat query about that platform. The system prompt instructs the AI to use the reference marker as the display name (not write the name separately), avoiding duplicate names in the output. This is the primary way users select and drill into specific workflows — there is no separate workflow picker dropdown.

### Context Formatting

Workflow timestamps are converted to human-readable format (e.g. "Jan 15, 2026, 3:45 PM") before being sent to Gemini — the AI never sees raw epoch milliseconds. Analysis entries in the context use sequential numbering ("Analysis 1", "Analysis 2") instead of UUIDs, since analysis IDs are not user-facing. The AI is instructed not to show raw IDs, UUIDs, or timestamps in its responses.

### Message Rendering

The chat renderer handles inline formatting: **bold**, *italic*, and `inline code`. Standalone bold-only lines (e.g. a line that is just "**Overview**") are detected and rendered as uppercase section titles with extra spacing, creating visual hierarchy without markdown headers. List items (bullets and numbered) are rendered with consistent bullet styling.

### Empty State Suggested Prompt

When the chat is empty, a suggested prompt appears below the welcome message: "tell me about my workflows". Clicking this button immediately sends the prompt to the AI, helping users discover the chat functionality. The suggested prompt uses a subtle outline button style with a sparkles icon.

### Chat History

Messages are stored in a Zustand store persisted through Electron main-process IPC to Electron Store. The full conversation history (last 20 messages) is sent with each request so Gemini can maintain context across follow-up questions.

Chat supports multiple sessions with enforced storage limits: maximum 100 sessions, 1000 messages per session, and 50MB total storage. When limits are exceeded, the system uses LRU (least recently used) eviction to remove oldest sessions first. Session data is persisted using electron-store instead of localStorage to bypass browser storage limits. All electron-store and p-limit imports in the main process use lazy dynamic `await import()` to handle ESM-only packages in the CJS-bundled Electron main process (static `import`/`require` of ESM-only packages causes runtime errors).

When the user sends a message, the conversation is automatically saved as a session. Starting a "New chat" saves the current conversation and begins a fresh one. Past sessions are accessible via the "History" button in the Chat page header (always visible, even when no messages exist), which opens a slide-out panel listing all previous conversations. The header uses a plus icon for "New chat" (create-new affordance) rather than a refresh-style icon, reducing ambiguity about action intent. Each session shows its title (derived from the first user message), message count, last activity time, and a preview of the last message. Users can click a session to reload it, or delete sessions they no longer need (with confirmation dialog showing the session name). Switching to a past session automatically saves any unsaved current conversation. Session data (messages, titles, timestamps) is persisted in Electron Store alongside the active conversation.

**Session isolation during async responses**: When a message is sent, the store captures the originating session ID before the async AI call. If the user switches to a different chat or starts a new chat while the response is in-flight, the response is routed back to the originating session (updating it in the background) rather than polluting the currently visible chat. The loading indicator and error state are also scoped — switching away clears `isLoading` immediately, and errors from the old chat are not shown in the new one.

### Streaming Responses

Chat AI responses stream in real-time — tokens appear progressively as the AI generates them, so users see the answer forming rather than waiting for the full response. The renderer sends a message via the `chat:send-stream` IPC channel, which returns a `streamId` immediately. The main process then pushes token chunks to the renderer via `chat:stream-chunk` events, and delivers the final complete response via `chat:stream-done`.

Two code paths handle streaming differently depending on how the AI call is routed. Direct API calls via `AIClient` use the OpenAI SDK's `stream: true` mode, forwarding tokens to the renderer as they arrive. The proxy path via `AIProxyClient` (where the API key stays server-side) currently delivers the full response as a single chunk, since the backend Lambda does not support SSE streaming yet. Auth errors during streaming fall back to the non-streaming path. Mid-stream errors surface an error toast in the UI.

Streaming state is transient and not persisted — the in-progress token chunks exist only in memory. Only the final complete message is saved to the chat session history.

On the renderer side, a `useChatStreamListener` hook (called once in `ChatPage`) subscribes to the three IPC stream events (`chat:stream-chunk`, `chat:stream-done`, `chat:stream-error`) and routes them into the Zustand chat store's `_handleStreamChunk`, `_handleStreamDone`, and `_handleStreamError` actions. The `ChatMessageList` component reads `streamingContent` and `streamingMessageId` from the store. While tokens are arriving, it renders a temporary streaming `ChatMessage` after the regular message list. The loading indicator (`ChatLoading`) is shown only when `isLoading` is true and no streaming content has arrived yet — once the first token appears, the loading dots are replaced by the growing response text. The auto-scroll effect includes `streamingContent` in its dependency array so the view scrolls as the response grows.

### Error Handling

- Offline: Shows error message in chat
- Auth expired (401): Refreshes API key and retries once; streaming falls back to non-streaming
- Mid-stream error: Shows an error toast in the UI
- Rate limit (429): Uses existing AI retry logic (1s, 2s, 4s backoff)
- No results: Gemini handles gracefully ("I don't have data about that yet")

---

## Cloud Sync

The cloud is storage-only. It receives pre-processed data from the desktop app. No processing happens in the cloud.

### What Gets Synced

| Data Type | Priority | Timing |
|-----------|----------|--------|
| Workflow creation | Immediate | At session start |
| Screenshots (S3) | Standard | During session |
| Capture metadata | Standard | During session |
| Analyses | Standard | During session (batches of 20) |
| Questions | Immediate | When generated |
| Question answers | Immediate | When answered |
| Workflow completion | Immediate | At session end |
| Session results (tasks, steps, platforms) | Standard | Next sync loop tick after Prompt B (batched: 50 tasks, 50 platforms, 100 executions, 500 steps per request) |

### Sync Behavior

Sync uses two independent loops, both paused when offline and auto-resumed on reconnect:

1. **Cloud poll loop (10s)** — Polls for MCP agent questions and downloads agent notes. Fixed 10s interval.
2. **Upload loop (adaptive 5s → 30s)** — Pushes local data to cloud (workflows, captures, analyses, session results, API usage, agent notes). Runs at 5s when there's pending work. After 3 consecutive empty ticks (~15s of no work), slows to 30s. Wakes back to 5s immediately when new data arrives.

- Up to 50 captures synced at once, with 5 concurrent uploads
- `/captures/prepare-upload` is idempotent and returns three buckets:
  - `uploads`: new capture IDs that need an S3 PUT
  - `existing`: new capture IDs that can reuse an already-uploaded screenshot URL (same hash)
  - `duplicates`: capture IDs already ingested by ID
- Screenshot object keys are content-addressable by SHA-256 hash (`{userId}/captures/{hash-prefix}/{hash}.{ext}`), so retries reuse deterministic paths
- S3 presigned URLs are passed directly to Electron's `net.request()` without URL normalization (e.g., no `new URL().toString()`) because URL re-encoding breaks AWS signature validation
- Presigned upload URLs default to 15 minutes (configurable via `CAPTURE_UPLOAD_URL_TTL_SECONDS`, clamped to 5-60 minutes)
- The sync API client checks for expired tokens before each request (via `areTokensExpired()` + `refreshToken()`). On a 401 response, it automatically refreshes the token and retries the request once before failing.
- Auth errors are handled separately from transient errors: instead of retrying with exponential backoff (which is futile with a broken token), auth-failed captures are reset to "pending" status so they are retried on the next sync tick after the API client's built-in token refresh has resolved the issue.
- Transient (non-auth) errors retry with exponential backoff (1s, 2s, 4s, 8s... up to 60s max with jitter)
- Session-results sync never marks Prompt-B entities as permanently failed on HTTP response class alone. Instead, failures are deferred with capped exponential backoff (1 minute up to 15 minutes), surfaced in sync status error state, and retried later so transient policy/config issues do not cause silent data loss.
- Prompt-B steps missing `capture_id` are treated as invalid local artifacts: they are marked with `sync_status='failed'` (not `synced`) and excluded from upload payloads, so invalid rows are visible for diagnosis and do not get silently discarded as successful sync.
- Batch ingest (`/captures/batch`) is race-safe and idempotent:
  - Duplicate capture IDs from the same user are treated as successful idempotent confirms
  - Workflow capture counters increment only for newly inserted capture rows inside the DB transaction
  - Per-capture failures return structured `code`, `retryable`, and optional `retryStrategy` fields
- Desktop metadata submission normalizes optional fields before upload (invalid URLs, malformed app metadata, invalid workflow IDs, and malformed coordinates are dropped instead of poisoning the whole batch)
- Desktop sync supports mixed backend rollout states: it submits extended workflow-linked capture metadata by default, and if the server rejects the extended payload with validation error, it retries once with legacy-safe metadata shape to keep capture sync progressing
- On app startup, Nimbus automatically requeues captures left in `syncing` state back to `pending` so interrupted in-flight batches cannot get stuck indefinitely
- Workflow sync includes the session name: the name is stored locally in the `task_sessions` table (initially a timestamp default like "Workflow 1:45 PM", later updated by Prompt B auto-naming or user rename) and looked up by shared ID during sync, then sent to the cloud `workflows` table via both POST (create) and PUT (update) requests. Orphaned workflows without a matching `task_sessions` entry sync with `name = null`.
- Workflow sync is resilient to missed create calls: if a workflow update returns `404` (remote row missing), Nimbus re-creates the workflow from local `started_at` and retries the update
- Workflow sync includes conflict detection (409 handling) and avoids synthetic counter inflation; when local state is newer, local counters are sent directly instead of using `Math.max` against remote values. A `workflowsInSync` Set prevents concurrent sync operations on the same workflow
- After 5 failures, a capture is marked as failed
- Workflows, analyses, captures, and session results (tasks, executions, steps, platforms) track sync status: pending -> syncing -> synced | failed
- When an existing platform's knowledge is updated locally (via the platform knowledge merge AI call), sync_status is reset to 'pending' so the accumulated knowledge gets re-synced to the cloud. The same applies to tasks when their description or occurrence count changes.

### Offline Mode

Nimbus uses Electron's event-driven `net.on('online')`/`net.on('offline')` listeners to detect connectivity changes instantly with zero polling overhead. When offline, all data queues locally. AI calls also require internet — captures queue for AI processing when connectivity returns. All sync resumes automatically when back online (the upload loop is immediately reset to fast mode on reconnection).

### Cloud API Endpoints (Sync)

The desktop app syncs data to the cloud via these REST endpoints (all Supabase JWT-authenticated):

| Method | Path | Purpose |
|--------|------|---------|
| POST | `/workflows` | Create workflow when recording starts |
| PUT | `/workflows/:id` | Update workflow status/summary at session end |
| DELETE | `/workflows/:id` | Delete workflow and all related data (cascade + S3 + OpenSearch cleanup) |
| POST | `/captures/prepare-upload` | Partition capture IDs into `uploads` / `existing` / `duplicates` and return presigned S3 URLs for `uploads` |
| POST | `/captures/batch` | Submit capture metadata after S3 upload; returns structured per-capture failure codes and retryability |
| POST | `/analyses/batch` | Batch upload AI analyses (Prompt A), indexes to OpenSearch |
| POST | `/tasks/batch` | Upload session results (tasks, executions, steps, platforms) via Prisma upserts + generate pgvector embeddings for semantic search |
| POST | `/questions` | Sync desktop-generated questions |
| PUT | `/questions/:id` | Sync question answers/dismissals |
| DELETE | `/captures/expired` | Delete expired captures from PostgreSQL and S3 (by capture IDs or olderThan timestamp) |
| POST | `/api-keys` | Generate MCP API key (SHA-256 hashed in DB, raw key returned once) |
| POST | `/ai/proxy` | Proxy AI requests to xAI/Gemini (key stays server-side, C-7) |
| GET | `/tasks` | List user's tasks with pagination (`limit`/`offset`, max 500 per page). Includes platform names via `taskPlatforms` relation. Response excludes `userId` field. |
| GET | `/tasks/:taskId` | Full task detail: task metadata (name, description, confidence, occurrence count, verified status, dates), platforms (name, type), and up to 5 most recent executions with workflow metadata, context (goal/inputs/outcome), and steps with screenshot URLs (CloudFront URLs from cloud). The desktop app uses local SQLite instead — the `tasks:get-detail` IPC handler reads screenshots from disk and inlines base64 data in the response. |
| PUT | `/tasks/:taskId` | Update task fields (name, description, user_verified) |
| DELETE | `/tasks/:taskId` | Delete a task and its task executions, steps |
| GET | `/platforms` | List user's platforms with pagination (`limit`/`offset`, max 500 per page). Includes up to 5 related tasks per platform sorted by occurrence count. |
| GET | `/health` | Health check -- verifies database and S3 connectivity (no auth required) |
| POST | `/mcp` | MCP JSON-RPC 2.0 remote endpoint (OAuth Bearer token auth, for Claude Desktop custom connector) |
| GET | `/.well-known/oauth-authorization-server` | OAuth server metadata (RFC 8414, no auth) |
| GET | `/.well-known/oauth-protected-resource` | OAuth protected resource metadata (no auth) |
| POST | `/oauth/register` | OAuth dynamic client registration (RFC 7591, no auth) |
| GET | `/oauth/authorize` | OAuth authorization page (renders API key entry form) |
| POST | `/oauth/authorize` | OAuth authorization submit (validates API key, issues auth code, redirects) |
| POST | `/oauth/token` | OAuth token exchange (auth code → access/refresh tokens) and refresh token rotation |

### Cloud Architecture

- **API Gateway** -> Lambda handlers (REST API + MCP API endpoints). Production custom domain `api.nimbusai.cloud` configured via `serverless-domain-manager` plugin (only enabled for `--stage prod`).
- **S3** -> Screenshot storage (compressed images)
- **CloudFront** -> CDN for S3 screenshot delivery only (not used for API Gateway proxying)
- **PostgreSQL** (Supabase) -> Prisma-managed structured data (users, captures, workflows, tasks, platforms, analyses)
- **OpenSearch** -> Full-text search index (currently not configured in dev). The OpenSearch SDK is lazy-loaded via dynamic `import()` in `opensearch.ts`, and all functions check `isOpenSearchConfigured()` (reads `OPENSEARCH_ENDPOINT` env var) before attempting to use it, falling back directly to PostgreSQL ILIKE queries when not configured. MCP search handlers import from a lightweight `search.ts` module that queries PostgreSQL directly, avoiding the heavy OpenSearch SDK bundle entirely.
- **SSM Parameter Store** -> Secure storage for AI API keys at `/nimbus/{stage}/grok-api-key` and `/nimbus/{stage}/gemini-api-key` (plus `-2` through `-10` for Gemini round-robin). Fetched at runtime by the `POST /ai/proxy` handler with 5-minute in-memory caching per path. Keys never leave the backend (C-7). Also stores the MCP JWT signing secret at `/nimbus/{stage}/mcp-jwt-secret` (used by the OAuth token endpoint and MCP remote server).
- **DynamoDB** -> `nimbus-rate-limits-{stage}` table for distributed rate limiting across Lambda instances, used by the MCP API, the AI proxy (`POST /ai/proxy`), and all other authenticated endpoints (including `GET /usage/current`). Also stores OAuth state for the MCP remote server: client registrations (`oauth:client:` prefix, 1-year TTL), authorization codes (`oauth:code:` prefix, 5-minute TTL), and refresh tokens (`oauth:refresh:` prefix, 30-day TTL). Uses PAY_PER_REQUEST billing with TTL-based auto-expiry. Provisioned via CloudFormation in `serverless.yml`.
- **Supabase Auth** -> User authentication and JWT tokens (verified in Lambda handlers via `jose` library)
- **CORS** -> Origin is locked to the `ALLOWED_ORIGIN` env var (defaults to `http://localhost:3000` in dev). Setting `ALLOWED_ORIGIN` to `*` in `prod` or `staging` throws a startup error to prevent misconfiguration. API Gateway gateway responses (4xx/5xx) and all Lambda handler responses use this configured origin. `Access-Control-Allow-Credentials` is only included when origin is not `*` (per CORS spec). The primary client is Electron's `net.request` (not subject to browser CORS), but CORS is configured for potential future web clients.
- **Security headers** -> All API responses include standard security headers: `Strict-Transport-Security` (HSTS, 2-year max-age with subdomains and preload), `X-Content-Type-Options: nosniff` (prevents MIME-type sniffing), `X-Frame-Options: DENY` (prevents clickjacking), `Cache-Control: no-store` (prevents caching of sensitive API responses), and `X-XSS-Protection: 0` (disables legacy XSS filter per modern best practice).
- **Health check** -> `GET /health` verifies database (Prisma `SELECT 1`) and S3 (`HeadBucket`) connectivity. Returns `200` with `status: "healthy"` when both pass, or `503` with `status: "degraded"` identifying the failing dependency. Error messages are sanitized (generic "Database check failed" / "Storage check failed" instead of raw error details) to prevent leaking connection strings or infrastructure details. Detailed errors are logged server-side only. Includes per-check latency, version, stage, and timestamp. No authentication required. Lambda: 256MB memory, 10s timeout.
- **API Gateway throttling** -> Gateway-level rate limiting is configured at 50 requests/second steady-state with 100 request burst capacity. This protects Lambda concurrency from unauthenticated request floods before they reach application-level rate limiting.
- **Source maps disabled in staging and production** -> esbuild source maps are enabled for `dev` only (useful for local debugging) but disabled for `staging` and `prod` (prevents exposing original source code structure in deployed Lambda bundles). Configured via stage-based variable lookup in `serverless.yml`.
- Required env vars:
  - `API_BASE_URL` (optional — defaults to `https://api.nimbusai.cloud` in packaged builds; override via `.env` for local development)
  - `S3_CAPTURES_BUCKET`
  - `CLOUDFRONT_URL`
  - `AWS_REGION`
  - `CAPTURE_UPLOAD_URL_TTL_SECONDS` (optional, default 900 seconds)

### Audit Logging

All backend API requests are logged as structured JSON audit entries to CloudWatch via `console.log`. Each entry has `_type: 'AUDIT'` for easy filtering.

**What is logged:**
- `api_request` — Every authenticated request (JWT and API key), including HTTP method, path, status code, latency, user ID, and source IP
- `auth_failure` — Failed authentication attempts (invalid/expired JWT tokens, invalid API keys) with the error reason. For API key auth, the first 12 characters of the key are logged as `apiKeyPrefix` for identification
- `data_access` — Successful data retrieval from MCP handlers (search and read operations on tasks, platforms, workflows, analyses, questions) and config endpoints (AI key fetch)

**What is never logged:**
- Full API keys, JWT tokens, or request bodies (which may contain screenshots or sensitive data)
- Gemini API keys
- Only the `apiKeyPrefix` (first 12 chars, e.g. `nimbus_abcde`) is logged for API key identification

**Implementation:** `backend/src/lib/audit-log.ts` provides `logAuditEvent()` and `extractRequestContext()`. Logging is integrated into the `withAuth`, `withApiKeyAuth`, and `withDualAuth` middleware wrappers and individual MCP/config handlers.

### Backend Input Validation

All backend API handlers validate request bodies, path parameters, and query parameters using Zod schemas defined in `backend/src/lib/validation.ts`. The `validateBody()` helper parses JSON and runs the Zod schema, returning structured validation errors on failure. Path parameters like UUIDs are validated with `uuidSchema` before use. Schemas use `.strict()` to reject unexpected fields. This applies to all mutation endpoints including task updates (`PUT /tasks/:taskId`), workflow updates, API key creation, capture batches, and session results. All MCP search input schemas enforce max length constraints on string fields to prevent oversized payloads: `query` fields are capped at 1,000 characters, `platform_filter` at 200, `context` at 5,000, and `suggested_answers` items at 500. These constraints are enforced in both the backend Zod schemas (`backend/src/types/mcp.ts`) and the MCP server package schemas (`packages/mcp-server/src/index.ts`).

### API Error Sanitization

All unhandled errors returned to API clients are wrapped in a generic `InternalError` with the message "An unexpected error occurred", regardless of environment or deployment stage. The original error details (Prisma errors, SQL details, internal file paths) are logged to CloudWatch for debugging but never exposed in HTTP responses. Database connection pool errors (PgBouncer pool exhaustion, connection timeouts) are detected by `wrapError()` and returned as `503 Service Unavailable` with a user-friendly retry message instead of the generic 500 error. The AI proxy handler additionally sanitizes its error logging -- AI provider error response bodies are not logged because they may contain echoed user content (screenshots, analysis text) that constitutes PII.

---

## Usage Tracking & Quota Enforcement

Nimbus tracks AI API usage (Gemini) per user on a monthly billing cycle to enforce fair usage limits.

### How Usage Is Tracked

1. **Desktop records every AI call** — Each Prompt A, Prompt B, and platform knowledge merge call is logged in the local `api_usages` SQLite table with token counts and cost in cents (calculated using provider-specific pricing).
2. **Sync to cloud** — The sync engine uploads pending `api_usages` rows to PostgreSQL via `POST /api-usages/batch` on each upload loop tick (5s when active, 30s when idle; batches of 50, `skipDuplicates` by ID).
3. **Cloud aggregation** — `GET /usage/current` aggregates the user's `ApiUsage.costCents` for the current billing period and returns percentage used against their monthly limit. The billing period is anchored to the user's signup anniversary day (e.g., signed up March 15 → periods run 15th to 14th each month). If the signup day exceeds the current month's length, it clamps to the last day (e.g., signed up Jan 31 → Feb anchor is the 28th). Pro users with an active Stripe subscription use Stripe's billing cycle instead. This endpoint uses DynamoDB-backed rate limiting (`enforceRateLimit`) like all other authenticated endpoints.

### Monthly Limit

- Resolved at runtime via 3-tier fallback: SSM Parameter Store (5-min cache) → env var → hardcoded default
- Free default: 200 cents ($2/mo), Pro default: 600 cents ($6/mo) — changeable via SSM without redeploying
- SSM lookup failures are logged via `console.warn` for observability
- Dollar amounts are **never** exposed to the client — only percentage used

### Hard Stop Enforcement

When a user exceeds their monthly limit:
1. **Proxy rejects requests** — `POST /ai/proxy` checks quota before forwarding and returns 429 with `quota_exceeded` error when the limit is reached. The deprecated `GET /config/ai-key` returns `{ key: null, quotaExceeded: true, periodEnd }` instead of the API key. Quota checking is centralized in the `getUsageQuota()` helper (`backend/src/lib/quota.ts`), which implements the DB → SSM → DB pattern to avoid holding database connections during external I/O. Note: there is a small race window between the quota check and the AI proxy call completing (usage is recorded by the desktop after the response), so a user could slightly exceed their limit under concurrent requests. This is bounded by the desktop's single-concurrency AI call pattern and is acceptable at current scale.
2. **Desktop pauses AI** — The AI key manager / proxy client detects the quota exceeded response and pauses AI processing
3. **Renderer is notified** — `usage:quota-exceeded` IPC event is broadcast to all windows, and the UsageCard immediately refreshes
4. **Resets on anniversary** — Usage resets on the user's signup anniversary day each month (Pro users reset on their Stripe billing cycle date)

### Settings UI

The Account tab in Settings shows a "Monthly Usage" card with:
- Progress bar showing percentage used (single color)
- Billing period dates and days remaining
- "Limit Reached" badge and message when quota is exceeded

---

## Subscription & Billing

Nimbus uses a two-tier subscription model with Stripe for payment processing.

### Pricing Tiers

| Tier | Price | Monthly AI Cost Cap | Configured Via |
|------|-------|---------------------|----------------|
| **Free** | $0 | $2 (200 cents) | SSM → env var → hardcoded default |
| **Pro** | $15/month | $6 (600 cents) | SSM → env var → hardcoded default |

**No trial period** — the free tier serves as the trial. Users can upgrade to Pro at any time.

### Upgrade Flow

1. User clicks "Upgrade to Pro" in Settings > Account
2. Desktop calls `POST /subscriptions/checkout` via IPC `subscription:create-checkout` (sends empty `{}` body — Electron's `net.request` requires a body for POST requests to reliably send the request)
3. Backend checks for an existing `stripeSubscriptionId` in Stripe and blocks duplicate checkout if that subscription is still `active` or `past_due`
4. Backend validates `STRIPE_PRO_PRICE_ID` at handler start (fail-fast if misconfigured)
5. Backend creates a Stripe Checkout Session (creates Stripe Customer if needed; `stripe.customers.create()` uses an idempotency key to prevent duplicate customers on retries)
6. Backend returns Stripe Checkout URL
7. Desktop opens URL in default browser via `shell.openExternal()`
8. User completes payment on Stripe's hosted page
9. Stripe fires `checkout.session.completed` webhook → `POST /webhooks/stripe`
10. Backend updates `User.subscription` to `{ plan: 'pro', status: 'active' }` (monthly limit derived from plan at runtime)
11. User returns to app → window focus event triggers `GET /subscriptions/status` poll
12. Desktop detects plan change → shows "Welcome to Nimbus Pro!" toast

### Subscription Management

Pro users can manage their subscription via the Stripe Customer Portal:
1. User clicks "Manage" in Settings > Account
2. Desktop calls `POST /subscriptions/portal` via IPC `subscription:create-portal`
3. Backend returns Stripe Customer Portal URL
4. Desktop opens URL in browser
5. User can cancel, update payment method, or view invoices

Nimbus passes `return_url` when creating each portal session, so a Dashboard-level default return URL is optional (but still recommended as a fallback).

### Cancellation Flow

When a user cancels via the Stripe Portal:
1. Stripe fires `customer.subscription.updated` with `cancel_at_period_end: true`
2. Backend sets `status: 'canceled'` but keeps `plan: 'pro'` until period ends
3. User retains Pro access until the current billing period ends
4. At period end, Stripe fires `customer.subscription.deleted`
5. Backend reverts to `plan: 'free', status: 'active'` (monthly limit derived from plan at runtime)
6. `stripeSubscriptionId` is cleared from user record

### Failed Payments

If a Pro user's payment fails:
1. Stripe fires `invoice.payment_failed` webhook
2. Handler validates this is a **subscription invoice** (ignores one-off invoices)
3. Backend sets `status: 'past_due'` but keeps Pro limits (grace period). The pro-plan check is merged into the atomic `updateMany` WHERE clause using a JSONB path filter to prevent TOCTOU races
4. User sees "Payment Issue" badge in Account Settings
5. User can click "Manage" to update payment method in Stripe Portal
6. If payment succeeds, `customer.subscription.updated` restores `status: 'active'`

### Webhook Event Handling

The Stripe webhook handler (`POST /webhooks/stripe`) processes these events:

| Event | Action |
|-------|--------|
| `checkout.session.completed` | Activate Pro: set `plan: 'pro'`, `status: 'active'` |
| `customer.subscription.updated` | Update status (active/canceled/past_due/trialing). If `cancel_at_period_end`, keep pro until period end. `trialing` grants pro access. |
| `customer.subscription.deleted` | Revert to free: `plan: 'free'`, `status: 'active'` |
| `invoice.payment_failed` | Set `status: 'past_due'`, keep pro limits during grace period |
| `invoice.paid` | Confirm active Pro status; restores from `past_due` when a retry payment succeeds |

**Webhook resilience:**
- **Stripe signature verification** — no JWT auth; raw body preserved for validation.
- **Cards-only assumption** — Only card payments are supported. Delayed payment methods (bank debits, SEPA, etc.) would require handling `checkout.session.async_payment_succeeded` and `checkout.session.async_payment_failed` events.
- **Error classification** — Transient errors (DB down, Stripe API timeout) return **500** so Stripe retries with exponential backoff. Permanent errors (user not found, bad data) return **200** to prevent infinite retries.
- **Activation failure alerting** — If `checkout.session.completed` matches 0 users (paid but `stripeCustomerId` not found), the handler logs at **ERROR** level (`CRITICAL: checkout.completed ... matched 0 users`) for CloudWatch alarm triggering. Pro is NOT activated and Stripe will not retry since the handler returns 200.
- **Atomic timestamp guard** — All handlers use Prisma `updateMany` with a `WHERE subscriptionUpdatedAt < eventTimestamp` clause, atomically rejecting out-of-order or duplicate webhooks (prevents TOCTOU race conditions from concurrent deliveries). Known limitation: Stripe event timestamps are second-precision, so two different events for the same customer in the same second would cause the second to be skipped. This is extremely rare and self-corrects on the next event (events carry full state, not deltas).
- **`extractPeriodEnd()` helper** — Extracts `current_period_end` from Stripe subscriptions, checking both top-level and nested (`items.data[0]`) paths for API version compatibility. Logs a warning if neither path yields a valid timestamp; billing period falls back to calendar month in that case.
- **`buildSubscription()` uses the Stripe event timestamp** (not wall-clock time) for `updatedAt`, ensuring consistent ordering across retried events.
- **`resolveStripeId()` helper** — Normalizes Stripe ID extraction from both string IDs (`"cus_123"`) and expanded objects (`{ id: "cus_123", ... }`), used throughout all webhook handlers.
- **Stripe API calls are issued before opening DB connections** in `handleInvoicePaid` and `handleCheckoutCompleted` to avoid holding connections during external I/O.
- **`handleSubscriptionUpdated` always persists `stripeSubscriptionId`** in the DB, even when only the status changes. Handles `trialing` status by granting pro access (safety net for future trial support).
- **`incomplete` and `incomplete_expired`** subscription statuses are treated as free/canceled (user gets free-tier limits).

### Soft Block Behavior

When a free user hits their $2/month AI cost cap (configurable via SSM):
- **Recording continues** — screenshots are still captured and saved
- **AI analysis pauses** — Prompt A stops, no new analyses generated
- **Quota exceeded response** — `POST /ai/proxy` returns 429, `GET /usage/current` shows 100%
- **UI indication** — UsageCard shows "Limit Reached" badge
- **Upgrade CTA** — UsageCard shows "Upgrade to Pro" button when quota exceeded (hidden if user is already on Pro plan)
- **Immediate restoration** — Upgrading to Pro instantly raises limit to $6 (default); next AI call proceeds

### Data Storage

Subscription state is stored in PostgreSQL:
- `User.subscription` — JSONB field with `{ plan, status, updatedAt, currentPeriodEnd? }`. Monthly limits are derived at runtime from `plan` via a 3-tier resolution: SSM Parameter Store (5-min cache, changeable without deploy) → env var → hardcoded default. Not stored in DB. To change limits: `aws ssm put-parameter --name /nimbus/{stage}/free-monthly-limit-cents --value 300 --type String --overwrite`.
- `User.stripeCustomerId` — Unique Stripe customer ID (nullable)
- `User.stripeSubscriptionId` — Active Stripe subscription ID (nullable, `@unique` constraint prevents duplicate subscription IDs across users)

**Important:** Only the Stripe webhook handler mutates the `subscription` field. All other handlers (config, ai-proxy, usage) read-only and use the shared `getUsageQuota()` helper.

### Stripe Client Configuration

The Stripe API version is pinned to `2025-04-30.basil` in `stripe.ts`. The Stripe singleton refreshes every 5 minutes (matching the AWS SSM Parameter Store cache TTL) so secret key rotations propagate without requiring Lambda cold starts.

All subscription Lambda handlers (checkout, portal, status) run with 512MB memory to accommodate Prisma 7.x WASM (~250MB base) plus the Stripe SDK and DynamoDB rate limiter.

### Usage Period Calculation

Billing periods are user-relative, not calendar-based:
- **Pro users** with an active Stripe subscription: period aligns to Stripe's `currentPeriodEnd` billing cycle.
- **Free users** (and expired subscriptions): period anchors to the user's `createdAt` signup day. If the anchor day exceeds the current month's length, it clamps to the last day (e.g., signed up Jan 31 → Feb anchor is the 28th). If `createdAt` is unavailable, falls back to the 1st of the month.

A `subtractOneMonth()` helper prevents JavaScript's `setUTCMonth` day-clamping bug (e.g., Mar 31 minus 1 month would overflow to Mar 3 instead of Feb 28). Used for Stripe billing period start calculation.

### Desktop UI Behavior

The AccountSettings focus handler is debounced (1-second delay) to prevent rapid `GET /subscriptions/status` API calls during focus/blur cycling (e.g., switching between Stripe Portal browser tab and the app).

All subscription CTA entry points (`AccountSettings` upgrade/manage buttons, `UsageCard` upgrade button, `QuotaExceededDialog` upgrade button, and `ProUpgradeBanner` upgrade button) use guarded async actions:
- Validate `window.api.subscription` methods exist before invoking IPC
- Wrap checkout/portal calls in `try/catch/finally`
- Always reset local loading state in `finally` so buttons cannot get stuck on `Opening...`
- Surface toast errors when checkout/portal launch fails, instead of silently failing
- Normalize backend generic errors (`An unexpected error occurred`) into billing-specific user copy (`Billing is temporarily unavailable...`) for clearer recovery guidance

The main-process subscription IPC handlers now log non-throw API failures (status code, error code, and details) for checkout/portal requests before returning `success: false`, using the structured desktop logger (`module: ipc`) so diagnostics are written to `~/Library/Application Support/nimbus/logs/nimbus.log` in release builds even when backend calls fail without throwing exceptions.

---

## MCP API

Nimbus provides a 7-tool MCP API for AI agents to query recorded knowledge. All MCP Lambda handlers run with 512MB memory and 30-second timeout (Prisma 7.x WASM engine requires ~250MB base memory). Search tools use **pgvector semantic search** as the primary strategy: query text is embedded via OpenAI `text-embedding-3-small` (512 dimensions) and matched against pre-computed embeddings stored in PostgreSQL `vector(512)` columns using cosine similarity with HNSW indexes. If embedding generation fails (API key not set, API error, or no embeddings stored yet), search falls back to PostgreSQL ILIKE keyword matching.

**Dual authentication:** MCP endpoints accept both API key (`X-Api-Key` header) and JWT (`Authorization: Bearer` header) authentication via the `withDualAuth` middleware. API key auth is used by external MCP clients (Claude Desktop, etc.), while JWT auth enables the desktop app's built-in chat to query the same endpoints without requiring a separate API key. Rate limiting uses the API key hash when present, or `user:<userId>` for JWT-authenticated requests.

### API Key

Generate an API key from Settings > Account. The generation flow is: renderer triggers `api-keys:generate` IPC -> main process calls `POST /api-keys` on the backend -> backend generates and returns the key. Format: `nimbus_` prefix + 64 random hex characters (71 chars total). Keys are SHA-256 hashed before database storage; the raw key is shown to the user only once at generation time. Each user is limited to a maximum of 25 active (non-revoked) API keys; attempting to create more returns an error prompting the user to revoke unused keys first.

**Expiration:** API keys expire by default after 1 year (365 days). The maximum allowed TTL is 2 years (730 days). If no `expiresAt` is provided when creating a key, the backend applies the 1-year default. The desktop app always sends a 1-year expiration when generating keys. Expired keys are rejected by the auth middleware (`verifyApiKey`). The list API keys endpoint includes an `isExpiringSoon` flag (true if the key expires within 30 days) to enable proactive renewal prompts.

### Tools

**`nimbus_search_tasks`** - Search how the user does something. A "task" is a recurring action — like "submit an expense report" or "schedule a meeting". Tool descriptions guide agents to search by action (verb phrases), not by subject matter/content. Agents can also leave `query` blank to browse the user's most recent analyzed tasks when they need a valid `task_id` for follow-up tools like `nimbus_get_task` or `nimbus_add_task_note`. Supports time filtering with `after`, `before`, or `last_days`.

Input: `query` (optional, defaults to empty string), `platform_filter` (optional), `limit` (optional, default 5, max 20), `after` (optional, ISO 8601 datetime), `before` (optional, ISO 8601 datetime), `last_days` (optional, 1-365, overrides `after` if both provided)

Returns matching tasks with name, description, and associated platform names. Pass a `task_id` to `nimbus_get_task` for the full playbook with steps and screenshots. When no query is provided, Nimbus now returns the most recent tasks by default; time filters still narrow that browse set when supplied.

**`nimbus_get_task`** - Get the full playbook for a task. Returns everything needed to replicate or understand it: description, platform-specific knowledge, and recent executions with step-by-step screenshots.

Input: `task_id` (required), `include_executions` (optional, default 2, min 1, max 5)

Returns the task with full platform knowledge and recent executions with step-by-step descriptions and screenshot URLs.

**`nimbus_search_workflows`** - Search the user's recording sessions. Each workflow is one recorded block of work — everything the user did between pressing Record and Stop. Supports time filtering with `after`, `before`, or `last_days` to browse recent activity.

Input: `query` (optional, defaults to empty string), `limit` (optional, default 5, max 20), `after` (optional, ISO 8601 datetime), `before` (optional, ISO 8601 datetime), `last_days` (optional, 1-365, overrides `after` if both provided)

Returns matching workflows with status, capture/analysis counts, summary, and top related tasks. When no query is provided, time filters can be used alone to browse recent workflows.
Workflow search uses PostgreSQL candidate expansion (summary matches + task-execution task-text matches), deduplicates workflow IDs, then fetches full rows by ID; broad workflow-intent prompts skip text candidate scans and return recent workflows for the user.

**`nimbus_get_workflow`** - Get a high-level overview of a recording session — which tasks the user performed, deduplicated by task ID.

Input: `workflow_id` (required)

Returns workflow metadata (name, status, dates, summary, capture/analysis counts) plus a deduplicated list of tasks with name and description. To drill into a specific task's steps and screenshots, pass its `task_id` to `nimbus_get_task`.

**`nimbus_search_platforms`** - Before operating in any app or website on the user's behalf, check here first. Returns the full accumulated knowledge Nimbus has about the platform -- how to navigate it, where things are, UI quirks -- along with every task the user has performed on it and usage history. Even if no matching task exists for what the user is asking, the platform knowledge tells you how the app works from the user's perspective so you don't go in blind. Also useful for discovering what the user does on a given platform when you're unsure which task to look up. Supports time filtering with `after`, `before`, or `last_days`.

Input: `query` (optional, defaults to empty string), `limit` (optional, default 5, max 20), `after` (optional, ISO 8601 datetime), `before` (optional, ISO 8601 datetime), `last_days` (optional, 1-365, overrides `after` if both provided)

Returns matching platforms with type, identifiers (bundle IDs, domains), knowledge text, workflow count, first seen date, last seen date, and top 5 related tasks per platform. When no query is provided, time filters can be used alone to browse recently used platforms.

**`nimbus_ask_user`** - Ask the user a question when Nimbus data alone isn't enough. The question is stored in the cloud database. The desktop app polls for pending cloud questions every 10s via the cloud poll loop (`GET /questions/pending`), inserts them into local SQLite, and delivers them as native notifications. This is async — poll `nimbus_get_question_status` for their answer.

Input: `question` (required), `context` (optional), `suggested_answers` (optional)

Returns a `question_id` for polling. Questions expire after 24 hours.

**`nimbus_get_question_status`** - Poll for the user's answer to a question sent via `nimbus_ask_user`. When the user answers or dismisses in the desktop app, the response is synced back to the cloud automatically.

Input: `question_id` (required)

Returns status (`pending`, `answered`, `expired`, `dismissed`) and the answer text if they responded.

### Data Flow

Search tool retrieval:
1. `nimbus_search_tasks` and `nimbus_search_platforms` use **pgvector semantic search** (cosine similarity against OpenAI `text-embedding-3-small` embeddings stored in `vector(512)` columns with HNSW indexes). Falls back to ILIKE keyword search if embeddings are unavailable. Both support **temporal filtering** (`after`, `before`, `last_days`) applied to the `last_seen_at` column — vector search applies temporal conditions as SQL `WHERE` clauses alongside the cosine similarity query; ILIKE fallback uses Prisma `where` filters. When no query text is provided, vector search is skipped and ILIKE becomes the browse path: pure-temporal searches return recent matches within the requested window, and `nimbus_search_tasks` without any filters returns the user's most recent tasks.
2. `nimbus_search_workflows` uses a PostgreSQL-only candidate-and-hydrate pattern (summary matches + task-execution task-text matches). **Temporal filtering** is applied to all three candidate queries (summary search, task-execution search, and recent-workflows fallback) via Prisma `startedAt` date range constraints. The recent-workflows fallback now also triggers when temporal filters are present without a text query, enabling time-only browsing (e.g. "what did I record last week").

Embedding generation:
- Embeddings are generated at data ingestion time in the `POST /tasks/batch` handler after tasks/platforms are upserted.
- Text is built as `"Task: {name}\n\n{description}"` for tasks and `"Platform: {name} ({type})\n\n{knowledge}"` for platforms.
- A backfill script (`backend/scripts/backfill-embeddings.ts`) can be run to embed existing data.
- Embedding generation is non-blocking — failures are logged but do not block data sync.

### Rate Limits

| Limit | Value |
|-------|-------|
| Per minute | 100 requests |
| Per hour | 1,000 requests |
| Per day | 10,000 requests |

Rate limiting uses DynamoDB sliding window counters (`nimbus-rate-limits-{stage}` table) for distributed tracking across Lambda instances. If DynamoDB is unavailable, requests are denied (fail-closed) to prevent abuse during outages. Rate limit headers: `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`.

### MCP Server Package

The `@nimbus-app/mcp` npm package (`packages/mcp-server/`) is a standalone MCP server that bridges Claude Desktop (or other MCP-compatible AI assistants) to the Nimbus backend API. It connects directly to API Gateway (configured via `NIMBUS_API_URL` env var, defaults to the production endpoint `https://api.nimbusai.cloud/mcp/v1`), not through CloudFront. Package metadata was brought forward from the stale local `1.1.0` state to the next MCP release line (`1.2.1`) so the repo no longer claims the old package build while carrying newer agent-notes behavior. It exposes 8 tools (`nimbus_search_tasks`, `nimbus_get_task`, `nimbus_search_workflows`, `nimbus_get_workflow`, `nimbus_search_platforms`, `nimbus_ask_user`, `nimbus_get_question_status`, `nimbus_add_task_note`) over the MCP stdio transport protocol. The server provides a server-level `instructions` field (returned during MCP `initialize`) that tells AI agents how to use the tools effectively. Users configure it in their Claude Desktop config with their Nimbus API key.

### MCP Remote Server (Custom Connector)

In addition to the stdio-based npm package, Nimbus provides a **remote MCP HTTP endpoint** at `POST /mcp` for AI clients that support MCP over HTTP (e.g., Claude Desktop's "Add custom connector" dialog). This is a single Lambda function (`backend/src/handlers/mcp/remote-server.ts`) that implements the MCP JSON-RPC 2.0 protocol directly (no MCP SDK dependency) in stateless request/response mode. The remote connector now has feature parity with the stdio package for agent notes: `tools/call` supports `nimbus_add_task_note`, `nimbus_get_task` includes `agent_notes` before recent executions, and the OAuth flow carries the originating API key name through the MCP token so notes created via the custom connector preserve a useful `source` label instead of degrading to null.

**Authentication:** The remote endpoint uses OAuth 2.0 Authorization Code flow with PKCE. When a client connects and receives a 401 (`WWW-Authenticate: Bearer`), it discovers OAuth endpoints via `GET /.well-known/oauth-authorization-server` and follows the standard flow:

1. **Client registration** — `POST /oauth/register` (RFC 7591 dynamic client registration, no auth required). Returns `client_id` + `client_secret`.
2. **Authorization** — `GET /oauth/authorize` validates the `client_id` and that the `redirect_uri` matches one of the client's registered redirect URIs, then enforces mandatory PKCE: `code_challenge` must be present and `code_challenge_method` must be `S256` (the `plain` method is rejected). If any validation fails, a static error page is shown (no redirect to the unvalidated URI). All query parameters interpolated into the HTML template (state, redirect_uri, client_id, code_challenge, code_challenge_method, scope, error messages) are passed through an `escapeHtml` helper that encodes `&`, `"`, `'`, `<`, and `>` to prevent XSS injection. On submit (`POST /oauth/authorize`), the same client, redirect_uri, and PKCE validation is repeated, the API key is validated via the existing `verifyApiKey` function, an authorization code is generated and stored in DynamoDB (5-minute TTL), and the user is redirected back with `?code=...&state=...`.
3. **Token exchange** — `POST /oauth/token` exchanges the authorization code for a short-lived JWT access token (1 hour, HMAC-SHA256 signed) and a refresh token (30 days, stored in DynamoDB). PKCE verification is mandatory: `code_verifier` must always be provided when exchanging an authorization code, and the stored `code_challenge` must exist. Requests missing either are rejected. Refresh token rotation is supported via `grant_type=refresh_token`.

**OAuth storage:** All OAuth state (clients, authorization codes, refresh tokens) is stored in the existing `nimbus-rate-limits-{stage}` DynamoDB table with key prefixes (`oauth:client:`, `oauth:code:`, `oauth:refresh:`) and TTL-based auto-expiry. Authorization codes and refresh tokens are consumed atomically using DynamoDB conditional deletes (`ConditionExpression: attribute_exists(pk)` with `ReturnValues: ALL_OLD`) to prevent race conditions where concurrent requests could replay the same code or token.

**JWT signing:** MCP access tokens are JWTs signed with HMAC-SHA256 using a secret stored in AWS SSM Parameter Store at `/nimbus/{stage}/mcp-jwt-secret`. The secret is cached in Lambda memory across invocations. Tokens contain `sub` (userId), `email`, and `purpose: "mcp_access"` claims.

**JSON-RPC methods:** The remote server handles `initialize` (returns server info + capabilities), `notifications/initialized` (no-op acknowledgment), `tools/list` (returns the same 7 tools), `tools/call` (dispatches to shared business logic in `mcp-tools-logic.ts`), and `ping`. Tool results are formatted identically to the stdio MCP server.

**User flow:** Open Claude Desktop → Settings → Custom Connectors → Add → Name: "Nimbus", URL: `https://api.nimbusai.cloud/mcp` → Claude discovers OAuth → browser opens auth page → user pastes API key → redirect back → tools appear.

---

## First-Time Setup

When you first open Nimbus, a 6-step onboarding flow guides you through setup:

1. **Welcome** - Introduction to what Nimbus does
2. **Permissions** - Requests Screen Recording and Accessibility permissions from macOS. Permission cards use `Allow` before first grant and `Open Settings` when macOS reports a denied state, so users get an action-oriented CTA instead of retry wording. While this step is open, Nimbus re-checks permission status every 2 seconds and also re-checks when the app regains focus, so cards turn green automatically after users grant access in System Settings. Overlapping permission checks are race-safe (latest response wins), preventing stale denied responses from flipping a newly granted card back to denied. If the user transitions from a missing-permission state to both permissions granted during onboarding, Nimbus performs a one-time relaunch through `permissions:finalize-and-relaunch` (main process uses `app.relaunch()` + `app.quit()`) so macOS permission state is consistently applied across capture subsystems without skipping normal shutdown cleanup. Once granted, shows a heads-up notice that macOS will display additional prompts when recording first starts (browser Automation access for URL tracking, and Sequoia's screen recording confirmation), and clarifies that Nimbus only captures silent screenshots — no audio or app control.
3. **Account** - Optional sign-up or login (can be skipped for local-only use)
4. **Privacy** - Shows auto-blocked apps (password managers) and auto-blocked URL categories (banking, healthcare, crypto, tax, authentication). Users can add custom blocked apps and URL patterns. Also configures question mode.
5. **Data Processing** - Discloses that screen captures are sent to third-party AI services for analysis. Users must acknowledge via checkbox before proceeding.
6. **Ready** - Completion screen that opens the main dashboard

The onboarding dialog has a fixed maximum height (80% of viewport) and scrolls if content exceeds it. The app remembers your onboarding completion state, so you only go through this once.

### Startup Permission Check

On every app launch (after onboarding is complete), Nimbus checks whether both Screen Recording and Accessibility permissions are still granted. If either is missing — e.g. because the user revoked it, or a macOS update reset it — a lightweight "Permissions Required" dialog appears immediately, blocking the app until both are re-granted. The dialog polls every 2 seconds and auto-dismisses once both permissions are detected as granted. This is separate from the post-update TCC recovery flow (see below), which handles stale permissions after app binary changes.

**Implementation:** `PermissionsCheckDialog` in `src/renderer/components/shared/PermissionsCheckDialog.tsx`, rendered in `DashboardRoutes` alongside `OnboardingDialog`.

After completing onboarding, recording does NOT start automatically. You can start recording from:
- Command Palette (Cmd+K) -> "Start Recording"
- System tray menu -> "Start Recording"
- Global keyboard shortcut -> Cmd+Shift+R
- Dashboard "Start Recording" button
- Library "New Session" button

All entry points start recording instantly with no naming dialog — sessions get a timestamp default name that is later auto-renamed by Prompt B.

---

## The Main Interface

Nimbus uses a frameless window with a custom titlebar that integrates with macOS traffic lights. The sidebar toggle is rendered inside the titlebar drag region with a no-drag hit target, anchored beside the traffic lights. On macOS 26+, Nimbus attempts to enable native Liquid Glass with a fallback to standard vibrancy blur.
Liquid Glass module resolution prioritizes the bundled package name first, reducing startup warning noise when legacy package names are not installed.
Branding is implemented with reusable renderer SVG components (`NimbusLogo`/`NimbusWordmark`) and mirrored static exports in `resources/branding/` for external integrations such as OAuth consent-screen logo uploads and landing-page assets. The branding folder includes both transparent stacked lockups and a text-forward OAuth identity logo (`nimbus-logo-oauth-identity.png`) to satisfy Google consent-screen uniqueness checks when symbol-only uploads are rejected.

**Sidebar Navigation**
- Dashboard (home) - Recording status, recent workflows
- Library - 3-tab view of Sessions (recording sessions), Tasks (AI-detected patterns), and Platforms (apps/websites with accumulated knowledge)
- Chat - Conversational AI assistant for querying recorded workflow data
- Questions - Review pending AI clarification questions
- Integrations - MCP connection setup and API key management
- Settings (footer) - Configure the app

**Library Page (3 Tabs)**
The Library page (formerly "Workflows") has three tabs with pill-style tab selectors and badge counts:

- **Sessions tab (default)** — Recording sessions displayed as compact horizontal rows grouped by date ("Today", "Yesterday", etc.). Each row shows an icon, session name (double-click to rename inline), duration, and a hover-reveal delete button. Active sessions appear in a separate "Active" section at the top. Includes per-page pagination controls.

- **Tasks tab** — AI-detected recurring task patterns loaded instantly from local SQLite. Task cards show name, description preview, confidence badge (color-coded: green >80%, yellow 50-80%, red <50%), occurrence count, last seen date, and platform badges. Filter bar includes search (fuzzy via Fuse.js — handles typos, partial words, and ranks by relevance across name, description, and platform names), sort (last performed / name / most frequent), verification status, app/platform filter, and date range. When a search query is active, results are ordered by relevance; when browsing without a query, the selected sort applies. Clicking a task card opens a detail view (also from local SQLite) showing: task name with confidence badge and verified indicator, description card, meta row (occurrence count, first/last seen, platform badges), and an executions section. The most recent execution is expanded by default showing workflow link (clickable — navigates to that session), context (goal/inputs/outcome), and numbered steps with local screenshot thumbnails. Older executions appear as collapsed cards that can be individually expanded. Delete is available via an overflow menu; no editing capabilities.

- **Platforms tab** — Apps and websites detected across recordings, loaded instantly from local SQLite. Each platform is a collapsible card showing name, type badge (app/website/both), session count, and a knowledge preview. Expanding a card reveals identifiers (domains, bundle IDs) and full AI-accumulated knowledge rendered as markdown. Filter bar includes search (fuzzy via Fuse.js — searches name, knowledge, domains, and bundle IDs with typo tolerance and relevance ranking), sort (last seen / name / most used), and type filter (all / apps / websites / both).

The "New Session" button only appears when the Sessions tab is active and starts recording instantly (no naming dialog). Tasks and Platforms data is read from local SQLite on tab activation (with 5-second dedup to prevent redundant reads on rapid tab switches) and managed by dedicated Zustand stores (`useTaskStore`, `usePlatformStore`). The authoritative data is written locally by Prompt B after each recording; the cloud receives a copy via sync for MCP API consumption.

**Workflow Detail View**
When you click a workflow row, the detail view has three tabs:

- **Overview tab (default)** - The "agent's eye view" showing all structured data an MCP consumer would receive. Displays:
  - AI Overview Summary (Prompt B workflow summary; falls back to latest analysis understanding)
  - Stats row (tasks identified, platforms, analysis runs, questions)
  - Task sections (collapsible) with description, context (goal/inputs/outcome), numbered steps with screenshot thumbnails, and platform badges (name + type only — full platform knowledge is shown in the separate Platform Knowledge section below tasks)
  - Confidence badges color-coded: green (>80%), yellow (50-80%), red (<50%)
  - Platform sections (collapsible) with accumulated AI insights and identifiers
  - Questions section with status indicators (answered/dismissed/expired/pending)
  - Edge cases:
    - "Recording in progress" notice when workflow is still active
    - "Nimbus is organizing this workflow" loading state while workflow status is `processing`
    - If processing remains active longer than ~2 minutes, an inline "taking longer than expected" hint appears while polling continues
    - Final empty state only when intelligence is considered settled and no tasks were identified

- **Analyses tab** - Prompt A analysis timeline showing understanding evolution during the workflow

- **Captures tab** - The original screenshot timeline view with paginated capture grid grouped by date/time, per-capture detail modal with metadata sidebar

Data for the Overview tab is fetched from local SQLite via `storage:get-workflow-detail`, which joins across `task_executions`, `tasks`, `steps`, `platforms`, `analyses`, and `questions` tables. While intelligence is pending, the renderer auto-refreshes this payload (2.5s poll + workflow-session change triggers) so tasks/platforms appear without requiring manual navigation. State is managed by a dedicated `useWorkflowDetailStore` Zustand store with in-flight deduping for same-workflow fetches and stale-response guards when workflow IDs change quickly.

**Task Detail View**
When a task card is clicked, the detail view fetches full task data from local SQLite via `tasks:get-detail` IPC → `getLocalTaskDetail()`. This returns task metadata, platforms, and up to 5 recent executions with steps (capped at 30 per execution). The IPC handler reads each step's screenshot from disk via `readScreenshot(captureId)` and inlines the base64 data directly in the response (`screenshotBase64` field on each step). The renderer renders these inline — no second IPC call needed. State is managed by `useTaskStore` (fields: `taskDetail`, `isDetailLoading`, `detailError`).

**Questions Page**
- Single-column list of pending questions, each expandable inline like an accordion/dropdown
- Clicking a question (or its chevron) expands the answer section directly below the question text within the same card — no separate detail panel
- The expanded section shows suggested answer buttons, a custom text input, and snooze/dismiss actions
- Clicking the same question again or answering it collapses it back

**Dashboard (Home)**
The dashboard uses a responsive layout — single column on small screens, 2-column grid (`lg:grid-cols-[2fr_1fr]`) on large screens for the main content area. Sections stagger in on mount using the `staggerContainer`/`staggerItem` animation presets (0.06s delay between items) with reduced-motion support via `prefersReducedMotion`. From top to bottom:
1. **Header** — "Dashboard" heading + formatted date.
2. **Compact recording bar** — A single horizontal line (not a card) with status dot, status text ("Observing"/"Paused"/"Ready"), and action buttons pushed to the right. Uses `glass-card` class for macOS Liquid Glass translucency. Recording state adds a subtle ring highlight with a smooth 200ms transition. The status dot uses the `recording-indicator` CSS class (pulsing green) during active recording.
3. **Value summary row** — Three clickable stat cards in a 3-column grid: "Workflows" (recent workflow count), "Tasks Learned" (from task store), and "Platforms" (from platform store). Each card navigates to the library. Cards use `glass-card` for translucency, `hover:scale-[1.02]` lift on hover, `active:scale-[0.98]` press feedback, focus-visible ring for keyboard accessibility, and `aria-label` for screen readers.
4. **Getting started checklist** — Only shown when the user has fewer than 3 workflows (exits with `AnimatePresence`). Three items: record first workflow, review what Nimbus learned, connect Claude Desktop. Each tracks completion via settings store flags and mcpApiKey presence. Uses `glass-card` for the container card.
5. **Main content area** (2-column on lg) — Left column: **Recent workflows** — `glass-card` card with enriched workflow rows showing AI summary (line-clamped), duration for completed sessions or "In progress" for active ones, and relative timestamp. Each row has focus-visible ring for keyboard navigation. Right column: **Pending questions** — a card showing a list of pending AI questions; clicking any question navigates to `/questions`.
6. **Sync status** — A single text line at the bottom (icon + status text like "All synced", "Syncing N captures...", "Offline", or error message). Enters/exits with `AnimatePresence` fade transition. No expandable debug panel.
- Sync status is event-driven from main-process sync IPC (`sync:status-update`, `sync:error`)
- The `Start Recording` button begins recording instantly (no naming dialog)
- Data for stats is fetched from `useTaskStore`, `usePlatformStore`, and `usePendingQuestions` on mount

**Recording Indicator**
A pulsing green dot in the sidebar shows active recording. If a workflow is active but capture is paused, status shows Paused. If no workflow is active, status shows Ready.

**Sync Status Indicator**
A cloud sync status indicator sits in the sidebar footer above the recording indicator. It reflects the real-time state of the sync engine with five visual states:
- **Synced** (green cloud icon): All captures backed up. Tooltip shows last sync time.
- **Syncing** (spinning refresh icon, blue): Actively uploading captures. Tooltip shows pending count.
- **Offline** (gray cloud-off icon): No network connection. Pending count badge shown.
- **Warning** (yellow triangle, 1-2 consecutive failures): Sync experiencing issues. Tooltip shows error details.
- **Error** (red exclamation, 3+ consecutive failures): Sync failing persistently. Click opens retry.

Clicking the indicator opens a popover with: connection status, pending/failed capture counts, last sync time, last error message, and a "Retry Now" button that calls `forceSync()`. Toast notifications fire at 5 consecutive failures (warning) and after 10 minutes of continuous failure (persistent, auto-dismissed on recovery). State is managed by a dedicated `useSyncStore` Zustand store that hydrates from `window.api.sync.getStatus()` and subscribes to `sync:status-update` and `sync:network-change` IPC events.

**Visual Styling**
UI borders use muted neutral tokens (not pure white) so glass surfaces remain readable without harsh outlines. Recording status surfaces use muted accent treatments so they sit comfortably alongside the rest of the neutral UI.

**Command Palette**
Press Cmd+K for quick navigation, searching, and actions like toggling recording.

**Titlebar Controls**
The titlebar keeps only global controls: sidebar toggle, command palette trigger, and settings. Route navigation is handled by the sidebar and page-level actions to avoid duplicated controls.
Nimbus uses state-aware sidebar triggers: while the sidebar is expanded, the trigger in the sidebar header is shown near the traffic lights; when the sidebar is collapsed, a main-view/titlebar trigger appears at the same traffic-light anchor area. Only one trigger is visible at a time.
During collapse, the expanded-state trigger is hidden immediately so it does not animate across the screen while the sidebar panel width transitions.
The collapsed-state trigger is shown after a short handoff delay aligned to the sidebar transition duration, avoiding visual overlap/swoop during the collapse animation.

**Keyboard Shortcuts**
- Cmd+1/2/3/4 - Navigate to Dashboard/Library/Chat/Questions
- Cmd+, - Open Settings
- Cmd+Shift+R - Unified recording toggle (Pause if recording, otherwise Start/Resume)
- Arrow keys - Navigate captures in timeline
- Enter - Open capture detail
- Delete - Remove selected capture

**Menu Bar**
The View menu includes "Toggle Sidebar" (Cmd+B) for quickly collapsing or expanding the navigation.
Renderer-side sidebar state is bridged to this menu action, so menu toggles and the titlebar toggle button both control the same SidebarProvider state.
Tray icons are rendered from bundled PNG template images for reliable nativeImage decoding on macOS (instead of runtime SVG decoding).
Tray menu action labels are plain text for consistent native appearance.
Clicking the tray icon during recording when the floating panel is minimized re-shows the floating panel. Otherwise, clicking the tray icon opens the dashboard.

**Floating Recorder Panel**
When recording starts, a minimal always-on-top floating pill (180x44px) appears in the top-right corner. It shows a status indicator dot, status label ("Observing"), a minimize button, and a stop button — nothing else, to minimize screen obstruction. Users can minimize the panel to hide it while recording continues; the panel reappears when clicking the menu bar icon or when an AI question arrives. When an AI clarification question arrives, the panel smoothly expands to 520x520px, revealing the full control bar (workflow name, pause/resume, dashboard shortcut) and the question card with suggested answers. After the question is answered or dismissed, it shrinks back to the compact pill. The minimize button is hidden in question mode. The floating window is frameless and uses the same glass styling as the main app when supported. Hides automatically when recording stops.

The panel's status indicator reflects privacy state: when the user is on a privacy-blocked app or website, the green "Recording" dot turns amber and the label changes to "Private", indicating captures are being skipped. This persists while the user remains on the blocked app/site and auto-clears ~6 seconds after switching away. The privacy block events are broadcast from the capture engine via IPC (`capture:privacy-blocked`) and listened to in the floating panel component.

**Page State Handling**
Every page in the renderer follows a consistent four-state pattern:

1. **Loading** — Skeleton placeholders are shown while data is being fetched (e.g., the Dashboard Recent Workflows section renders shimmer rows until workflows load).
2. **Empty** — When no data exists, a friendly empty state is displayed with an icon, descriptive text, and a call-to-action guiding the user toward their next step (e.g., "No workflows yet — start recording to see them here").
3. **Error** — If a fetch or operation fails, an inline error banner appears with context about what went wrong and a Retry button to re-attempt the operation. The Chat page additionally includes actionable guidance such as "Try sending your message again."
4. **Data** — Normal content rendering once data is available.

This pattern is applied across Dashboard, Workflows (TaskGridView), Chat, and Questions pages to ensure the UI never shows a blank screen or leaves users without a recovery path on failure.

---

## App Icon & Branding

The Nimbus logo is a split circle — two offset semicircle halves — rendered in white on a black background for the app icon and available as standalone logo marks for other uses.

**App Icon**
- `resources/icons/icon.icns` — macOS app icon (white split-circle on black background)
- `resources/icons/icon.png` — 1024x1024 source PNG used to generate the `.icns`

**Logo Marks**
- `resources/icons/nimbus-logo-black.svg` / `nimbus-logo-black-1024.png` — Black logo on transparent background
- `resources/icons/nimbus-logo-white.svg` / `nimbus-logo-white-1024.png` — White logo on transparent background

**DMG Installer Backgrounds**
- `resources/dmg-background.png` (660x400) and `resources/dmg-background@2x.png` (1320x800, Retina)

**React Components** (`src/renderer/components/brand/NimbusLogo.tsx`)
- `NimbusLogo` — SVG React component rendering the split-circle logo mark, accepts standard SVG props for sizing and color
- `NimbusWordmark` — Renders the logo alongside lowercase "nimbus" text in Inter font

---

## The Recording Engine

The capture engine runs in the background and records based on several triggers:

**Periodic Capture** - Takes a screenshot every 3 seconds during active use (configurable 1-10s)

**Event-Based Capture** - Takes immediate screenshots on:
- Mouse clicks (100ms debounce)
- Key presses (3000ms debounce)
- Application switches
- URL navigation changes

**Shared Capture Cooldown** — All capture sources share a single `lastCaptureTime` timestamp. Periodic captures are deferred if any capture (from any source) occurred within the periodic interval, making the periodic timer a "maximum gap guarantee." Keypress captures are deferred if any capture occurred within 3000ms. Click, app switch, and URL change captures always fire immediately (meaningful context changes) but update the shared cooldown clock, suppressing redundant periodic and keypress captures that follow shortly after.

Event-based capture requires macOS Accessibility permission for global input monitoring (via `uiohook-napi`). The event detector pre-checks `isTrustedAccessibilityClient(false)` before calling `uIOhook.start()` to avoid triggering the macOS system dialog — if the permission isn't granted, recording will not start and the user is directed to grant it.

**Activity Detection** - Periodic capture pauses after 2 minutes of inactivity and resumes on activity.

**Browser URL Tracking** - Extracts current URL via AppleScript from Safari, Chrome, Firefox, Edge, Brave, Arc, and Opera. Checks every 1 second. AppleScript commands are executed via `execFile` (not `exec`) to prevent shell injection from crafted window titles or URLs.

**Active Window Detection** - Checks focused application and window every 1500ms (1.5 seconds). Before polling starts, the system checks macOS accessibility permission via `isTrustedAccessibilityClient(false)` — if not granted, `active-win` is called with `accessibilityPermission: false` and the AppleScript `System Events` fallback is skipped, both to avoid triggering the macOS system dialog. Permission retries only occur when the system detects the user has actually granted the permission since the last check. If `active-win` cannot run without screen-recording permission, Nimbus falls back to frontmost-app detection so capture context continues instead of hard-failing.

**Screenshot Compression** - WebP format at 40% quality (effort 2), max 1920px width. Compression runs off the main thread via a worker pool (2 worker threads) to keep the app responsive during recording. Falls back to main-thread compression if workers fail to initialize.

**Deduplication** - Perceptual hash (dHash) comparison with configurable similarity threshold (default 95%). Screenshots are resized to 9x8 grayscale, producing a 64-bit gradient hash compared via Hamming distance against the last 10 frames within a 10-second window. Visually similar frames are skipped before AI processing and storage.

---

## Privacy Protections

**Blocked Applications** - Screenshots are skipped for password managers and sensitive apps (1Password, LastPass, Bitwarden, Keychain Access, Dashlane, KeePassX/XC, Enpass, Apple Passwords, System Preferences). Configurable in Settings. User-added blocked apps are persisted to SQLite (`user_blocked_apps` setting) and synced bidirectionally between the renderer settings store and the main process privacy filter on startup via IPC. The privacy filter checks a 7-layer chain in order: (1) password manager apps (auto-blocked by bundle ID); (2) default blocked apps (`config.blockedApps`); (3) user-blocked apps (`config.userBlockedApps`); (4) private browsing detection; (5) default blocked URLs; (6) user-blocked URL patterns; (7) sensitive window titles. Unknown apps (null/missing bundle ID) are **allowed** by default — `getActiveWindow()` commonly returns null due to permission probes, osascript throttling, or timeout races, and blocking here would suppress most legitimate captures. Defense-in-depth: after the primary privacy check, a secondary check runs against the window poller's last known app to catch app switches that occurred during the async capture flow; the AI service re-checks each capture's app against the privacy filter before loading its screenshot for AI processing.

**Blocked URL Patterns** - 30 default patterns block banking sites, crypto exchanges, healthcare portals, tax filing services, password managers, authentication/SSO pages, and finance apps. Custom patterns can be added. URL pattern matching includes ReDoS protection (consecutive wildcards are collapsed before regex compilation). Compiled regex patterns are cached in a `Map<string, RegExp>` — the same pattern string always produces the same regex, so the cache never needs invalidation. User-added blocked URL patterns are persisted to SQLite (`user_blocked_urls` setting) and synced bidirectionally between the renderer and main process on startup via IPC.

**Sensitive Window Titles** - Captures are blocked when the active window title matches sensitive patterns (password, bank login, 2FA, authenticator, credit card, social security, incognito/private browsing). Patterns are pre-compiled at module load as a `readonly RegExp[]` to avoid re-creating regex objects on every capture. The actual window title content is never logged to prevent leaking sensitive information into log files.

**Data Retention** - Configurable: 30, 90, 180, 360, or 365 days (default 360). The retention setting is persisted to SQLite (`cleanup_after_days`) whenever changed in Settings, and hydrated back into the renderer Zustand store on startup. A `retention_renewed_at` column on the `captures` table allows individual captures to have their retention window extended. The effective age of a capture is computed as `COALESCE(retention_renewed_at, timestamp)`.

**Pre-Deletion Notification** - During the 6-hour cleanup cycle, Nimbus checks for captures approaching the retention cutoff (within 10 days of expiry). If expiring captures are found, a `retention:expiring-soon` IPC event is sent to all renderer windows with the count, date range, and capture IDs. A toast notification appears with a "Renew" action button that extends the retention window by resetting `retention_renewed_at` to the current time. Notifications are throttled to once per 24 hours to avoid spamming.

**Cloud-Side Deletion** - When local cleanup runs, synced captures that have expired are first deleted from the cloud via `DELETE /captures/expired` (which removes PostgreSQL rows and S3 screenshots). Local deletion only proceeds if the cloud deletion succeeds, ensuring data consistency. Captures that haven't been synced yet are cleaned up locally only.

**Privacy Block Indicator** - When the user is on a blocked app or website during recording, the floating panel's status changes from green "Recording" to amber "Private". The indicator persists while the user stays on the blocked content and auto-clears after they switch away. Users can add custom blocked apps (by bundle ID) and custom blocked URL patterns from both the onboarding flow and Settings.

**Electron Sandbox** - Both the main window and floating recorder window run with `sandbox: true` in their `webPreferences`, providing OS-level process isolation between the renderer and the host system. Combined with `contextIsolation: true` and `nodeIntegration: false`, the renderer has no direct access to Node.js APIs or the filesystem.

**External URL Validation** - The main window's `setWindowOpenHandler` only allows `http:` and `https:` protocols via `shell.openExternal()`. All other schemes (`file://`, `smb://`, `javascript:`, custom protocols) are blocked to prevent local file access or code execution via crafted links. The floating recorder window denies all external link opens entirely.

**API Key Exclusion from localStorage** - The settings store's Zustand `persist` middleware uses `partialize` to exclude `mcpApiKey` from localStorage persistence. The API key is held only in memory during the session, preventing it from being exposed in browser storage.

**Auth Header Redaction in Logs** - The AI client's custom fetch wrapper redacts the `Authorization` header value (replacing it with `[REDACTED]`) before logging request headers on API errors, preventing API keys from leaking into log files.

**Production DevTools Disabled** - The View menu's Reload, Force Reload, and Toggle Developer Tools items are only included in development builds (`!app.isPackaged`). In production, these menu items are removed to prevent end users from inspecting network requests, auth tokens, or API calls via DevTools. The auto-open DevTools behavior in `index.ts` is also gated behind `!app.isPackaged`.

**Production Console Suppression** - All renderer `console.error` calls (including the ErrorBoundary and the debug utility) are gated behind `isDev` / `import.meta.env.DEV` checks, preventing error details from appearing in the console of production builds. Backend error handlers log only `error.message` (not full error objects) to CloudWatch, preventing sensitive data from Stripe webhooks or unhandled exceptions from being captured in logs.

**Screenshot Encryption at Rest** - All screenshots saved to disk are encrypted using AES-256-GCM. The encryption key is derived from Electron's `safeStorage` API (OS Keychain on macOS, DPAPI on Windows), making the key inaccessible to other processes without OS-level authentication. A deterministic seed (`nimbus-screenshot-encryption-key-v1`) is encrypted via safeStorage, then SHA-256 hashed to produce the 256-bit AES key. Each file gets a unique 12-byte IV. The encrypted format is `[IV (12)] [Auth Tag (16)] [Ciphertext]`. If safeStorage is unavailable, a fallback key is derived from `hostname + username` (logged warning). Existing unencrypted screenshots are read transparently via magic-byte detection (WebP "RIFF" / PNG header check). Implementation: `src/main/storage/encryption.ts`.

**Database Field-Level Encryption at Rest** - Sensitive text fields in the local SQLite database are encrypted using AES-256-GCM before INSERT and decrypted after SELECT. The encryption key is derived independently from Electron's `safeStorage` API using a separate seed (`nimbus-field-encryption-key-v1`), producing a different 256-bit key than screenshot encryption. Each encrypted value gets a unique 12-byte IV. Encrypted values are stored as base64 strings prefixed with `enc:v1:` to distinguish from legacy plaintext. Fields encrypted: `captures.active_app` (app name, bundle ID, window title JSON), `captures.active_url` (full URL), `analyses.understanding` (AI analysis text), `questions.question_text` (AI-generated questions), `questions.answer` (user answers), `workflows.summary` (AI-generated session summaries). The system is backward-compatible: `decryptField()` returns unencrypted legacy values as-is, so existing databases work without migration. Known trade-off: SQL `WHERE` clauses that filter by encrypted fields (e.g., `LIKE` on `active_url`) cannot match encrypted data, but primary queries use ID and timestamp columns which remain unencrypted. If safeStorage is unavailable, a fallback key is derived from `hostname + username` (logged warning). Implementation: `src/main/storage/field-encryption.ts`.

**Security Vulnerability Reporting** - Nimbus follows a coordinated disclosure process documented in `SECURITY.md`. Security vulnerabilities should be reported privately to `security@nimbusai.cloud` — not via public GitHub issues. The policy covers authentication/authorization bypass, data exposure, privacy filter bypass, RCE, MCP API abuse, and renderer injection. Reporters are given 90 days before public disclosure and credited in release notes with permission.

---

## Local Storage

All captures are stored locally first:

**Screenshot Files** - Saved to `~/Library/Application Support/Nimbus/captures/` organized by date. All screenshots are encrypted at rest using AES-256-GCM before being written to disk. The encryption key is derived from Electron's `safeStorage` API (OS Keychain on macOS). On systems where safeStorage is unavailable, a fallback key is derived from machine-specific values (hostname + username). Legacy unencrypted screenshots are detected by checking for known image headers (WebP "RIFF", PNG magic bytes) and are read transparently without decryption, ensuring backward compatibility. The encrypted file format is `[IV (12 bytes)] [Auth Tag (16 bytes)] [Ciphertext]`, adding ~28 bytes of overhead per file. All code paths that read screenshots -- including the AI analyzer, session AI service, sync engine (for S3 upload), and workflow recovery -- decrypt on read.

**SQLite Database** (WAL mode) stores:
- **Captures** - Timestamp, screenshot path/hash, active app (encrypted), URL (encrypted), trigger type, mouse position, screen dimensions, task_session_id and workflow_id (both set to the same session UUID), and position. Filtered by `workflow_id` when viewing a specific workflow's screenshots.
- **Workflows** - Recording session records with status, capture/analysis counts, token usage, AI-generated summaries (encrypted), sync status
- **Analyses** - Real-time AI analysis results including raw response, understanding narrative (encrypted), confidence, input context, token usage
- **Questions** - AI-generated questions (encrypted) linked to workflows and analyses, with suggested answers, status tracking, user answers (encrypted), and expiration

Sensitive fields are encrypted at the database boundary using AES-256-GCM field-level encryption. See "Database Field-Level Encryption at Rest" in Privacy Protections above.

**Storage Limit** - 10GB default, with automatic cleanup of old captures.

**Capture Save Operations**

The storage service provides both async (`saveCapture`) and sync (`saveCaptureSync`) capture save operations. Both compute real screenshot hashes (MD5) and screen dimensions at save time for AI processing. The async version compresses screenshots via Sharp before saving; the sync version saves uncompressed and queues compression for later.

**Atomic Position Assignment**

Captures within a workflow are assigned monotonic positions (0, 1, 2, ...) atomically at the database level to prevent race conditions when multiple captures arrive simultaneously. The database uses a unique constraint on `(workflow_id, position)` and computes the next position via `MAX(position) + 1` within a transaction. If a collision occurs (rare in high-frequency scenarios), the save is retried with exponential backoff using non-blocking delays (not busy-wait spinlocks).

**Workflow Session Deletion**
- Single workflow deletion is available in workflow/session history and is routed through main-process workflow-session IPC handlers.
- Deletion runs in a single SQLite transaction across related tables (`questions`, `steps`, `analyses`, `task_executions`, `api_usages`, `captures`, `task_sessions`, `workflows`) in FK-safe order.
- Capture graph targeting uses both `workflow_id` and `task_session_id` predicates so partially linked/orphaned workflow rows are still removed.
- Screenshot files are deleted only after the DB transaction succeeds.
- Screenshot deletion only accepts validated absolute paths inside Nimbus captures storage (`.webp`/`.png`), preventing accidental out-of-scope file removal.
- Workflow deletion responses include failed screenshot-path tracking so file cleanup failures are observable and auditable.
- Active workflow sessions cannot be deleted until they are ended.
- Bulk deletion is supported from Settings > Danger Zone and clears all stored local workflow sessions from both tables in one action.

---

## Cloud Storage

**AWS S3** - Screenshots stored with path: `{user_id}/captures/{YYYY}/{MM}/{DD}/{timestamp}-{hash}.webp`. Encrypted at rest with lifecycle policies (Standard-IA after 30 days, Glacier after 90 days).

**AWS CloudFront** - CDN for S3 screenshot delivery only (API Gateway is accessed directly, not proxied through CloudFront).

**PostgreSQL** (Supabase) - Users, captures, workflows, analyses, tasks, task executions, steps, platforms, questions, API keys, usage tracking.
Backend Prisma initialization requires the PostgreSQL driver adapter (`@prisma/adapter-pg`) and fails fast at startup if either `DATABASE_URL` or the adapter package is missing.
Database connections go through Supabase's PgBouncer pooler in **transaction mode** (port 6543, `?pgbouncer=true`). This is critical for Lambda — session mode (port 5432) exhausts the connection pool across 30+ warm containers. Prisma retries once on transient pool errors (500ms delay).

**pgvector** - Semantic vector search for tasks and platforms. OpenAI `text-embedding-3-small` embeddings (512 dimensions) stored in PostgreSQL `vector(512)` columns with HNSW indexes. Embeddings generated at data ingestion time in the `POST /tasks/batch` handler.

**OpenSearch** - Previously used for full-text search. Currently disabled (SDK too large for Lambda at 512MB). Replaced by pgvector semantic search for tasks/platforms and ILIKE fallback for analyses.

---

## Integrations

A top-level sidebar page (not a Settings tab) for MCP — the primary value delivery mechanism. Contains an MCP overview card explaining how AI agents connect, links to setup guide and available tools documentation, and the MCP API key generation/management card (calls backend `POST /api-keys` via IPC). Promoted to the sidebar for visibility since connecting AI agents is a core Nimbus action.

---

## Settings

**General** - Launch at startup, show in menu bar, start minimized, question mode (Curious/Interactive/Off)

**Capture** - Capture frequency (1-10s), toggle capture on click/keypress/app switch, screen selection (real display data from Electron `screen.getAllDisplays()` via `screens:get-all` IPC; dropdown hidden when only one display is connected; updates live when monitors are added/removed via `display-added`/`display-removed` events; selected display ID is pushed to the capture engine's `selectedDisplayId` config)

**Privacy** - Blocked apps, blocked URL patterns, data retention (30/90/180/360/365 days, default 360), diagnostics toggles (crash reports, analytics)

**Account** - Email, subscription management, change password, delete account

**Danger Zone**
- Includes destructive local workflow cleanup.
- Bulk workflow deletion requires typed confirmation: `delete all workflows`.
- Bulk workflow deletion clears all local workflow sessions, including any currently active session.
- Danger Zone confirmation dialog descriptions use valid semantic markup (no nested paragraph containers), eliminating React `validateDOMNesting` warnings in renderer logs.

---

## Authentication

Nimbus uses Supabase Auth for authentication with email/password sign-up, email verification, JWT-based sessions (1-hour expiry with auto-refresh), password recovery, and Google OAuth. All backend API endpoints require authentication -- either JWT-based (via `withAuth` middleware for sync/user endpoints) or API-key-based (via `withApiKeyAuth` middleware for MCP endpoints). The `withAuth` middleware auto-creates user records on first authenticated request via `getUserIdFromSub()`, so there is no unauthenticated user creation path.

**Google OAuth**: Google sign-in is available as an alternative to email/password on the Login page, Register page, and Onboarding account step. The flow uses Supabase OAuth with the Google provider and `skipBrowserRedirect: true` so that Electron controls the browser launch. When the user clicks "Continue with Google", the app calls `supabase.auth.signInWithOAuth({ provider: 'google', options: { skipBrowserRedirect: true } })` to obtain the OAuth URL, attempts to cache any OAuth `state` from the URL, and opens it in the system browser via `shell.openExternal()`. After the user completes Google consent, Google redirects to the `nimbus://auth/callback` deep link. Electron validates callback origin/path and enforces `state` checks only when a state was actually cached from the initial auth URL (Supabase's authorize URL often omits the client-side `state` param since it is generated server-side by GoTrue; security is still provided by PKCE code exchange and server-side session validation). If a state was cached and the callback state doesn't match, the callback is rejected. The session is then established (`setSession`, `exchangeCodeForSession`, or `verifyOtp(token_hash)` depending on callback shape) and stored.

Session data is encrypted at rest using Electron's safeStorage API (OS Keychain on macOS, DPAPI on Windows). On systems where safeStorage is unavailable (rare -- mainly Linux without a keyring), credentials are NOT persisted to disk at all (C-4 security fix). The user will need to re-authenticate each session. Old values stored with the legacy `UNSAFE:` base64 prefix are still readable for backward compatibility on upgrade, but no new unencrypted writes are allowed. The same policy applies to AI key disk persistence in `AiKeyManager`: if safeStorage is unavailable, the key stays in memory only for the current session. The renderer can check storage security via `window.api.auth.isStorageSecure()` (calls `auth:is-storage-secure` IPC). When storage is insecure, a dismissible warning banner (`InsecureStorageBanner`) appears below the titlebar advising the user to install a system keyring. The electron-store encryption key (`nimbus-auth-v1`) is obfuscation only, not a security boundary. On session restore, `tryRestoreSession()` always performs a server-side `refreshSession()` (not a client-side-only `setSession()`) to guarantee the stored refresh token is still valid before declaring auto-login success. If the refresh token is invalid, session restore fails and the user is shown the sign-in screen. If the refresh token becomes invalid during an active session, `AUTH_STATE_CHANGED(false)` is broadcast to all renderer windows. The sync API client enters a 60-second cooldown after a terminal refresh failure to prevent repeated attempts.

In Settings > Account, if subscription/usage requests return `not_authenticated` (for example after token expiration), Nimbus now handles it as session expiry: it signs the user out and redirects to `/auth/login` once instead of repeatedly showing error toasts.

---

## Crash Reporting

Nimbus uses Sentry (`@sentry/electron`) for crash reporting across both the Electron main process and the renderer process.

**Main process**: Sentry is initialized in `src/main/sentry.ts`, imported and called in `src/main/index.ts` immediately after the EPIPE handlers and dotenv loading -- before any other application imports. This ensures unhandled exceptions and promise rejections are captured from the earliest possible point. The DSN is read from the `SENTRY_DSN` environment variable. If not set, Sentry initialization is skipped entirely (graceful no-op for dev builds).

**Renderer process**: Sentry is initialized in `src/renderer/main.tsx` before `ReactDOM.createRoot()`. The renderer SDK receives its DSN from the main process via `@sentry/electron` internals. The entire `<App />` component tree is wrapped in a `Sentry.ErrorBoundary` that renders a fallback UI ("Something went wrong. The error has been reported.") with a Reload button instead of showing a blank white screen on unhandled React errors.

**Privacy controls**: A `beforeSend` hook in the main process configuration:
1. Strips absolute file paths from stack frames to relative paths (e.g., `/Users/john/Desktop/Nimbus/src/main/foo.ts` becomes `src/main/foo.ts`)
2. Checks the `error_reporting_enabled` setting from SQLite. If the user has opted out, the event is dropped (returns `null`)

**User consent**: The `error_reporting_enabled` boolean setting defaults to `true`. Users can disable it from Settings > Privacy > Diagnostics > "Send anonymous crash reports". The setting is stored in SQLite, exposed via IPC, and managed in the Zustand settings store. Changes take effect immediately -- the `beforeSend` hook reads the current setting value on each event.

**Source maps**: `@sentry/vite-plugin` is configured in `electron.vite.config.ts` for both main and renderer builds. Source maps are uploaded to Sentry during production builds (when `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, and `SENTRY_PROJECT` env vars are set) and deleted from the output bundle after upload, so they are not shipped to users.

## Structured Logging

Nimbus uses structured logging across both the desktop app and backend Lambda functions, replacing raw `console.*` calls with context-rich, queryable log output.

**Desktop (pino)**: The main process uses `pino` (v10) configured in `src/main/lib/logger.ts`. `createLogger(module)` returns child loggers with `{ module }` context attached to every line. In development, `pino-pretty` produces colored human-readable output. In production, JSON lines are written to `~/Library/Application Support/nimbus/logs/nimbus.log` (via `pino.multistream` to both file and stdout). Log rotation is file-size-based: max 10MB per file, up to 5 rotated files (50MB cap). `logAppStartup()` records app version, Electron/Chrome/Node versions, platform, and architecture as the first log entry on each launch. `flushLogger()` is called before app exit.

The highest-impact modules (`sync/service.ts`, `ai/session-ai.ts`, `ai/ai-client.ts`, `index.ts`, `storage/database.ts`, `questions/service.ts`, `questions/ipc.ts`, `questions/database.ts`) have been fully migrated from `console.*` to structured pino logging with appropriate levels (`error`, `warn`, `info`, `debug`) and contextual properties (batch IDs, capture counts, durations, error messages).

**Renderer (debug utility)**: All renderer-side `console.log`, `console.warn`, and `console.error` calls have been replaced with a gated debug utility (`src/renderer/lib/debug.ts`). In development (`NODE_ENV === 'development'`), all debug methods output to the DevTools console as normal. In production builds, they are suppressed — keeping the console clean for end users and preventing error details from being exposed. The utility covers hooks (`useGlassMode`, `useAnalytics`), layout components (`AppSidebar`, `Titlebar`), and stores (`chat-store`, `settings-store`).

**Backend (CloudWatch JSON)**: `backend/src/lib/logger.ts` provides a zero-dependency structured logger that emits JSON via `console.log(JSON.stringify({...}))` for native CloudWatch Logs Insights parsing. Each log line includes `level`, `module`, `msg`, `timestamp`, and arbitrary context fields. The `withLogging(handler, name)` wrapper automatically logs request entry (`method`, `path`, `requestId`) and completion/failure (`statusCode`, `durationMs`, `err`) for every Lambda invocation. All 30 handler exports are wrapped with `withLogging`, enabling CloudWatch queries like `fields @timestamp, module, msg | filter level = 'error'`.

## Product Analytics

Nimbus includes product analytics using PostHog to track feature usage and performance metrics. Analytics are **enabled by default** — users can opt out from Settings > Privacy.

**Architecture**: Two SDK instances run in parallel:
- **Main process** (`src/main/lib/analytics.ts`): Uses `posthog-node`. Handles all server-side events (recording, sync, AI processing, API key generation). Initializes lazily from `POSTHOG_API_KEY` env var. The `trackEvent()` function checks consent on every call via `getSetting('analytics_enabled')`. On app quit, `shutdownAnalytics()` is awaited to flush all buffered events.
- **Renderer process** (`src/renderer/hooks/useAnalytics.ts`): Uses `posthog-js`. Provides a `useAnalytics()` hook returning a `track()` function for UI events. Configured with `autocapture: false`, `disable_session_recording: true`, `persistence: 'memory'`. The hook syncs opt-in/opt-out state with PostHog on every mount and when the setting changes.

**User consent**: The `analytics_enabled` boolean setting defaults to `true` (enabled by default, opt-out). Users can disable it from Settings > Privacy > Diagnostics > "Help improve Nimbus by sharing anonymous usage data". The setting is stored in SQLite, exposed via IPC, and managed in the Zustand settings store. The renderer hydrates this setting from the main process on startup (via `hydrateSettingsFromMain`) to ensure it stays in sync with the SQLite source of truth. Both main and renderer SDKs check consent before sending any event.

**Privacy protections**:
- Distinct ID is a SHA-256 hash of the Supabase user ID, not the raw ID or email
- No autocapture, session recording, or heatmaps in the renderer
- Events never include screenshot data, AI analysis text, workflow names, app names, bundle IDs, or URLs
- Default properties are limited to: `app_version`, `os_version`, `electron_version`, `node_version`, `stage`

**Tracked events**: `app_launched`, `recording_started`, `recording_stopped`, `session_completed` (includes `prompt_a_count` and `total_tokens_used` aggregates), `sync_batch_failed`, `ai_session_end_completed`, `chat_message_sent`, `mcp_key_generated`, `feature_used` (page navigation, tracked via `AppSidebar` on route changes), `search_performed` (workflow search, debounced 1s after typing stops in `TaskFilters`, includes `result_count`). All events fire at most once per session or on rare conditions — high-frequency per-batch/per-call events (`sync_batch_completed`, `ai_analysis_completed`) were removed to reduce noise.

**Environment variables**: `POSTHOG_API_KEY` and `POSTHOG_HOST` in `.env`. The renderer receives them at build time via `electron.vite.config.ts` define section as `VITE_POSTHOG_API_KEY` / `VITE_POSTHOG_HOST`.

**Lifecycle**: `initAnalytics()` is called during app initialization (after storage init, before window creation). `shutdownAnalytics()` flushes pending events during app cleanup. If `POSTHOG_API_KEY` is not set, both functions are silent no-ops.

---

## Testing

### Manual Tests

Manual test checklists live in [`docs/manual-tests/`](manual-tests/). Six documents cover recording & capture, AI & questions, sync & data, auth & account, navigation & UI, and MCP tools. Agents are instructed (via CLAUDE.md) to tell the user which specific checklist items to run after making changes that affect user-visible behavior.

### Automated Tests

Nimbus has four test suites managed via Vitest workspaces in a single `vitest.config.ts`:

### Main Process Tests (`--project main`)
Node.js environment tests for desktop-side services: AI prompts, capture engine, privacy filter, screen capture, question service, database, and sync. Run with `npx vitest run --project main`.

**Critical test coverage (TIER 1):**
- **Filesystem Security** (`storage/filesystem.test.ts`): Path traversal prevention (58 tests covering `../../../etc/passwd` attacks, symlink protection, extension validation), directory operations, file enumeration, and screenshot save/delete operations
- **IPC Handlers** (`ipc-handlers.test.ts`): All 30+ IPC handlers (64 tests) including session start/stop, window controls, question handlers, AI analysis retrieval, permissions, glass effects, and app info
- **Recording Control** (`recording-control.test.ts`): State machine orchestration (53 tests) covering start/pause/resume/stop transitions, rollback logic on failures, idempotency, and AI session coordination
- **Workflow Recovery** (`workflow-recovery.test.ts`): Crash recovery logic (34 tests) covering all 8 decision paths for stale workflows, data corruption, Prompt B retry, and deduplication guards

**Additional coverage:**
- AI prompts, capture engine, privacy filter, screen capture, question database (39 tests), chat service (24 tests), database operations, and sync engine
- **Auto-Name Tracking** (`auto-name-tracking.test.ts`): In-memory Set tracking which sessions were auto-named (8 tests) — mark/check/clear operations, idempotency, independent multi-session tracking
- **Quota Cache** (`quota-cache.test.ts`): In-memory quota status cache (11 tests) — synchronous getters/setters for exceeded/periodEnd state, async refresh from backend API with user auth check, error swallowing for graceful degradation

### Renderer Tests (`--project renderer`)
jsdom environment tests for the React UI layer using React Testing Library + `@testing-library/user-event`. A comprehensive test setup file (`src/renderer/test-setup.ts`) mocks the entire `window.api` preload bridge, framer-motion animations, sonner toasts, brand components, and browser APIs (localStorage, matchMedia, IntersectionObserver, ResizeObserver).

**Tested areas:**
- **Components**: RecordingStatus (status indicator + AI status), CaptureSettings (frequency slider, event toggles, screen selection), PrivacySettings (toggles, retention, blocked lists), OnboardingDialog (multi-step flow, navigation, completion), TasksEmpty and ChatEmpty (empty states)
- **Zustand Stores**: settings-store (all settings actions, dedup, clamping, reset, export), task-store (CRUD, filters, optimistic updates), workflow-store (start/stop recording, event handlers, error handling)

Run with `npx vitest run --project renderer`.

### Backend Tests (`cd backend && npm test`)
Vitest tests for Lambda handlers. Run separately from the backend directory.

**Critical test coverage:**
- **AI Proxy** (`handlers/ai-proxy.test.ts`): Multi-key Gemini round-robin failover (40 tests), rate limiting enforcement, quota checks, provider selection (Gemini/Grok), SSM parameter fetch, request validation (5MB limit), and upstream error handling
- **Health Checks** (`handlers/health.test.ts`): Database connectivity verification, S3 bucket accessibility, partial service failures (11 tests)
- **Usage Tracking** (`handlers/usage/current.test.ts`, `usage/batch.test.ts`): Usage percentage calculation, quota enforcement, batch validation 1-100 records, concurrent uploads (33 tests)
- **Questions** (`handlers/questions/get-pending.test.ts`): Pending question queries with expiry filtering, user isolation, ordering (14 tests)

### Integration Tests (`--project integration`)
Node.js environment tests in `tests/integration/` that validate data shape compatibility across pipeline stages and end-to-end cross-system flows. Test factories in `tests/integration/setup.ts` provide seed data for each pipeline stage. Run with `npx vitest run --project integration`.

**Data pipeline validation:**
- **Sync-to-backend** (`sync-to-backend.test.ts`): Validates that sync payloads (CaptureMetadata, AnalysisPayload, SessionResultsPayload) match backend handler expectations. Tests MCP Zod input schema validation (searchTasks, getTask, getWorkflow, searchPlatforms, askUser). Verifies cross-reference ID consistency within SessionResultsPayload (taskExecution→task, step→taskExecution, taskPlatform→task/platform). Validates ISO 8601 timestamp formatting across all date fields.
- **Analysis-to-Sync** (`analysis-to-sync.test.ts`): LocalCapture to CaptureMetadata mapping (JSON string parsing for active_app/mouse_position), LocalAnalysis to AnalysisPayload mapping (integer-to-boolean conversion for understanding_changed, JSON-to-object parsing for input_context/tokens_used, Unix-ms-to-ISO-string for created_at), PrepareUploadCapture shape, CapturesBatchRequest wrapping, sync_status transitions, RetryInfo shape, SessionResultsPayload referential integrity, and edge cases (null fields, empty JSON, boundary values).
- **Prompt B Post-Processing** (`prompt-b-postprocessing.test.ts`): Validates Prompt B response parsing (valid JSON, invalid JSON fallback, partial responses, snake_case-to-camelCase mapping, confidence clamping, missing field defaults, markdown code block extraction). Tests task matching rules (case-insensitive exact match, fuzzy substring match, no-match creates new task, occurrence count increment simulation). Tests platform matching rules (bundle ID exact match, domain normalization stripping www. and trailing slash, case-insensitive name match, substring name match, matching priority order: bundle ID > domain > name). Tests platform knowledge merge fallback (concatenation with double newline separator). End-to-end parse-then-match flow tests verify parsed Prompt B output integrates correctly with matching functions.
- **Backend-to-MCP** (`backend-to-mcp.test.ts`): Validates that Prisma query results transform into correct MCP output shapes (SearchTasksOutput, GetTaskOutput, SearchWorkflowsOutput, GetWorkflowOutput, SearchPlatformsOutput). Tests the MCP response wrapper structure (`{ data: T, meta: { requestId, took } }`). Verifies GetWorkflowOutput task deduplication (multiple executions of the same task produce only one entry). Validates SearchPlatformsOutput related_tasks sorting by occurrence_count descending. Tests screenshot URL handling in step outputs (null and valid URL values). Verifies empty result set handling across all output types. Tests buildWorkflowName truncation logic and formatExecutionContext field concatenation.
- **Data Shape Consistency** (`data-shapes.test.ts`): End-to-end data shape validation across the full pipeline: RawCapture to LocalCapture (object-to-JSON-string serialization, snake_case field mapping, addition of id/sync_status/sync_attempts), LocalCapture to CaptureWithScreenshot (JSON-string-to-object parsing, snake_case-to-camelCase key renaming for activeApp, screenshotBase64 addition), CaptureWithScreenshot to PromptAResponse (AI input shape validation, response shape verification), LocalCapture to CaptureMetadata sync payload (JSON parsing, workflowId camelCase mapping), LocalAnalysis to AnalysisPayload (integer-to-boolean for understanding_changed, JSON-to-object parsing for input_context/tokens_used, Unix-ms-to-ISO for created_at), CaptureMetadata to Cloud Capture Prisma model (timestamp-to-BigInt, snake_case-to-camelCase field mapping), AnalysisPayload to Cloud Analysis Prisma model, SessionResultsPayload to Cloud Task/Platform Prisma models (including join tables), Cloud Task to SearchTasksOutput MCP output (occurrenceCount-to-occurrence_count, Date-to-ISO-string for last_performed), Cloud Platform to SearchPlatformsOutput (nested related_tasks with occurrence_count sorting). Also validates data consistency: all factory UUIDs match UUID format, timestamps round-trip between Unix ms and ISO strings, JSON roundtrip preserves all payload types, and required fields are never undefined across all factory outputs.

**End-to-end cross-system flows:**
- **Recording Lifecycle** (`recording-lifecycle.test.ts`): Full flow from session start → capture batching → Prompt A (first at 30s with ALL captures, then 5-screenshot sliding window) → session end → Prompt B task/platform generation → sync queue population. Validates dual table creation (task_sessions + workflows with same ID), screenshot hash-based deduplication, analysis storage with understanding/confidence/tokens, summary updates in both tables, and cross-system ID consistency.
- **Question System Flow** (`question-system-flow.test.ts`): Question generation in Prompt A → storage with 24h expiry → IPC delivery to UI → user actions (answer/dismiss/snooze) → answer inclusion in next Prompt A call. Tests all 3 question modes (curious, interactive, off) with mode line validation, Q&A formatting ("Q: text\nA: answer"), and full workflow integration.
- **Offline Sync Recovery** (`offline-sync-recovery.test.ts`): Network state machine (pending → syncing → synced transitions, offline pause/resume), exponential backoff retry (1s, 2s, 4s, 8s, 16s capped at 60s, max 5 retries), batch processing (50 captures per batch), concurrent S3 uploads (5 at a time with 60s timeout), sync cleanup (delete synced captures >360 days, enforce 10GB storage limit), and retry logic (retries on network errors/5xx but NOT 400/401, permanent failure after 5 attempts).
- **Task/Platform Matching** (`task-platform-matching.test.ts`): Task matching via three tiers: exact name (case-insensitive) → fuzzy substring → AI semantic matching (single batched LLM call with confidence threshold > 0.8). Occurrence count increment on match. Platform matching by bundle ID → normalized domain (strips www., trailing /) → name (exact + substring). Knowledge merge with AI fallback to concatenation. Match priority validation and end-to-end task/platform processing.
- **Privacy Filter Chain** (`privacy-filter-integration.test.ts`): 6-layer privacy protection (password managers → user-blocked apps → private browsing → default blocked URLs → user-blocked URL patterns → sensitive window titles). Validates layer priority ordering, sensitive title content never logged (security requirement), stats tracking for all block types, and full chain integration.
- **API Key Lifecycle** (`api-key-lifecycle.test.ts`): API key fetch from backend → encryption via Electron safeStorage → 24h expiry tracking → automatic refresh on expiry → proxy mode vs direct mode. Tests error handling (401, 500, network errors) and full lifecycle integration (fetch → store → expire → refresh → success).
- **MCP API Auth Flow** (`mcp-api-auth-flow.test.ts`): API key format validation (nimbus_<64 chars>) → SHA-256 hashing and database lookup → rate limit enforcement (minute/hour/day sliding windows) → 429 responses with X-RateLimit-* headers → dual auth support (API key + JWT) → schema validation for all MCP tools (searchTasks, getTask, getWorkflow, searchPlatforms, askUser, getQuestionStatus).

### Smoke Tests (`npm run test:smoke`)
Playwright-based Electron smoke tests that launch the real built app and verify critical paths end-to-end. The app must be built first (`npm run build`). Tests run in **test mode** (`NIMBUS_TEST_MODE=true`), which:
- Uses a temporary user-data directory (isolated SQLite database per run)
- Skips auto-login, sync service, AI orchestrator, analytics, auto-updater
- Suppresses DevTools, tray creation, power monitor, and global shortcuts
- Lazy-loads Sentry to avoid module-level crashes

**Test files** (`tests/smoke/`):
- `app-launch.test.ts`: Window creation, visibility, title, dimensions, no renderer errors, crash stability
- `navigation.test.ts`: Auth page rendering, sidebar navigation (Dashboard/Workflows/Chat/Settings), page-level error checking (skipped when unauthenticated)
- `recording.test.ts`: IPC recording status query, main-process start/stop recording, dashboard recording UI (skipped when unauthenticated)
- `settings.test.ts`: Settings page load, toggle switches, setting persistence across navigation (skipped when unauthenticated)
- `clean-exit.test.ts`: Graceful shutdown with clean exit code

Tests that require authentication are properly skipped with descriptive messages when no credentials are available. Run with `npm run test:smoke` (requires `npm run build` first).

### Running All Desktop Tests
```bash
npm run test        # Runs main + renderer + integration projects
npm run test:watch  # Watch mode
npm run test:smoke  # Playwright Electron smoke tests (requires build)
```

---

## Performance Instrumentation

The desktop app includes a lightweight performance timing system for measuring latency in hot paths during development.

**Enabling**: Set `NIMBUS_PERF=1` environment variable before running the app. When disabled (default), all instrumentation has zero overhead via a no-op sentinel pattern.

**What's instrumented**:
- **Capture engine** (`performCapture`): active window lookup, URL extraction, privacy check, screenshot capture, duplicate detection, storage write
- **Storage save** (`saveCapture`): image compression (sharp WebP), filesystem write, database write, sync queue
- **AI client** (`analyze`): message building, API call

**Log output**: Structured timing via Pino at `debug` level. Example:
```
perf capture.periodic=142ms (activeWindow=12ms urlLookup=5ms privacy=3ms screenshot=89ms dedup=2ms storage=31ms)
perf storage.saveCapture=98ms (setup=2ms compression=45ms fsWrite=18ms dbWrite=30ms syncQueue=3ms)
```

**Benchmarks**: Run `npm run bench` to execute Vitest benchmarks (config: `vitest.bench.config.ts`) for CPU-bound operations. Benchmark files (`*.bench.ts`) live next to source files:
- `src/main/capture/privacy-filter.bench.ts` — `checkPrivacy()` throughput across all 6 filter layers
- `src/main/capture/screen-capture.bench.ts` — MD5 hash, perceptual hash (dHash), Hamming distance, duplicate detection
- `src/main/storage/compression.bench.ts` — sharp WebP/JPEG compression, thumbnail creation, full pipeline (requires native sharp)
- `src/main/storage/database.bench.ts` — `saveCapture`, `addToSyncQueue`, `getCaptures` with mocked better-sqlite3

**Implementation**: `src/main/lib/perf.ts` provides `PerfTimer`, `timeAsync`, and `timeSync` utilities built on Node.js `performance.mark()`/`performance.measure()`.

---

## Key Numbers

### Capture Engine

| Setting | Value |
|---------|-------|
| Periodic capture interval | 3s (user-configurable 1-10s) |
| Click debounce | 100ms |
| Keypress debounce | 3000ms |
| Active window poll interval | 1500ms |
| Browser URL poll interval | 1s |
| Inactivity threshold | 2 minutes |
| Screenshot compression | WebP, quality 40, max 1920px |
| Deduplication threshold | 95% similarity (dHash perceptual hash) |

### AI Processing

| Setting | Value |
|---------|-------|
| First AI call delay | 30s after session start |
| AI sliding window | Last 5 screenshots (shrinks 5→3→1 on token limit, resets to 5 on success) |
| AI concurrency | 1 (sequential calls) |
| AI retry attempts | 3 (exponential: 1s, 2s, 4s) |
| AI pause after repeated failure | 60s |
| Default AI provider | Grok (`grok-4-1-fast`, 480 req/min) — Gemini available (`gemini-3-flash-preview`, 1000 req/min) |
| AI model (Chat) | Backend-configurable via SSM (default: grok-4-1-fast) |
| AI model config refresh | Every 5 minutes from GET /config/ai-models |
| AI temperature | 0.3 |
| AI key refresh interval | 24 hours |

### Storage & Sync

| Setting | Value |
|---------|-------|
| Default storage limit | 10GB |
| Cloud poll loop interval | 10s (fixed) |
| Upload loop interval | 5s active, 30s idle (after 3 empty ticks) |
| Sync batch size | 50 |
| Concurrent upload streams | 5 |
| Upload timeout per file | 60s |
| Sync retry max | 5 attempts (backoff cap 60s) |
| Network change detection | Event-driven (Electron `net` online/offline events) |
| Default data retention | 360 days |
| Retention pre-deletion warning | 10 days before expiry |
| Retention notification throttle | Once per 24 hours |
| Cleanup cycle interval | 6 hours |

### MCP API

| Setting | Value |
|---------|-------|
| Lambda memory | 512MB |
| Lambda timeout | 30 seconds |
| Rate limit | 100/min, 1,000/hr, 10,000/day |
| API key default TTL | 1 year (365 days) |
| API key max TTL | 2 years (730 days) |
| Max active API keys per user | 25 |
| API key expiring-soon threshold | 30 days |

### Questions

| Setting | Value |
|---------|-------|
| Question delivery | IPC events (real-time) |
| Question expiry | 24 hours |
| Max pending per user | 10 |
| Default snooze | 1 hour |

### Chat

| Setting | Value |
|---------|-------|
| Retrieved tasks per query | 5 |
| Retrieved platforms per query | 3 |
| Chat history sent to Gemini | Last 20 messages |
| AI model | gemini-3-flash-preview |
| AI temperature | 0.3 |
| Max chat sessions | 100 (LRU eviction) |
| Max messages per session | 1000 |
| Max total chat storage | 50MB |
| Response delivery | Streaming (AIClient) / single chunk (AIProxyClient) |

### UI

| Setting | Value |
|---------|-------|
| Timeline time grouping | 15 minutes |
| Floating panel size (compact) | 180x44px |
| Floating panel size (question) | 520x520px |

## Build & Distribution

The desktop app is packaged using electron-builder (v25). Configuration lives in `electron-builder.yml` at the project root.

**Current distribution model**: Unsigned builds for early testing. No Apple Developer account or code signing. The GitHub Release description includes installation instructions with two Gatekeeper bypass methods: right-click → Open, or `xattr -cr /Applications/Nimbus.app` in Terminal.

**Build command**: `CSC_IDENTITY_AUTO_DISCOVERY=false npm run package:mac`

**Output** (in `dist/`):
- `Nimbus-{version}-mac-arm64.dmg` — DMG installer with drag-to-Applications layout
- `Nimbus-{version}-arm64-mac.zip` — Compressed zip for direct distribution

**Architecture**: arm64 only (Apple Silicon). Native modules (`better-sqlite3`, `sharp`, `uiohook-napi`, `active-win`, `electron-liquid-glass`) are excluded from asar packaging via `asarUnpack` since they contain platform-specific binaries.

**macOS permission prompts**: The app's `Info.plist` includes usage descriptions for Screen Recording (`NSScreenCaptureUsageDescription`) and Accessibility (`NSAppleEventsUsageDescription`), configured via `extendInfo` in `electron-builder.yml`.

**Signing upgrade path**: When ready to sign ($99/year Apple Developer Program), set `identity` to the signing identity string, re-enable `hardenedRuntime: true`, add `entitlements` paths, and configure notarization via `afterSign` hook or `notarize` config.

### Auto-Update

Nimbus uses `electron-updater` to check for and install application updates automatically. The update provider is GitHub Releases, configured in `electron-builder.yml`.

**How it works:**
1. On app launch (10s delay to avoid blocking startup), the auto-updater checks GitHub Releases for a newer version
2. Periodic checks run every 4 hours thereafter
3. If an update is available, a toast notification appears with the new version number and a "Download" button
4. A compact persistent update action appears in the sidebar footer (below Settings), so update controls remain accessible even if toasts are dismissed
5. Sidebar update action states:
   - `Update vX.Y.Z` when available
   - `Downloading N%` while downloading
   - `Install vX.Y.Z` when ready to restart
   - `Retry update` if the download fails
6. Downloads are NOT automatic — the user must click to start the download
7. During download, a progress toast shows the percentage
8. After download completes, a "Restart" toast lets the user quit and install immediately
9. If the user dismisses the toast, the update installs silently on next app quit (`autoInstallOnAppQuit = true`) and can also be installed immediately from the sidebar action
10. Renderer-side updater state guards prevent duplicate downloads and avoid regressing from `downloading`/`downloaded` back to `available` if late events arrive out of order

**Development mode:** The auto-updater is completely skipped when `app.isPackaged` is false, preventing crashes from the missing `app-update.yml` that electron-builder generates during packaging.

**Code signing:** The app is distributed unsigned (`identity: null` in electron-builder.yml). Without an Apple Developer account, `electron-updater` falls back to SHA512 hash verification using `latest-mac.yml` instead of code signature checks. Users must bypass Gatekeeper on first install (right-click → Open, or `xattr -cr Nimbus.app`), but all subsequent updates are automatic.

**Private repo support:** If the GitHub repo is private, `electron-updater` needs a token to access the Releases API. Set the `UPDATER_GITHUB_TOKEN` env var at build time (a GitHub PAT with `contents:read` scope). The token is baked into the binary via `electron.vite.config.ts` define and set as `process.env.GH_TOKEN` at runtime for `electron-updater` to pick up. Public repos don't need this.

**Error handling:** Background update-check errors (e.g. 404 from a private repo without a token) are logged but NOT shown to the user. Only errors during an active user-initiated download are surfaced as error toasts in the renderer.

**Implementation:** `src/main/auto-updater.ts` manages the update lifecycle. IPC channels (`updater:check`, `updater:download`, `updater:install`) allow the renderer to trigger actions. Update events are forwarded to the renderer via IPC and rendered in two surfaces: sonner toasts and a persistent sidebar action (`AppLayout.tsx` + `AppSidebar.tsx`).

| Setting | Value |
|---------|-------|
| Initial check delay | 10 seconds after launch |
| Periodic check interval | 4 hours |
| Auto-download | No (user-initiated) |
| Auto-install on quit | Yes |
| Update provider | GitHub Releases (`mabouzeid04/nimbus`) |

### Post-Update Permission Recovery (macOS)

When a new version of Nimbus is installed (via DMG or auto-update), the app binary's code directory hash changes. macOS TCC (Transparency, Consent, and Control) entries from the previous version become **stale** — they appear as "granted" in System Settings but the system APIs (`systemPreferences.getMediaAccessStatus`, `isTrustedAccessibilityClient`) return `denied`. This silently breaks screen recording and accessibility features.

**How it works:**
1. On every launch, Nimbus stores its version in SQLite settings (`last_run_version`)
2. If the stored version differs from `app.getVersion()`, a version change is detected
3. If permissions are denied after a version change, Nimbus runs `tccutil reset ScreenCapture com.nimbus.app` and/or `tccutil reset Accessibility com.nimbus.app` to clear the stale TCC entries
4. The renderer is notified via `permissions:stale-after-update` IPC event
5. The onboarding permissions step (step 1) is re-shown so the user can grant fresh permissions

**Why `tccutil reset`:** This macOS command clears the stale permission entries from the TCC database. It works without `sudo` for the app's own bundle ID. After reset, the user gets fresh native macOS permission prompts instead of silently broken permissions.

**Implementation:** `handleStalePermissionsAfterUpdate()` in `src/main/index.ts`, called during `initializeApp()` after `logPermissionsStatus()`. The renderer listens in `App.tsx` and calls `reopenPermissions()` on the onboarding store.

## CI/CD Pipelines

Three GitHub Actions workflows automate quality checks, desktop releases, and backend deployment.

### PR Checks (`.github/workflows/pr-checks.yml`)
Runs on every pull request to `main` or `staging`. Three parallel jobs enforce quality gates:
- **Desktop**: lint, typecheck, format check, and tests
- **Backend**: typecheck and tests (generates Prisma client first)
- **MCP Server**: typecheck

Uses `npm ci --ignore-scripts` on Linux runners because the root `postinstall` script runs `@electron/rebuild --arch=arm64` which only works on macOS.

### Desktop Release (`.github/workflows/desktop-release.yml`)
Triggered by pushing a `v*` tag (e.g., `v0.2.0`). Runs on `macos-latest`:
1. Installs dependencies and builds the Electron app
2. Uploads Sentry source maps (when SENTRY_AUTH_TOKEN is set)
3. Uploads DMG and ZIP as build artifacts
4. Creates a **draft** GitHub Release with installation instructions (Gatekeeper bypass steps) followed by auto-generated changelog — must be manually published after verification

Code signing and notarization are commented out — they require an Apple Developer account (post-launch). Uncomment the CSC_LINK/APPLE_ID env vars in the workflow when ready.

Build-time env vars (API_BASE_URL, SUPABASE_URL, SUPABASE_ANON_KEY, Sentry DSN, PostHog) are baked into the app since packaged Electron has no `.env` at runtime.

### Backend Deploy (`.github/workflows/backend-deploy.yml`)
Triggered on push to `staging` or `main` when files change in `backend/` or `prisma/`:
1. Generates Prisma client
2. Runs backend tests
3. Deploys via Serverless Framework to the appropriate stage
4. All required env vars (DATABASE_URL, SUPABASE_URL, S3_CAPTURES_BUCKET, etc.) come from GitHub Secrets

### Release Workflow
Convenience scripts in `package.json`: `npm run release` (patch), `release:minor`, `release:major`. These bump the version, commit, create a `v*` tag, and push — triggering the Desktop Release workflow automatically.

### Public Repo Sanitization
Nimbus treats public sharing as a release mode with explicit safeguards:
- `.env.example` is the only tracked environment template. `.gitignore` blocks every other `.env*` variant so developer-specific and production credentials stay local-only.
- `npm run audit:public` scans tracked files for committed env files, common token formats, private key blocks, and non-placeholder values for sensitive variables such as Supabase, database, Sentry, PostHog, and AI provider credentials.
- PR CI runs the public audit alongside lint, typecheck, and tests so a secret leak is caught before merge instead of during manual repo review.
- Public-facing documentation uses placeholder infrastructure identifiers instead of live deployment-specific values, reducing accidental disclosure when the repository is shared outside the private team context.

## Release Discovery Workspace (Local Process)

To support high-throughput pre-production readiness work, Nimbus can be audited using a local-only, gitignored discovery board at `.release-readiness-discovery/`.

This workspace is intentionally separated from product code and committed docs:
- It is used for parallel, discovery-only sessions (no implementation edits in worker sessions).
- Work is organized as prioritized tasks (`P0`, `P1`, `P2`) with per-task claim files to avoid session collisions.
- Findings are documented as standalone reports under `findings/p0`, `findings/p1`, and `findings/p2` with evidence and recommended remediation plans.

This process increases launch readiness throughput while keeping production behavior unchanged until fixes are explicitly implemented in normal development workflows.
