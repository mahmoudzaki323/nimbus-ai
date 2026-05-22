# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## CRITICAL: Update System Overview

Whenever you make ANY changes to the codebase, you MUST update [docs/SYSTEM-OVERVIEW.md](docs/SYSTEM-OVERVIEW.md) to reflect how the system works from a user and technical perspective. This includes new features, data flow changes, timing/threshold changes, architecture changes, bug fixes affecting behavior, and integration changes. SYSTEM-OVERVIEW.md is a conceptual document explaining HOW the system works, not a file-by-file reference.

## Project Overview

Nimbus is a background screen recorder that captures user workflows for AI agent consumption via MCP API. It records screenshots, tracks app context, and uses AI (Gemini) to build semantic understanding of HOW and WHY users perform tasks. AI agents query this knowledge through MCP tools.

## Tech Stack

- **Desktop App**: Electron 40 + React 18 + TypeScript (built with electron-vite)
- **UI**: shadcn/ui + Tailwind CSS
- **State**: Zustand stores in [src/renderer/stores/](src/renderer/stores/)
- **Animations**: Framer Motion
- **Backend**: Node.js + AWS Lambda via Serverless Framework v4
- **Database**: Better-SQLite3 (local) + PostgreSQL (cloud via Prisma)
- **Storage**: S3 (screenshots) + pgvector (semantic search via OpenAI embeddings)
- **AI Processing**: Gemini via Google AI SDK — runs on desktop, NOT in cloud
- **Auth**: Supabase Auth
- **MCP Server**: Standalone npm package at [packages/mcp-server/](packages/mcp-server/)
- **Validation**: Zod (backend)

## Key Development Commands

### Desktop App (Root)
```bash
npm run dev              # Start Electron app (main + renderer)
npm run dev:renderer     # Start React renderer only (for UI work)
npm run build            # Build for production
npm run lint             # ESLint
npm run lint:fix         # Auto-fix ESLint issues
npm run format           # Prettier format
npm run typecheck        # TypeScript type checking (strict mode)

# Tests (Vitest — three projects: "main" for node, "renderer" for jsdom, "integration")
npm run test             # Run all desktop tests once (main + renderer + integration)
npm run test:watch       # Run tests in watch mode
npx vitest run --project main                      # Run only main-process tests
npx vitest run --project renderer                  # Run only renderer tests
npm run test:integration                           # Run integration tests only (30s timeout)
npx vitest run src/main/path.test.ts               # Run a single main-process test
npx vitest run src/renderer/path.test.tsx           # Run a single renderer test

# Database (Prisma — uses cloud PostgreSQL)
npm run db:generate      # Generate Prisma client (run after schema changes)
npm run db:migrate       # Create and apply migrations
npm run db:push          # Push schema directly to DB (dev only)
npm run db:studio        # Open Prisma Studio GUI
```

### Backend (`cd backend`)
```bash
npm run build            # Compile TypeScript (fails on type errors)
npm run test             # Run tests once (Vitest)
npm run test:watch       # Run tests in watch mode
npx vitest run src/path/to/file.test.ts  # Run a single test file
npm run typecheck        # Type check without compilation
npm run deploy:dev       # Deploy to dev (requires AWS credentials)
npm run deploy:staging   # Deploy to staging
npm run deploy:prod      # Deploy to production
```

### MCP Server (`cd packages/mcp-server`)
```bash
npm run build            # Compile TypeScript
npm run dev              # Watch mode
npm run typecheck        # Type check
```

## Release Workflow
Use the existing tag-triggered GitHub Actions release workflow for all releases. Do NOT use `gh release create` or GitHub CLI for releases. Do NOT build locally for releases — always push a tag and let CI handle the build.

Add as a top-level section in CLAUDE.md under a '## Communication Style' heading.\n\n## Communication Style
- Do NOT use marketing buzzwords, hollow language, or overly verbose copy. Write in a direct, authentic, human tone.
- When asked to simplify, make it genuinely beginner-friendly — assume no technical knowledge unless told otherwise.
- Do NOT hallucinate features or facts. If unsure, say so and check the code.

### When to Run Tests

**Run tests for the area you changed, before committing.** Run the narrowest scope that covers your change:

| What you changed | Single file | Full area |
|------------------|-------------|-----------|
| `src/main/ai/*.ts` | `npx vitest run src/main/ai/ai-client.test.ts` | `npx vitest run --project main src/main/ai/` |
| `src/main/capture/*.ts` | `npx vitest run src/main/capture/engine.test.ts` | `npx vitest run --project main src/main/capture/` |
| `src/main/storage/*.ts` | `npx vitest run src/main/storage/encryption.test.ts` | `npx vitest run --project main src/main/storage/` |
| `src/main/sync/*.ts` | `npx vitest run src/main/sync/api-client.test.ts` | `npx vitest run --project main src/main/sync/` |
| `src/main/auth/*.ts` | `npx vitest run src/main/auth/token-storage.test.ts` | `npx vitest run --project main src/main/auth/` |
| Any renderer store | `npx vitest run src/renderer/stores/chat-store.test.ts` | `npx vitest run --project renderer src/renderer/stores/` |
| Any renderer hook | `npx vitest run src/renderer/hooks/useDebounce.test.ts` | `npx vitest run --project renderer src/renderer/hooks/` |
| Any renderer component | `npx vitest run src/renderer/components/chat/ChatInput.test.tsx` | `npx vitest run --project renderer src/renderer/components/` |
| All main process | — | `npx vitest run --project main` |
| All renderer | — | `npx vitest run --project renderer` |
| `backend/` code | `cd backend && npx vitest run src/handlers/mcp/search-tasks.test.ts` | `cd backend && npm test` |
| Cross-cutting / data flow | — | `npm run test:integration` |
| Everything (pre-deploy) | — | `npm test` (root) **+** `cd backend && npm test` |

94 test files total (~1200+ tests): 25 main process, 31 renderer, 6 integration, 32 backend. Test files live next to their source (e.g., `service.ts` → `service.test.ts`).

### When to Run Benchmarks

**After modifying any code covered by benchmarks, run `npm run bench` and report the results to the user.** This catches performance regressions before they ship.

| What you changed | Run benchmarks |
|------------------|---------------|
| `src/main/capture/privacy-filter.ts` | `npm run bench -- src/main/capture/privacy-filter.bench.ts` |
| `src/main/capture/screen-capture.ts` (hashing, dedup) | `npm run bench -- src/main/capture/screen-capture.bench.ts` |
| `src/main/storage/compression.ts` (image pipeline) | `npm run bench -- src/main/storage/compression.bench.ts` |
| `src/main/storage/database.ts` (CRUD operations) | `npm run bench -- src/main/storage/database.bench.ts` |
| Multiple areas or unsure | `npm run bench` (runs all benchmarks) |

Report the benchmark output so the user can compare before/after numbers and decide whether a regression is acceptable.

### When to Suggest Manual Tests

**After making changes that affect user-visible behavior, tell the user which manual tests to run.** Do not just reference the document — read it, pick the specific checklist items affected by your change, and list them directly. Add the document name as a parenthetical so the user knows where to find the full checklist.

Format your suggestion like this:

> After this change, please run these manual tests:
> 1. **[Exact checklist text from the doc]** (from [doc-name.md](docs/manual-tests/doc-name.md))
> 2. **[Exact checklist text from the doc]** (from [doc-name.md](docs/manual-tests/doc-name.md))

If the change introduces behavior not covered by the existing checklists, tell the user the specific action to take and add the new test to the relevant document.

Use this routing table to determine which test document(s) apply:

| What you changed | Test document |
|------------------|--------------|
| `src/main/capture/*` | [recording-and-capture.md](docs/manual-tests/recording-and-capture.md) |
| `src/main/recording-control.ts` | [recording-and-capture.md](docs/manual-tests/recording-and-capture.md) |
| `src/main/floating-window.ts` | [recording-and-capture.md](docs/manual-tests/recording-and-capture.md) |
| `src/main/power-monitor.ts` | [recording-and-capture.md](docs/manual-tests/recording-and-capture.md) |
| `src/renderer/components/floating/*` | [recording-and-capture.md](docs/manual-tests/recording-and-capture.md) |
| `src/renderer/components/layout/RecordingStatus.tsx` | [recording-and-capture.md](docs/manual-tests/recording-and-capture.md) |
| `src/main/ai/*` | [ai-and-questions.md](docs/manual-tests/ai-and-questions.md) |
| `src/main/questions/*` | [ai-and-questions.md](docs/manual-tests/ai-and-questions.md) |
| `src/main/understanding/*` | [ai-and-questions.md](docs/manual-tests/ai-and-questions.md) |
| `src/main/tasks/*`, `src/main/platforms/*` | [ai-and-questions.md](docs/manual-tests/ai-and-questions.md) |
| `src/renderer/components/questions/*` | [ai-and-questions.md](docs/manual-tests/ai-and-questions.md) |
| `src/renderer/stores/questions-store.ts` | [ai-and-questions.md](docs/manual-tests/ai-and-questions.md) |
| `src/main/sync/*` | [sync-and-data.md](docs/manual-tests/sync-and-data.md) |
| `src/main/storage/*` | [sync-and-data.md](docs/manual-tests/sync-and-data.md) |
| `src/renderer/components/layout/SyncStatusIndicator.tsx` | [sync-and-data.md](docs/manual-tests/sync-and-data.md) |
| `src/renderer/stores/sync-store.ts`, `captures-store.ts` | [sync-and-data.md](docs/manual-tests/sync-and-data.md) |
| `src/main/auth/*` | [auth-and-account.md](docs/manual-tests/auth-and-account.md) |
| `src/renderer/components/auth/*` | [auth-and-account.md](docs/manual-tests/auth-and-account.md) |
| `src/renderer/stores/auth-store.ts` | [auth-and-account.md](docs/manual-tests/auth-and-account.md) |
| `src/renderer/stores/subscription-store.ts` | [auth-and-account.md](docs/manual-tests/auth-and-account.md) |
| `src/renderer/components/settings/AccountSettings.tsx` | [auth-and-account.md](docs/manual-tests/auth-and-account.md) |
| `src/renderer/components/settings/IntegrationsSettings.tsx` | [auth-and-account.md](docs/manual-tests/auth-and-account.md) |
| `src/renderer/components/settings/ApiKeyDisplay.tsx` | [auth-and-account.md](docs/manual-tests/auth-and-account.md) |
| `backend/src/handlers/api-keys/*` | [auth-and-account.md](docs/manual-tests/auth-and-account.md) |
| `backend/src/handlers/subscriptions/*` | [auth-and-account.md](docs/manual-tests/auth-and-account.md) |
| `src/renderer/components/layout/*` | [navigation-and-ui.md](docs/manual-tests/navigation-and-ui.md) |
| `src/renderer/components/dashboard/*` | [navigation-and-ui.md](docs/manual-tests/navigation-and-ui.md) |
| `src/renderer/components/tasks/*` | [navigation-and-ui.md](docs/manual-tests/navigation-and-ui.md) |
| `src/renderer/components/chat/*` | [navigation-and-ui.md](docs/manual-tests/navigation-and-ui.md) |
| `src/renderer/components/settings/*` (non-account) | [navigation-and-ui.md](docs/manual-tests/navigation-and-ui.md) |
| `src/renderer/components/onboarding/*` | [navigation-and-ui.md](docs/manual-tests/navigation-and-ui.md) |
| `src/renderer/pages/*`, `src/renderer/App.tsx` | [navigation-and-ui.md](docs/manual-tests/navigation-and-ui.md) |
| `src/renderer/styles/*` | [navigation-and-ui.md](docs/manual-tests/navigation-and-ui.md) |
| `src/main/window-manager.ts` | [navigation-and-ui.md](docs/manual-tests/navigation-and-ui.md) |
| `src/main/tray-manager.ts`, `src/main/tray-icons.ts` | [navigation-and-ui.md](docs/manual-tests/navigation-and-ui.md) |
| `src/main/auto-updater.ts` | [navigation-and-ui.md](docs/manual-tests/navigation-and-ui.md) |
| `src/main/liquid-glass.ts` | [navigation-and-ui.md](docs/manual-tests/navigation-and-ui.md) |
| `src/main/app-menu.ts` | [navigation-and-ui.md](docs/manual-tests/navigation-and-ui.md) |
| `backend/src/handlers/mcp/*` | [mcp-tools.md](docs/manual-tests/mcp-tools.md) |
| `backend/src/lib/search.ts`, `vector-search.ts`, `embeddings.ts` | [mcp-tools.md](docs/manual-tests/mcp-tools.md) |
| `packages/mcp-server/*` | [mcp-tools.md](docs/manual-tests/mcp-tools.md) |
| `backend/src/handlers/questions/*` | [mcp-tools.md](docs/manual-tests/mcp-tools.md) |
| `src/preload/*` | Depends on channel — match the API namespace to the table above |
| Cross-cutting / multiple areas | Reference all applicable documents |

Manual test documents: [docs/manual-tests/](docs/manual-tests/)

## Environment Setup

1. Copy `.env.example` to `.env` and fill in values (Supabase, AWS, API base URL)
2. Env vars are **baked into the build at compile time** via `define` in [electron.vite.config.ts](electron.vite.config.ts) — the packaged Electron app has no `.env` at runtime. `.env.production` overrides `.env` for production builds.
3. `AI_PROVIDER` env var controls AI model (`gemini` default). API keys stored in AWS SSM Parameter Store, fetched by backend and distributed to desktop clients.
4. **Native module rebuild**: `postinstall` runs `@electron/rebuild` for `better-sqlite3` (arm64). If you get native module crashes after `npm install`, run `npm run postinstall` manually.
5. **Packaging**: `npm run package:mac` builds the distributable Electron app (runs `electron-vite build` then `electron-builder`).
6. Optional integrations (leave empty to disable):
   - `SENTRY_DSN` — Crash reporting. Source map upload plugin in electron.vite.config.ts activates when `SENTRY_AUTH_TOKEN` is set.
   - `POSTHOG_API_KEY` — Product analytics. Injected as `__POSTHOG_API_KEY__` (main process) and `VITE_POSTHOG_API_KEY` (renderer).

## Architecture Overview

The repo has 3 codebases with separate `package.json` and `tsconfig.json`:

### 1. Desktop App (root `/`)
Electron 3-process architecture built with electron-vite:
- **Main process** (`src/main/`): Node.js — capture engine, AI service, storage, sync, auth, IPC handlers
- **Preload** (`src/preload/`): Bridge exposing `window.electron` API to renderer
- **Renderer** (`src/renderer/`): React SPA — pages, components, Zustand stores, hooks

Path alias: `@/` → `./src/` (project-root-relative, so `@/main/...`, `@/renderer/...`, and `@/preload/...` all work). Configured in tsconfig.json, electron.vite.config.ts renderer, and all Vitest projects.

Key directories in `src/main/`:
- `ai/` — Gemini API client, session AI orchestrator, prompt templates (Prompt A + Prompt B)
- `capture/` — Screen capture engine, event detection, window tracking, URL tracking, privacy filter
- `storage/` — Better-SQLite3 wrapper, image compression, backup, metrics
- `sync/` — Cloud sync orchestration, API client for backend communication
- `auth/` — Supabase authentication service

### 2. Backend (`backend/`)
AWS Lambda functions deployed via Serverless Framework. Storage + API only — zero AI processing.
- `src/handlers/` — API Gateway handler functions (users, captures, api-keys, MCP tools, config)
- `src/lib/` — Shared utilities (Prisma client, S3, vector search, JWT auth, rate limiting)
- Backend tsconfig has `strict: false` and `noImplicitAny: false`

### 3. MCP Server (`packages/mcp-server/`)
Standalone npm package (`@nimbus-app/mcp`) providing MCP tools for Claude Desktop. Connects to the backend API using user-generated API keys.

### Cloud Architecture (AWS)
API Gateway → Lambda → PostgreSQL (Supabase, via Prisma + pgvector for semantic search) + S3 (screenshots) + Supabase Auth

## Key System Behaviors

### Data Flow
1. **During recording**: Captures → Local SQLite + desktop-side Gemini AI call (Prompt A, real-time analysis)
2. **When online**: Batch upload captures to S3, sync metadata/analyses to PostgreSQL
3. **Session end**: Prompt B organizes session into tasks/steps/platforms → synced to cloud + pgvector embeddings generated
4. **MCP queries**: AI agents call backend MCP endpoints → pgvector semantic search (falls back to PostgreSQL ILIKE) → structured results

### AI Processing 
- **Model config**: Gemini (primary), temperature 0.3, rate limit 480 req/min. Grok available as optional alternative.
- **API key**: Fetched from backend, refreshed every 24h, stored via Electron `safeStorage`
- **Concurrency**: Only 1 AI call at a time (enforced by `p-limit`). New calls queue behind in-flight ones.
- **Prompt A** (real-time): First call at 30s with ALL accumulated screenshots. Subsequent calls: last 5 screenshots (images) + ALL prior analyses (text) + answered questions. Returns `{ understanding, confidence, understanding_changed, question }`.
- **Prompt B** (session end): Waits for in-flight Prompt A to finish. Receives ALL analyses text (no images) + Q&A + duration + capture count. Returns `{ summary, tasks[] }` where each task has steps, platforms, and context.
- **Platform knowledge update**: Small AI call to merge new observations with existing platform knowledge. Falls back to concatenation if the merge call fails.
- **Token limit handling**: If context too large, screenshot window shrinks 5 → 3 → 1. Resets to 5 on success.
- **Error handling**: Auth error → refresh API key. Rate limit (429) → retry with backoff (1s, 2s, 4s). 3 consecutive failures → pause AI for 60s. Invalid JSON from Prompt A → raw text as understanding with confidence 0. Invalid JSON from Prompt B → empty tasks array.
- Implementation: [src/main/ai/](src/main/ai/)

### MCP API Tools
Backend provides these MCP-compatible endpoints in `backend/src/handlers/mcp/`:
- `nimbus_search_tasks` — Search task patterns by natural language
- `nimbus_get_task` — Full task playbook with executions, steps, screenshots, and platform knowledge (default 2 executions)
- `nimbus_search_workflows` — Search recording sessions by query
- `nimbus_get_workflow` — High-level task breakdown for a workflow (deduplicated task list)
- `nimbus_search_platforms` — Search platforms with full details (identifiers, knowledge, related tasks)
- `nimbus_ask_user` — Queue a question for the user
- `nimbus_get_question_status` — Poll for user's answer to a question

### Capture System
- Periodic captures: User-configurable 1-10s (default 3s), set via `periodicIntervalMs` in `CaptureConfig`
- Event-driven: Click (100ms debounce), keypress (3000ms debounce), app switch (polled every 1500ms), URL navigation (polled every 1s via AppleScript, 2s timeout, 500ms cache) — each togglable in Settings
- **Shared capture cooldown**: Periodic and keypress captures check a shared `lastCaptureTime`. Periodic skips if any capture happened within `periodicIntervalMs`. Keypress skips if any capture happened within 3000ms. Click, app_switch, url_change always fire but reset the cooldown clock.
- Inactivity pause: No captures after 2 min of no mouse/keyboard activity (checked every 30s)
- Images: PNG → compressed WebP (quality 40, max 1920px wide). Thumbnails: 320px, quality 60.
- **Duplicate detection**: MD5 hash comparison, cache of last 10 frame hashes within 10s window. Duplicates are discarded before AI processing.
- **Privacy filter** (layers checked in order): password manager apps (auto-blocked by bundle ID) → user-blocked apps → private browsing detection → default blocked URLs (banking, crypto, healthcare patterns) → user-blocked URL patterns → sensitive window titles (password, login, 2FA, etc.) are blocked. Sensitive title content is never logged to prevent leaking secrets into log files.

### Question System
AI clarification questions generated in real-time as part of Prompt A. 3 modes: `curious` (default), `interactive`, `off`. Each mode changes one line in the Prompt A system prompt. Questions saved with 24h expiry, delivered via IPC. User can answer, dismiss, or snooze; answers included in next Prompt A call.

### Task & Platform Matching (Prompt B post-processing)
When Prompt B identifies a task, it checks for existing matches before creating new records:
- **Task matching**: Three tiers: exact name match (case-insensitive) → fuzzy match (one name contains the other) → AI semantic match (single batched LLM call, confidence > 0.8). Match found → increment `occurrence_count` + update description. No match → create new task. Semantic matching falls back to creating new tasks if AI is unavailable.
- **Platform matching**: Bundle ID exact match → normalized domain match (strips `www.` and trailing `/`) → name match (case-insensitive exact, then substring). Existing platform → merge knowledge via AI call.

### Sync Engine
Two independent loops, both paused when offline and auto-resumed on reconnect:
- **Cloud poll loop (10s)**: Polls for MCP agent questions and downloads agent notes. Fixed 10s interval, always.
- **Upload loop (adaptive 5s → 30s)**: Pushes local data to cloud (workflows, captures, analyses, session results, API usage, agent notes). Runs at 5s when there's pending work. After 3 consecutive empty ticks (~15s of no work), slows to 30s. Wakes back to 5s immediately when new data arrives.
- Batch size: 50 captures. 5 concurrent S3 uploads (60s timeout each).
- Retry: Exponential backoff 1s → 2s → 4s → 8s → 16s, capped at 60s. Max 5 attempts. Only retries on network errors, timeouts, 5xx. No retry on 401/400.
- Network detection is event-driven (Electron `net` online/offline events). Pauses sync when offline, auto-resumes with immediate batch on reconnect.
- Cleanup every 6h: deletes synced captures older than 360 days. Storage limit: 10GB default.

### MCP Search Implementation
- `nimbus_search_tasks`: pgvector semantic search using OpenAI `text-embedding-3-small` embeddings (512-dim cosine similarity). Falls back to PostgreSQL `ILIKE` if embedding generation fails or no rows have embeddings.
- `nimbus_search_platforms`: pgvector semantic search with same embedding model. Returns up to 5 related tasks per platform sorted by occurrence count. Falls back to PostgreSQL `ILIKE`.
- `nimbus_search_workflows`: Direct PostgreSQL queries (no vector search).
- Auth: API key in `X-Api-Key` header, SHA-256 hashed in DB. Rate limited per-key on 24h rolling window.
- Implementation: `backend/src/lib/vector-search.ts` (primary) → `backend/src/lib/search.ts` (orchestrator + ILIKE fallback)

## Frontend Guidelines

**Read [AGENTS.md](./AGENTS.md) before any UI work.** It contains mandatory Context7 MCP usage for shadcn/ui, design system reference, component patterns, and styling rules.

Key rules:
- **Always query Context7 MCP** before writing shadcn components (prevents outdated patterns)
- **Dark mode only** — no light mode variants
- **OKLCH colors** via CSS variables (`--background`, `--primary`, etc.)
- **Tailwind classes** only, no inline styles (except `WebkitAppRegion` for Electron)
- **`cn()` utility** from `@/lib/utils` for conditional classes
- **Don't edit `src/renderer/components/ui/`** — auto-generated shadcn components
- **Framer Motion** for animations; presets in [src/renderer/lib/animations.ts](src/renderer/lib/animations.ts)

## Database

### Local (Better-SQLite3)
- Location: `~/Library/Application Support/nimbus/nimbus.db` (macOS)
- Tables: `captures`, `workflows`, `analyses`, `questions`, `sync_queue`, `settings`, `task_sessions` (with `sync_status` tracking where applicable)
- `task_sessions` has no `status` column (unlike `workflows`). Recording creates entries in BOTH `task_sessions` and `workflows`.
- Implementation: [src/main/storage/database.ts](src/main/storage/database.ts)
- Use for: capture queue before upload, session state, offline resilience

### Cloud (PostgreSQL via Prisma)
- Schema: [prisma/schema.prisma](prisma/schema.prisma)
- Generated client: `src/generated/prisma/` (gitignored)
- Workflow: modify schema → `npm run db:generate` → `npm run db:migrate`
- Key models: User, Workflow, Capture, Analysis, Task, TaskExecution, Step, Platform, Question, ApiKey

### When to use which
- **Local**: Buffering before upload, active session data, offline support, temporary state
- **Cloud**: Cross-device persistence, MCP API serving, pgvector-indexed semantic search, user's permanent record

## Electron IPC

- Main → Renderer: `webContents.send()` or event return values
- Renderer → Main: `window.electron` API (exposed via preload)
- All IPC channels defined in [src/preload/index.ts](src/preload/index.ts)
- New IPC channels require updates to preload + [src/preload/index.d.ts](src/preload/index.d.ts)

## Key Numbers Quick Reference

| Area | Parameter | Value |
|------|-----------|-------|
| Recording | Max session duration | 40 min (auto-stop) |
| Capture | Periodic interval | 3s (configurable 1-10s) |
| Capture | Click/keypress debounce | 100ms / 3000ms |
| Capture | Window/URL polling | 1500ms / 1000ms |
| Capture | Inactivity threshold | 2 min |
| Capture | Dedup cache | 10 frames, 10s window |
| AI | First Prompt A delay | 30s after record start |
| AI | Screenshot window | 5 (shrinks to 3→1 on token limit) |
| AI | Max consecutive failures | 3 → 60s pause |
| AI | API key refresh | Every 24h |
| AI | Rate limit | 480 req/min |
| Image | WebP quality / max width | 40 / 1920px |
| Sync | Cloud poll loop interval | 10s (fixed) |
| Sync | Upload loop interval | 5s active → 30s idle (after 3 empty ticks) |
| Sync | Upload batch size | 50 captures |
| Sync | Concurrent uploads / timeout | 5 / 60s |
| Sync | Max retries / backoff cap | 5 / 60s |
| Sync | Cleanup interval / retention | 6h / 360 days |
| Questions | Expiry | 24h |
| Questions | Max pending per user | 10 |

For the exhaustive list of every timing value, see [docs/updated-reasoning-engine.md](docs/updated-reasoning-engine.md) Part 6.

## Important Notes

- **AI model name**: Never change the AI model name — use the one already in the codebase
- **macOS permissions**: Screen Recording + Accessibility required (configured in entitlements)
- **Liquid Glass**: See "Liquid Glass" section below for full details
- **Floating recorder**: 180x44px compact pill (top-right), expands to 520x520px for questions, always-on-top during recording
- **Backend build**: `npm run build` runs `tsc` and fails on type errors (deploys are blocked by type errors)
- **Main process format**: Outputs CJS (`.cjs`) via electron-vite. Backend outputs ESM.

## Backend Deployment Gotchas

- **Env vars must be sourced** before deploying: `export $(grep -v '^#' ../.env | grep -v '^$' | xargs)` from `backend/` dir
- **Prisma 7.x has NO native library engine** — runtime always uses "client" engine with WASM. Requires `@prisma/adapter-pg` passed to PrismaClient constructor.
- **esbuild `createRequire` banner**: The `serverless.yml` adds `import { createRequire } from 'module'; const require = createRequire(import.meta.url);` banner for ESM compatibility. Do NOT re-import `createRequire` in backend files — it's already available globally.
- **Lambda memory limits**: Prisma WASM needs ~250MB base. MCP handlers use 512MB.
- **Search**: MCP search uses pgvector semantic search (primary) with PostgreSQL `ILIKE` fallback. OpenSearch code exists in `opensearch.ts` but is unused by MCP handlers — kept only for background analysis indexing.

## Liquid Glass

macOS 26+ translucent window effect via `@zakim24/electron-liquid-glass`. This is a core visual feature, not a nice-to-have.

**Architecture** (3 layers):
1. **Native module** ([src/main/liquid-glass.ts](src/main/liquid-glass.ts)): Dynamic `require()` with fallback package names. Exports `isGlassSupported()`, `applyGlassEffect(window, options)`, `applyGlassEffectOnLoad(window, options)`, `getGlassPlatformInfo()`. Options: `{ cornerRadius?, tintColor?, opaque? }`.
2. **Window creation** ([src/main/window-manager.ts](src/main/window-manager.ts), [src/main/floating-window.ts](src/main/floating-window.ts)): Checks `isGlassSupported()` before creating window. Sets `transparent: true` for glass OR `vibrancy: 'under-window'` as fallback. Vibrancy must NOT be set when using glass (per library docs). Calls `applyGlassEffectOnLoad()` after window creation.
3. **Renderer CSS** ([src/renderer/styles/globals.css](src/renderer/styles/globals.css)): `glass-mode` class added to HTML via `useGlassMode` hook. CSS variables `--glass-opacity: 0.7`, `--glass-blur: 20px`. Utility classes: `.glass-bg`, `.glass-card`, `.glass-sidebar`, `.floating-panel-bg` — all use `backdrop-filter: blur()`.

**Windows using glass**: Main window (default options) and floating recorder panel (`cornerRadius: 12`).

**Fallback chain**: Glass not supported → vibrancy `'under-window'` + `visualEffectState: 'active'` → solid `backgroundColor`. Reduced transparency accessibility setting → disables glass.

**IPC**: `glass:is-supported` and `glass:get-platform-info` handlers in [src/main/ipc-handlers.ts](src/main/ipc-handlers.ts), exposed via preload as `window.api.glass.*`.

**When modifying windows**: Always check `isGlassSupported()` and handle both paths. Never set `vibrancy` and `transparent: true` simultaneously. Use `applyGlassEffectOnLoad()` (not `applyGlassEffect()` directly) to handle race conditions with page loading.

## Reference Documents

- [AGENTS.md](./AGENTS.md) — Frontend/design guidelines, Context7 MCP usage (READ BEFORE UI WORK)
- [docs/SYSTEM-OVERVIEW.md](docs/SYSTEM-OVERVIEW.md) — How the system works (UPDATE AFTER CHANGES)
- [Product_spec.md](./Product_spec.md) — Full product specification (Section 9 = design system)
- [prisma/schema.prisma](prisma/schema.prisma) — Database schema with field comments
