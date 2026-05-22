# Nimbus Roadmap

> Prioritized feature roadmap for Nimbus. Each item is tagged by the area of the platform it affects.
>
> **Tags:** `Data` `Search` `UX` `AI` `Infra` `Security` `API` `Platform`

---

## P0 — Critical Path

Items that block production readiness or core product value.

---

### Fix race conditions across desktop app and backend `Infra` `Security`

A full-codebase audit identified 36 race conditions — 10 critical, 16 high, 10 medium — spanning the capture engine, AI service, sync engine, storage layer, auth/IPC, and backend Lambdas. The critical issues include data loss scenarios (captures stuck in sync limbo, silent backup corruption), auth failures (concurrent token refreshes, logout during active recording), and resource leaks (duplicate uploads, storage limit bypass).

**Full audit:** [docs/RACE-CONDITIONS.md](RACE-CONDITIONS.md)

**Top 5 fixes (each resolves multiple findings):**
- Atomic sync batch fetch+mark (eliminates duplicate uploads)
- Token refresh lock / promise deduplication (fixes auth races in sync and AI)
- Recording start/stop guard + callback ordering (prevents duplicate workflows and null refs)
- Await backup + fix shutdown ordering (prevents silent corruption)
- Coordinated logout sequence (stops all subsystems before clearing tokens)

**Where:** `src/main/capture/`, `src/main/ai/`, `src/main/sync/`, `src/main/storage/`, `src/main/auth/`, `backend/src/lib/`

**Impact:** Eliminates silent data loss, auth failures, and resource waste. Required for production stability.

---

### Separate production database `Infra` `Security`

Create a dedicated Supabase project for production on the Pro plan ($25/mo). Dev and production currently share one free-tier project — a bad migration could wipe production data, and there are no daily backups.

**What to do:**
- Create `nimbus-production` Supabase project on Pro plan (same region as Lambda)
- Run Prisma migrations on the new production database
- Update `.env.production` with new `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_JWT_SECRET`
- Migrate existing production data if needed
- Redeploy backend with `--stage prod` pointing to the new database
- Keep the existing free-tier project for dev/staging only

**Impact:** Eliminates shared-state risk between environments. Enables daily backups with 7-day retention, higher connection limits, and no project pausing.

---

### Ground platform matching in capture data, not AI names `AI` `Data`

Platform fragmentation is the single biggest data quality problem in Nimbus. Right now, Prompt B extracts platform names from its analyses (e.g., "Chrome"), and the post-processing matches those names against existing platform records. But the actual captures already contain ground-truth bundle IDs and URLs. If Prompt B says "Chrome" but the capture metadata says "Google Chrome" with bundle ID `com.google.Chrome`, the system can fragment into duplicate platform records — each with partial knowledge.

Additionally, `deduplicatePlatforms()` enrichment is broken for web apps — it matches captures to platforms by `capture.activeApp.name == platform.name`, so "Google Chrome" never matches "Salesforce" and web platforms never get enriched with real domains.

**The fix:** After Prompt B returns, use one AI call to resolve which real capture identifiers (bundleIds, domains) belong to which Prompt B platforms, then enrich identifiers before the existing matching pipeline runs. This gives `findMatchingPlatform()` ground-truth data instead of AI-guessed identifiers, making tiers 1-2 (bundleId/domain) match reliably. Also fix dedup enrichment to use identifier-based matching instead of broken name matching.

**Full design:** [docs/capture-first-platform-matching.md](capture-first-platform-matching.md)

**Where:** `src/main/ai/session-ai.ts`, `src/main/ai/prompts.ts`

**Impact:** Eliminates the most common source of duplicate platforms. Platform knowledge stops fragmenting across records. Agents get one rich knowledge document per platform instead of scattered partial knowledge across 2-3 records.

---

### Mid-session analysis consolidation `AI` `Data`

**Full spec:** [docs/mid-session-consolidation-spec.md](mid-session-consolidation-spec.md)

During long recording sessions, raw Prompt A analyses accumulate and Prompt B quality degrades — it can't effectively break down tasks from hours of unstructured observations. The system needs periodic checkpoints that extract structured task/step/platform data mid-session, so each AI call only processes a manageable segment.

**Solution:** Introduce Prompt C (mid-session checkpoint) that fires every ~20 analyses. Both Prompt C and a new Prompt B checkpoint mode share a unified delta-only output contract — they receive the full accumulated ledger (tasks + platforms) as read-only context and output only new/modified data via three action types: `new`, `complete_boundary`, `add_steps`. Completed tasks are written to DB immediately; in-progress boundary tasks carry forward to the next segment.

**Key design decisions:**
- Delta-only output: never re-output unchanged tasks, reducing noise and preserving quality
- Boundary task handling: tasks in_progress at segment boundaries carry `trailing_activity` context to the next run
- Shared SYSTEM_PREAMBLE prepended to all task-extraction prompts (Prompt B, Prompt C)
- Sessions < 20 analyses use original Prompt B unchanged (short session fallback)
- Crash recovery: checkpoint state is in-memory; falls back to original Prompt B with all raw analyses from SQLite

**Where:** `src/main/ai/session-ai.ts` (orchestration, ledger state, consolidation trigger), `src/main/ai/prompts.ts` (Prompt C template, Prompt B checkpoint mode, new types)

**Impact:** Enables arbitrarily long recording sessions with consistent AI quality. Each segment processes ~5 minutes of activity instead of hours.

---

## P1 — High Priority

Features that significantly improve data quality, agent value, and user trust.

---

### Expose raw analyses to MCP API `API` `Data`

The most granular understanding Nimbus has — the Prompt A real-time analyses — is invisible to agents. Agents can see structured tasks and platform knowledge (Prompt B output) but never the moment-by-moment observations that produced them. This is like giving someone a book summary but hiding the chapters.

**Why this matters for agents:** An agent trying to automate a workflow needs to understand not just "what task was performed" but "what happened at each moment" — what the user was looking at, what they clicked, what changed on screen. The analyses contain this, but agents can't access them.

**What to do:**
- Add `nimbus_search_analyses` MCP tool: search analysis text within a workflow or globally, with temporal filters
- Add `nimbus_get_workflow_analyses` MCP tool: return the full analysis chain for a workflow (ordered by position), including confidence, timestamps, and understanding text
- Add corresponding backend handlers with pgvector semantic search on analysis understanding text
- Include the triggering capture's metadata (app, URL, trigger type) alongside each analysis
- Rate limit appropriately (analyses are numerous — paginate with cursor)

**Where:** `backend/src/handlers/mcp/`, `packages/mcp-server/src/index.ts`, `prisma/schema.prisma` (add embedding column to analyses)

**Impact:** Agents get 10x richer context. Instead of just "Submit expense report" (task), they get the play-by-play: "Opened Chrome → navigated to Concur → clicked New Report → filled in date field → attached receipt PDF → clicked Submit." This is the difference between a recipe title and actual cooking instructions.

---

### Privacy-aware gap markers `Data` `AI`

When a capture is blocked (banking site, password manager, private browsing), the AI currently sees nothing — a gap in the timeline. This means agents learn workflows with mysterious holes. The user switches to their bank for 2 minutes, then back to their spreadsheet, and the AI has no idea what happened in between. It can't even say "the user did something private for 2 minutes."

**The fix:** When a capture is privacy-blocked, still record a lightweight "gap marker" in the analysis timeline:
- Timestamp of the blocked capture
- Duration of the privacy gap (from first block to first non-blocked capture)
- Reason category: `password_manager`, `banking`, `private_browsing`, `user_blocked_app`, `user_blocked_url`, `sensitive_title`
- NO content: no app name, no URL, no window title, no screenshot

**What to do:**
- In the privacy filter, when a capture is blocked, emit a `privacy-gap-start` event with timestamp and reason category
- When the next non-blocked capture arrives, emit `privacy-gap-end` with duration
- Store gap markers in the analyses table (or a new `privacy_gaps` table) with the session ID
- Include gap markers in Prompt A/B context so the AI can note "user performed a private action for N seconds"
- Prompt A system prompt should be updated to acknowledge gaps: "If you see a privacy gap marker, note the user did something private but do not speculate about what."

**Where:** `src/main/capture/privacy-filter.ts`, `src/main/ai/prompts.ts`, `src/main/ai/session-ai.ts`, `src/main/storage/database.ts`

**Impact:** AI understanding becomes continuous even across privacy blocks. Agents learn "the user checks their bank between submitting the expense report and returning to the spreadsheet" without seeing any banking content. Workflows stop having unexplained time gaps.

---

### Task matching: fix fuzzy "contains" false positives `AI` `Data`

The current 3-tier task matching goes: exact name → fuzzy "contains" → semantic AI match. The fuzzy tier is dangerous: "Review PR" matches "Review", "Deploy" matches "Deployment pipeline", "Test" matches "Write tests for auth module." This creates incorrect task merges that corrupt occurrence counts and knowledge.

**The fix:** Reorder matching to: exact name → semantic AI match → create new. Remove the fuzzy "contains" tier entirely, or tighten it significantly (require both names to be within 20% length of each other AND one contains the other).

**What to do:**
- In `session-ai.ts` task matching, remove or restrict the substring-contains check
- Move the semantic AI match to tier 2 (right after exact match)
- Semantic matching is already batched in a single AI call — no cost increase
- If semantic match fails (AI unavailable), fall back to creating a new task (safer than wrong merge)
- Add a name-length ratio check if keeping fuzzy: `Math.abs(a.length - b.length) / Math.max(a.length, b.length) < 0.3`

**Where:** `src/main/ai/session-ai.ts` (task matching logic)

**Impact:** Tasks stop incorrectly merging. "Deploy to staging" and "Deploy to production" remain separate tasks with separate knowledge. Agents get accurate occurrence counts and descriptions.

---

### Task Canvas — agent-driven data editing `UX` `AI` `Data`

AI-generated task and platform knowledge is inherently lossy. Users need a way to correct, enrich, and refine captured data — adding conditional notes to steps, fixing inaccurate descriptions, filling in missing context. The Task Canvas is a two-panel view (data display + agent chat) where users talk to an AI that proposes structured edits as inline diffs. Changes require explicit accept/reject, and accepted changes can be undone. Edited data is protected from future AI overwrites via `user_verified` / `user_edited` flags.

Applies to both tasks and platforms. The agent can rewrite descriptions, add conditional logic to steps ("skip if amount < $500"), update platform knowledge, and add missing context. All edits flow through the agent — no direct inline editing.

**Full spec:** [docs/task-canvas-spec.md](task-canvas-spec.md)

**Where:** New `src/main/canvas/` service + IPC, new `src/renderer/components/canvas/` UI, new backend endpoints (`PUT /platforms/:platformId`, `PUT /steps/:stepId`), Prisma migration (Platform `userEdited` field)

**Impact:** Users become the authority on their own workflow data. Corrected data stays corrected across future recordings. Agents get richer, more accurate task playbooks.

---

### Connect frontend search to backend `Search` `UX`

The app's search bar only filters items already loaded on screen. It doesn't query the cloud. Users can only search through ~50 visible items while their full history (potentially thousands of recordings) is unsearchable from the app.

**Where:** Frontend stores use client-side filtering instead of calling backend search endpoints.

---

### Task merge and split `UX` `Data`

The task store has merge and split operations but they're commented out with TODO markers. Users can't organize their tasks — merging duplicates or splitting overly broad tasks.

**Where:** `src/renderer/stores/task-store.ts`

---

### Capture-derived step timestamps `Data` `API`

Steps currently have position numbers but no timestamps. Since every step references a capture (via `capture_id`) and every capture has a timestamp, the step timestamp is free data that's being thrown away. Without it, agents can't know that step 3 took 45 seconds while step 7 took 5 minutes — critical for understanding which steps are complex and which are quick.

**What to do:**
- In the Prompt B post-processing (`session-ai.ts`), when creating steps, look up the referenced capture's timestamp and store it on the step
- Add a `performed_at` column to the Step model in Prisma
- Include timestamps in `nimbus_get_task` MCP responses
- Calculate and expose step durations (time between consecutive steps)

**Where:** `src/main/ai/session-ai.ts`, `prisma/schema.prisma`, `backend/src/handlers/mcp/get-task.ts`

**Impact:** Agents learn the temporal rhythm of tasks. They know "uploading the file takes 30 seconds, wait for it" vs "clicking Submit is instant." This is the difference between an agent that blindly executes steps and one that understands pacing.

---

## P2 — Quality of Life

Improvements that refine the user experience and strengthen trust.

---

### Getting-started nudge on dashboard `UX`

New users often don't know what to record first. Add a dismissible bubble/card to the dashboard that says something like: "Not sure what to record? Just hit Record and do your work as usual. When you're done, ask your AI agent what it feels confident it can take off your plate." Once dismissed, it never comes back.

**What to do:**
- Add a `getting_started_dismissed` flag to local settings (SQLite `settings` table)
- Show a dismissible card/bubble on the dashboard when the flag is false and the user has zero completed workflows
- Dismiss on click (X button) or automatically after the user's first completed recording
- Persist dismissal so it never reappears

**Where:** `src/renderer/components/dashboard/`, `src/main/storage/database.ts` (settings flag), `src/preload/index.ts` (IPC if needed)

**Impact:** Reduces first-session friction. Users stop overthinking "what should I record?" and just start — which is exactly when Nimbus delivers the most value.

---

### Recording transparency in floating panel `UX`

During recording, the floating panel shows "Observing" and nothing else. Users have no idea what's being captured, how often, or whether the AI is actually working. This erodes trust — the system feels like a black box.

**What to do:**
- Show a subtle capture counter in the floating panel: "42 captures" (incrementing live)
- Show AI status: "AI analyzing..." when Prompt A is in-flight, "AI idle" otherwise
- Add a tooltip on "Observing" that explains: "Capturing screenshots every 3s. Keystrokes and clicks also trigger captures. Only screenshots are recorded — no audio, video, or keystroke content."
- When the AI completes an analysis, briefly flash "AI updated" for 2 seconds

**Where:** `src/renderer/components/floating/FloatingPanel.tsx`, `src/main/capture/engine.ts` (emit capture count), `src/main/ai/session-ai.ts` (emit AI status)

**Impact:** Users understand what the system is doing in real-time. Builds trust through transparency. Reduces "is it even working?" anxiety during first recordings.

---

### Platform knowledge versioning `Data` `AI`

When Prompt B updates a platform's knowledge, the update either merges via AI or concatenates on failure. Over many sessions, knowledge documents grow, become contradictory, or lose important early observations. There's no history — if a bad merge corrupts the knowledge, the original is gone.

**What to do:**
- Add a `knowledge_history` table (or JSONB array on Platform) storing previous knowledge versions with timestamps
- Before any knowledge update, snapshot the current version
- Cap history at 10 versions (FIFO)
- Expose version history in the Platform detail view so users can see how knowledge evolved
- If a merge produces worse output, the user or an AI can revert to a previous version

**Where:** `prisma/schema.prisma`, `src/main/ai/session-ai.ts` (knowledge merge logic), `src/renderer/components/library/PlatformDetail`

**Impact:** Platform knowledge becomes append-only (safe). Bad merges are recoverable. Users can see knowledge improving over time, building trust in the system.

---

### Blocked-app indicator on floating recorder `UX`

When the user switches to a privacy-blocked app during recording, the floating control bar should visually signal that capture is paused. Currently the bar looks the same whether captures are flowing or silently skipped. Users have no way to tell their recording is temporarily not capturing.

**Note:** The "Private" amber indicator was added since this was written. This item is now about enriching it — show which category triggered the block (app, URL, or title) in a tooltip, and show a per-session privacy block count so users can verify the filter is working.

**Where:** `src/main/capture/privacy-filter.ts`, `src/renderer/components/floating/FloatingPanel.tsx`

---

### Question auto-inference `AI`

When a question expires unanswered, the AI should make its best guess instead of discarding it. Currently the expiration handler just logs and moves on. The AI had a reason for asking — it should commit to its best interpretation and mark it as inferred (lower confidence).

**What to do:**
- On question expiry, create an "inferred answer" based on the AI's analysis context at the time of asking
- Mark the answer as `source: 'inferred'` (vs `source: 'user'`) so Prompt B can weigh it appropriately
- Use the question's suggested answers as candidates — pick the one most consistent with subsequent analyses
- If the AI later gets a contradicting signal, flag the inference for user review

**Where:** `src/main/questions/service.ts`, `src/main/ai/session-ai.ts`

**Impact:** Questions always produce value. Even unanswered questions contribute to understanding. The AI doesn't lose context just because the user was busy.

---

### Question delivery timing preference `UX`

Let users choose in Settings whether AI questions appear mid-workflow (current behavior) or are held back and shown after the session ends.

**What to do:**
- Add a setting (`questionDeliveryTiming`: `during` | `after`) to Settings and local storage
- When set to `after`, suppress real-time question delivery via IPC during recording
- At session end, surface all accumulated questions in the workflow detail view
- Default to `during` (current behavior) so nothing changes for existing users

---

### Sensitive content blocking toggle `Security` `UX`

The detection logic for sensitive window titles (passwords, 2FA codes, credit cards) exists in the privacy filter but only logs — it never blocks. The toggle was removed from Settings due to too many false positives (e.g., "Change Password" on any settings page triggers it).

**What to do:**
- Wire the toggle to the privacy filter via IPC
- Add a whitelist/exception mechanism to reduce false positives
- Consider "flag and review" instead of hard block

**Where:** `src/main/capture/privacy-filter.ts`

---

### Task execution outcome tracking `AI` `Data`

When Prompt B extracts tasks, it knows `context.outcome` ("Successfully submitted") but there's no structured success/failure/abandoned signal. An agent needs to know: did this task work? Did the user give up? Did something error out? Currently it's buried in free-form text.

**What to do:**
- Add an `outcome_status` field to TaskExecution: `success` | `failure` | `abandoned` | `unknown`
- Instruct Prompt B to classify each task execution's outcome
- Expose outcome status in MCP API responses
- Track success rate per task (percentage of executions that succeeded)

**Where:** `src/main/ai/prompts.ts` (Prompt B output schema), `prisma/schema.prisma`, `backend/src/handlers/mcp/get-task.ts`

**Impact:** Agents learn which workflows are reliable and which are fragile. An agent won't blindly replicate a task that fails 40% of the time — it'll flag it for user review or try an alternative approach.

---

### WebSocket for question delivery `Infra` `UX`

Replace 5-second polling with instant push delivery for MCP agent questions. When `nimbus_ask_user` is called, the desktop currently finds out on the next sync cycle (up to 5s delay). With a WebSocket, the backend pushes the question the instant it's created.

**The existing IPC event pipeline (`questions:new`, `questions:show-panel`, native notification) is already push-based — the only thing to replace is the entry point.**

**What to build:**

*Backend (the hard part):*
- Add API Gateway WebSocket API to `serverless.yml` — separate from the existing HTTP REST API, with `$connect`, `$disconnect`, and `$default` Lambda triggers
- Add a DynamoDB connections table (`{connectionId, userId, ttl}`) — similar to the existing rate-limits table
- `$connect` handler: validate Bearer token (Electron sends custom headers, so this works cleanly), store `connectionId + userId` in DynamoDB
- Modify `nimbus_ask_user` handler: after writing the question to PostgreSQL, look up the user's `connectionId` from DynamoDB and call the API Gateway Management API to push a `new_question` event
- Add `execute-api:ManageConnections` IAM permission to the Lambda role
- Handle multiple connections per user (if the user has multiple devices)

*Desktop (the easy part):*
- Add WebSocket client in main process using Node.js `ws` package
- Auth: send token as first message after connect (server registers connection only after validation)
- Reconnect with exponential backoff; DynamoDB TTL handles stale connection entries
- On `new_question` message → call existing `ingestCloudQuestion()` in `src/main/questions/service.ts:629` — dedup, local insert, renderer notification, and native notification already handled
- Remove or reduce the `getPendingCloudQuestions()` poll from the sync loop

**Risks:**
- `serverless-offline` doesn't support WebSocket — local dev requires deploying to dev to test end-to-end
- Lambda cold start on `$connect` is acceptable (connection happens once, not on every message)
- Connection drops when laptop sleeps need reconnect logic on the desktop side

**Where:** `backend/serverless.yml`, new `backend/src/handlers/ws/` handlers, `src/main/sync/service.ts` (reduce polling), new `src/main/sync/websocket-client.ts`

**Effort:** ~3-5 days. Backend wiring (DynamoDB registry + Management API call) is the bulk of the work. Desktop client is ~half a day.

---

### Lambda cold start optimization `Infra`

Reduce Lambda cold start times (currently 1.5-4.5s) by configuring provisioned concurrency for critical-path functions (`prepareUpload`, `batchCaptures`, MCP search handlers). Prisma 7.x WASM engine dominates init time. At low traffic most requests hit cold starts since AWS recycles containers after ~15 min of inactivity. Becomes less important as traffic grows and keeps Lambdas warm naturally. Estimated cost: ~$27/month for 5 provisioned functions at 512MB.

---

## P3 — Future Capabilities

New features that would require significant design and engineering work.

---

### Structured step metadata for agent execution `AI` `Data` `API`

Steps are currently natural language narratives ("Clicked the Submit button after attaching the file"). This is readable but not machine-actionable. An AI agent trying to replicate a workflow needs structured signals: what UI element was interacted with, what was the target, what input was provided.

**The fix:** Enrich each step with optional structured metadata alongside the narrative:
- `element`: what was interacted with ("Submit button", "Email field", "File picker")
- `action`: what was done ("click", "type", "select", "navigate", "scroll", "drag")
- `value`: what was input (text typed, option selected, file chosen) — privacy-filtered
- `url`: the page URL at this step
- `app`: the app bundle ID at this step

**What to do:**
- Extend Prompt B's step output schema to include optional structured fields
- The narrative description stays as-is (backward compatible)
- Add structured metadata to the Step model in Prisma
- Include structured metadata in `nimbus_get_task` MCP responses
- Agents can use structured metadata for reliable automation, falling back to narratives for context

**Where:** `src/main/ai/prompts.ts`, `prisma/schema.prisma`, `backend/src/handlers/mcp/get-task.ts`

**Impact:** Agents go from "I read about how to do this" to "I have a structured playbook I can execute." This is the bridge between Nimbus as a knowledge base and Nimbus as an automation engine. Agents like OpenClaw and Claude Cowork can directly consume structured steps to drive browser/desktop automation.

---

### Workflow correction chatbot `AI` `UX`

Let users dispute or correct the AI's interpretation through a conversational interface in the workflow detail view. Users describe what's wrong in natural language ("This wasn't about Figma, I was using Sketch"), the AI produces a structured update, and corrections are applied to the cloud database with a `user_corrected` flag so future AI runs don't overwrite them.

**What to do:**
- Design a chat UI component anchored to the workflow detail view
- Create a new AI prompt that takes (current workflow data + user correction text) and returns structured edits
- Add backend endpoints to apply corrections and flag user-edited fields
- Add a `user_corrected` flag to relevant Prisma models so corrections survive re-syncs
- Optionally feed corrections back into future Prompt B calls as context

---

### Cross-task variable extraction `AI` `Data` `API`

When a user creates an expense report (ID: #12345) and then references it in an approval email, those are two different tasks that share a variable. Currently, Nimbus treats them as unrelated. Agents can't trace data flow between tasks.

**What to do:**
- Add a `variables` output to Prompt B: extracted key-value pairs from each task execution (report ID, email address, file name, project name, etc.)
- Store variables on TaskExecution as a JSONB field
- Add a `nimbus_search_variables` MCP tool: find task executions that used a specific value
- Privacy-filter variables (no passwords, tokens, or sensitive values stored)

**Where:** `src/main/ai/prompts.ts` (Prompt B output schema), `prisma/schema.prisma`, `backend/src/handlers/mcp/`

**Impact:** Agents can chain tasks together: "The expense report ID from task A is needed in task B's approval step." This enables multi-task automation flows that currently require the agent to ask the user for every linking value.

---

### Inter-task relationships and dependencies `AI` `Data` `API`

Tasks are currently independent units — Nimbus has no way to express that one task depends on another or that tasks must be performed in a specific order. If a user always does "get manager approval" before "submit purchase order," an agent querying Nimbus wouldn't know that ordering matters.

**What exists today:**
- Temporal ordering within workflows (tasks returned in the order they were performed in a session via `startPosition`)
- Per-task prerequisites from Prompt B ("what needs to be true before starting")
- These cover ~80-90% of real-world needs since the MCP consumer is an AI agent that can infer sequence from context

**When this becomes important:**
- Enterprise SOPs where Task B literally cannot start until Task A is signed off
- Multi-day workflows where tasks span separate recording sessions (temporal ordering within a single workflow doesn't help)
- End-to-end agent orchestration where explicit dependencies prevent doing steps out of order

**What to build:**
- Add relationship fields to the Task model in Prisma (e.g., `relatedTasks`, `prerequisiteTaskIds`, relationship type: `depends_on`, `related_to`, `followed_by`)
- Extend Prompt B to identify inter-task dependencies when multiple tasks are extracted from a session
- Add post-processing to match identified dependencies against existing tasks (similar to current task matching)
- Include relationship data in `nimbus_get_task` and `nimbus_search_tasks` MCP responses
- Optionally add a `nimbus_get_task_graph` MCP tool for agents to query the full dependency structure

**Where:** `prisma/schema.prisma`, `src/main/ai/prompts.ts` (Prompt B), `src/main/ai/session-ai.ts` (post-processing), `backend/src/handlers/mcp/get-task.ts`, `backend/src/handlers/mcp/search-tasks.ts`

**Impact:** Agents go from "I know how to do each task" to "I know the right order to do them in." This enables reliable multi-task orchestration — an agent can execute an entire process (e.g., vendor onboarding: approval → SAP entry → payment setup → welcome email) without asking the user for sequencing.

---

### Real-time session streaming for agents `API` `Data`

Agents currently can only see completed workflows. If a user is recording right now, agents are blind until the session ends. For agents like OpenClaw that run continuously, this means they can't offer help or act on what the user is doing in the moment.

**What to do:**
- Add `nimbus_get_live_session` MCP tool: returns the current recording session's latest analyses, capture count, and AI understanding
- Stream analysis updates via Server-Sent Events (SSE) or WebSocket for agents that want real-time feeds
- Include the session's current task hypothesis (what Prompt A thinks the user is doing)
- Rate-limit to prevent abuse (max 1 poll/second)

**Where:** `backend/src/handlers/mcp/`, `src/main/sync/` (expose live session state)

**Impact:** Agents become proactive assistants. OpenClaw can say "I see you're filing an expense report — want me to look up the receipt from your email?" Claude Cowork can pre-fetch reference data while the user is still working.

---

### MCP batch operations `API`

Current MCP tools are one-at-a-time: search for a task, get that task, search for a platform, get that platform. Agents making complex queries burn through rate limits quickly (100 req/min) and suffer high latency from sequential calls.

**What to do:**
- Add `nimbus_batch` MCP tool that accepts an array of tool calls and returns all results in one response
- Implement server-side parallel execution of the batched calls
- Count the batch as N calls against rate limits (not 1)
- Cap batch size at 10 calls per request

**Where:** `backend/src/handlers/mcp/`, `packages/mcp-server/src/index.ts`

**Impact:** Agents make one call instead of five. Latency drops from 5 sequential Lambda cold starts to 1. Complex "understand this user's entire workflow" queries become practical.

---

### Workflow documentation generation `AI`

Auto-generate how-to guides and SOPs from recorded tasks. Transform the structured task/step/platform data into formatted documentation that can be exported or shared.

---

### Visual search `AI` `Search`

Find screens that look similar to a reference image. Enable users and agents to search by screenshot similarity rather than text.

---

### Voice and audio context `AI` `Platform`

Capture meeting audio alongside screenshots to enrich AI understanding with spoken context. Would allow Nimbus to correlate what users say with what they do on screen.

---

### Multi-device workflows `Platform`

Track tasks that span desktop and mobile. Enable Nimbus to understand workflows that cross device boundaries (e.g., start on phone, finish on desktop).

---

### Apple OAuth `Security` `UX`

Add Apple sign-in as an additional authentication provider alongside email/password and Google OAuth.

---

### Windows and Linux support `Platform`

Extend Nimbus beyond macOS. Requires platform-specific implementations for screen capture, accessibility APIs, URL tracking, and system integration.

---

### Team sharing `Platform`

Share workflows, tasks, and platform knowledge across an organization. Enable teams to build a collective knowledge base of how work gets done.

---

### Local-only mode with local MCP server `Platform` `Security`

Allow users to keep all captures on-device without syncing to the cloud, while still supporting MCP queries from AI agents. Currently the MCP server queries the cloud backend (PostgreSQL via Lambda), so disabling sync would make MCP tools return empty results.

**What's needed:**
- A local MCP server that queries SQLite directly on the user's machine
- Same tool interface (`nimbus_search_tasks`, `nimbus_get_task`, etc.) backed by local SQLite queries
- Claude Desktop / AI agents connect to the local MCP server (via stdio) instead of the cloud-backed one
- A settings toggle to gate sync and switch the MCP connection target

**Trade-offs:**
- MCP queries only work on the machine where captures were recorded (no cross-device access)
- Search limited to SQLite FTS (no pgvector semantic search)
- No backup/redundancy — data lives only on local disk

---

### Workflow templates marketplace `Platform`

Share and discover reusable workflow patterns. A community-driven library of recorded workflows that users can browse, import, and adapt.
