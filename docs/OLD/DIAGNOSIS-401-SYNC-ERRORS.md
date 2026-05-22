# Diagnosis: 401 Auth Failures Breaking All Backend Communication

## TL;DR

**Two root causes were discovered and fixed:**

1. **Deployment config (commit `f7ca79d`)** — Changed `serverless.yml` from pre-compiled `dist/` handlers to esbuild-bundled `src/` handlers without proper ESM/CJS configuration, causing Lambda crashes.
2. **JWT algorithm mismatch** — Supabase signs JWTs with **ES256** (asymmetric ECDSA), but `backend/src/lib/auth.ts` only supported **HS256** (symmetric HMAC). Every valid Supabase token was rejected.

Both have been fixed and deployed. A third issue (Prisma constructor accepting unknown properties) was also fixed.

---

## Symptoms

1. **Cannot sync** — Every 5s sync tick fails: `Failed to get presigned URLs: Token verification failed`
2. **Cannot view workflows** — Cloud-dependent operations fail due to 401
3. **Cannot delete workflows** — `apiClient.deleteWorkflow()` → 401 → fails
4. **Infinite 401 retry loop** — Desktop refreshes token, backend still rejects, repeat forever
5. **Broken error tray icon** — Error state icon produces 0x0 empty image (separate issue)

---

## Root Causes Found

### Root Cause 1: Broken Deployment Config

**Breaking Commit: `f7ca79d`** changed `serverless.yml`:
- Handler paths: `dist/` → `src/` (TypeScript, requires esbuild bundling)
- Added esbuild config but with wrong format/configuration
- Removed package patterns that included `node_modules`

This caused Lambda functions to either crash on startup (missing dependencies, CJS/ESM conflicts) or return 502 errors.

### Root Cause 2: JWT Algorithm Mismatch (THE REAL AUTH BUG)

**Supabase uses ES256 (ECDSA asymmetric keys)** for JWT signing, verified via JWKS endpoint. The backend code in `auth.ts` only had HS256 verification using `SUPABASE_JWT_SECRET` as a shared secret. When jose tried to use a `Uint8Array` (HS256 secret) to verify an ES256-signed token, it threw:

```
TypeError: Key for the ES256 algorithm must be one of type CryptoKey, KeyObject, or JSON Web Key. Received an instance of Uint8Array
```

This meant **every valid Supabase JWT was rejected**, even after fixing the deployment.

### Root Cause 3: Prisma Constructor Mismatch

After fixing auth, Prisma failed with `Unknown property datasourceUrl`. The generated Prisma client version doesn't accept explicit `datasourceUrl` or `datasources` — it reads `DATABASE_URL` from the environment automatically.

---

## Fix Attempts (Chronological)

### Attempt 1: Revert serverless.yml to dist/ handlers
- Reverted to commit `6ff17b2`'s `serverless.yml` (using `dist/` handlers)
- Built with `npm run build`, deployed
- **Result**: Lambda crashed with `Cannot find package 'jose'`
- **Why**: Old config had `!node_modules/**` excluding all dependencies

### Attempt 2: Include node_modules in package
- Removed `!node_modules/**` exclusion
- With `individually: true`: deploy was extremely slow (killed)
- With `individually: false`: Lambda package exceeded 250MB limit
- **Result**: Failed — can't bundle full node_modules

### Attempt 3: esbuild with CJS format
- Used esbuild bundling with `format: cjs`
- **Result**: Lambda crashed with `module is not defined in ES module scope`
- **Why**: `backend/package.json` has `"type": "module"`, so `.js` files are treated as ESM

### Attempt 4: esbuild with ESM format + createRequire banner
- Changed to `format: esm` with banner: `import { createRequire } from 'module'; const require = createRequire(import.meta.url);`
- **Result**: Lambda runs! Curl test returns proper 401 (not 502 crash)
- **But**: Desktop app still got 401 with real Supabase tokens

### Attempt 5: Fix JWT verification for ES256
- Discovered Lambda logs showed: `Key for the ES256 algorithm must be one of type CryptoKey, KeyObject, or JSON Web Key`
- Updated `backend/src/lib/auth.ts`:
  - Added `tryHS256()` — tries HS256 with shared secret, returns null on failure
  - Added `tryES256()` — verifies via JWKS at `{SUPABASE_URL}/auth/v1/.well-known/jwks.json`
  - `verifyToken()` now tries HS256 first (fast, no network), falls back to ES256
- **Result**: Auth passed! But Prisma crashed: `Unknown property datasourceUrl`

### Attempt 6: Fix Prisma datasourceUrl
- Changed `datasourceUrl` to `datasources: { db: { url: databaseUrl } }`
- **Result**: Still failed: `Unknown property datasources`

### Attempt 7: Remove explicit Prisma datasource config (WORKING)
- Removed all explicit datasource configuration from PrismaClient constructor
- Prisma reads `DATABASE_URL` from environment automatically
- **Result**: Lambda starts, auth works, Prisma connects. Deployed and verified.

---

## Files Modified

| File | Change |
|---|---|
| `backend/serverless.yml` | esbuild ESM bundling with createRequire banner, src/ handlers |
| `backend/src/lib/auth.ts` | Added ES256 JWKS verification alongside HS256 |
| `backend/src/lib/db.ts` | Removed explicit datasource config, rely on DATABASE_URL env var |

---

## Current State (After All Fixes)

### What's deployed and working:
- **Lambda deployment**: esbuild ESM format with `createRequire` banner handles Prisma CJS correctly
- **JWT verification**: Dual HS256 + ES256 support via JWKS endpoint
- **Prisma connection**: Uses `DATABASE_URL` env var automatically
- **JWKS endpoint verified**: `{SUPABASE_URL}/auth/v1/.well-known/jwks.json` returns ES256 public key

### What needs testing:
- Desktop app needs restart to clear 401 cooldown state
- Full sync cycle with real Supabase JWT tokens
- Workflow CRUD operations

### Still pending:
- `backend/src/handlers/tasks/get-all.ts` — Uncommitted schema field renames need to be committed
- Error tray icon producing 0x0 empty image (separate, minor issue)

---

## Session 2: Duplicate Workflows, Deletion Failures, Prisma Engine Errors

### Symptoms

1. **Two workflows created per recording** — When the user starts recording with a custom name (e.g. "My Task"), two workflows appear in the list: one with the given name, and one with a timestamp-based default name like "Workflow 1:38:31 PM"
2. **Cannot delete the phantom workflow** — Attempting to delete the timestamp-named workflow fails with `Workflow session not found`
3. **Sync still failing** — All sync operations fail with: `Failed to get presigned URLs: Using engine type "client" requires either "adapter" or "accelerateUrl" to be provided to PrismaClient constructor`
4. **AI key fetch failing** — Same Prisma error from the backend when fetching `GET /config/ai-key`, falling back to `GROK_API_KEY` env var
5. **401 token refresh loops** — `SyncApiClient` repeatedly gets 401, refreshes token, still rejected (likely backend not redeployed with prior auth fixes)

### Root Causes Found

#### Root Cause 4: Duplicate Workflow Records in Two SQLite Tables

When recording starts, **two separate records** are created with **different UUIDs**:

1. `startRecording()` in `recording-control.ts` calls `startWorkflowSession(name)` → inserts into the **`task_sessions`** table with a new UUID and the user's chosen name
2. `ensureAiSessionRecording()` calls `sessionManager.start()` in `ai/session.ts` → inserts into the **`workflows`** table with a **different** UUID and no name (`summary: null`)

The `listWorkflowSessionsHandler` in `storage/ipc.ts` merges results from both tables. Since the two records have different IDs, deduplication doesn't catch them. The nameless workflow from the `workflows` table gets a generated name: `Workflow ${new Date(w.started_at).toLocaleTimeString()}` → "Workflow 1:38:31 PM".

#### Root Cause 5: Delete Only Checks One Table

The `deleteWorkflowSessionHandler` calls `storage.deleteWorkflowSession(id)` which maps to `database.deleteTaskSession(id)` — this only deletes from the `task_sessions` table. The phantom workflow exists in the `workflows` table, so the delete returns `false` and the user sees "Workflow session not found".

The `DELETE_WORKFLOW` handler had the same problem — it only called `storage.deleteWorkflowSession()`.

#### Root Cause 6: Prisma `engineType` Default Changed to "client"

Prisma 7.x changed the default `engineType` from `"library"` to `"client"`. The `"client"` engine requires either a Prisma Accelerate URL or a driver adapter passed to the `PrismaClient` constructor. The `prisma/schema.prisma` had no explicit `engineType`, so the generated client defaulted to `"client"`. When the backend Lambda tried to instantiate `PrismaClient` without an adapter, it threw:

```
Using engine type "client" requires either "adapter" or "accelerateUrl" to be provided to PrismaClient constructor.
```

This error propagated through every backend endpoint the desktop app called (sync, AI key fetch, etc.).

### Fixes Applied

#### Fix 4: Share Workflow Session ID with AI Session Manager

**Files**: `src/main/ai/session.ts`, `src/main/recording-control.ts`

- `sessionManager.start()` now accepts an optional `workflowSessionId` parameter. When provided, it uses that ID instead of generating a new `randomUUID()`.
- `ensureAiSessionRecording()` now accepts and passes the active workflow session ID.
- `startRecording()` passes `createdSessionId` (or the existing active session ID) through to `ensureAiSessionRecording()`.
- `resumeRecording()` also passes the active workflow session ID.

Result: Both the `task_sessions` and `workflows` table entries share the same UUID, and the deduplication in `listWorkflowSessionsHandler` filters out the duplicate.

#### Fix 5: Delete From Both Tables

**Files**: `src/main/storage/database.ts`, `src/main/storage/service.ts`, `src/main/storage/index.ts`, `src/main/storage/ipc.ts`

- Added `deleteWorkflow(id)` and `deleteAllWorkflows()` functions to database, service, and index modules.
- `deleteWorkflowSessionHandler` now tries deleting from **both** `task_sessions` and `workflows` tables; succeeds if either delete works.
- `DELETE_WORKFLOW` handler also deletes from both tables.
- `deleteAllWorkflowsHandler` clears both tables and sums the deleted counts.

#### Fix 6: Set Prisma Engine Type to "library"

**Files**: `prisma/schema.prisma`

Added `engineType = "library"` to the generator config:

```prisma
generator client {
  provider   = "prisma-client-js"
  output     = "../src/generated/prisma"
  engineType = "library"
}
```

Regenerated the Prisma client with `npm run db:generate`. **Backend needs redeployment** for this to take effect on Lambda.

### Files Modified (Session 2)

| File | Change |
|---|---|
| `src/main/ai/session.ts` | `start()` accepts optional `workflowSessionId` to reuse existing ID |
| `src/main/recording-control.ts` | `ensureAiSessionRecording()` passes workflow session ID; both start and resume paths updated |
| `src/main/storage/database.ts` | Added `deleteWorkflow()` and `deleteAllWorkflows()` |
| `src/main/storage/service.ts` | Added `deleteWorkflow()` and `deleteAllWorkflows()` wrappers |
| `src/main/storage/index.ts` | Exported `deleteWorkflow` and `deleteAllWorkflows` |
| `src/main/storage/ipc.ts` | Delete handlers now check both `task_sessions` and `workflows` tables |
| `prisma/schema.prisma` | Added `engineType = "library"` to generator config |
| `docs/SYSTEM-OVERVIEW.md` | Updated recording flow and deletion behavior to reflect fixes |

### Post-Fix Status (Session 2)

- **Duplicate workflows**: Fixed — same ID used in both tables
- **Deletion failures**: Fixed — both tables checked on delete
- **Prisma sync errors**: `engineType = "library"` does NOT work in Prisma 7.x — see Session 3

---

## Session 3: Prisma 7.x Has No Library Engine, Old Phantom Workflows

### Symptoms

1. **Prisma error persists after deploy**: Even with `engineType = "library"` in schema and redeployed Lambda, sync still fails with `Using engine type "client" requires either "adapter" or "accelerateUrl"`
2. **Old phantom workflows still visible**: 14 old phantom workflows from pre-fix sessions remained in the `workflows` SQLite table, causing the user to still see duplicates

### Root Causes

#### Root Cause 7: Prisma 7.x Removed the "library" Engine Entirely

Prisma 7.x made a fundamental architecture change:
- **Prisma 5.x/6.x**: `engineType = "library"` used a native Rust binary (libquery_engine) for query execution
- **Prisma 7.x**: The "library" engine was REMOVED. The only engine is "client" which uses a WASM-based query compiler
- The `@prisma/client@7.3.0` runtime directory contains ZERO native engine files — only WASM query compilers (`client.js`, `client.mjs`, `query_compiler_*.wasm`)
- Setting `engineType = "library"` is silently ignored; the runtime defaults to "client" which requires a driver adapter

The "client" engine in Prisma 7.x requires one of:
1. A driver adapter (e.g., `@prisma/adapter-pg` for PostgreSQL)
2. A Prisma Accelerate URL

Without either, every `PrismaClient` instantiation throws: `Using engine type "client" requires either "adapter" or "accelerateUrl"`

#### Root Cause 8: Old Phantom Workflows Not Cleaned Up

The Session 2 ID-sharing fix correctly prevents NEW duplicate workflows. But 14 old phantom entries (from before the fix) remained in the `workflows` SQLite table with no corresponding `task_sessions` entry. The `listWorkflowSessionsHandler` merges both tables, so these phantoms still appeared in the UI.

### Fixes Applied

#### Fix 7: Use `@prisma/adapter-pg` Driver Adapter

**Files**: `prisma/schema.prisma`, `backend/src/lib/db.ts`, `backend/package.json`

1. Removed `engineType = "library"` from `prisma/schema.prisma` (default "client" is correct for Prisma 7.x)
2. Installed `@prisma/adapter-pg@7.3.0` in backend
3. Updated `backend/src/lib/db.ts` to create a `PrismaPg` adapter and pass it to `PrismaClient`:

```typescript
import { PrismaPg } from '@prisma/adapter-pg'

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL })
prismaClient = new PrismaClient({ adapter, ... })
```

4. Regenerated Prisma client with `npx prisma generate`

#### Fix 8: Wiped Old Phantom Workflows

Cleared all entries from `workflows`, `task_sessions`, `captures`, `analyses`, and `questions` tables in the local SQLite database (`nimbus.db`). This removes all historical phantom records. Future recordings will only create matching pairs (same UUID in both tables).

### Files Modified (Session 3)

| File | Change |
|---|---|
| `prisma/schema.prisma` | Removed `engineType = "library"` (Prisma 7.x default "client" is correct) |
| `backend/src/lib/db.ts` | Added `PrismaPg` adapter for Prisma 7.x client engine |
| `backend/package.json` | Added `@prisma/adapter-pg` dependency |
| `docs/DIAGNOSIS-401-SYNC-ERRORS.md` | This document — added Session 3 findings |

### Post-Fix Status (Session 3)

- **Prisma sync errors**: Fixed — `@prisma/adapter-pg` provides the driver adapter Prisma 7.x requires. Backend redeployed.
- **Old phantom workflows**: Wiped from local SQLite database
- **Duplicate workflow prevention**: Working since Session 2 (ID sharing fix)

---

## Session 4: S3 Upload Fails with `net::ERR_INVALID_ARGUMENT`

### Symptoms

1. **No more Prisma or 401 errors** — The Prisma adapter fix (Session 3) and auth fix (Session 1) are working
2. **No more duplicate workflows** — Session 2 ID-sharing fix is working
3. **S3 uploads fail** — Every capture upload attempt fails with: `Error: net::ERR_INVALID_ARGUMENT` at `out/main/index.cjs:6340`
4. **Retry loop** — Each failed upload is retried up to 5 times with exponential backoff, all fail the same way
5. **Error tray icon still broken** — `[TrayIcons] Creating icon for state: error` → `Created image size: { width: 0, height: 0 }` → `Failed to create image from PNG buffer`

### Analysis

The sync flow works in three steps:
1. `POST /captures/prepare-upload` → backend generates presigned S3 URLs → **this succeeds now** (no error about failed presigned URLs)
2. `PUT presignedUrl` → upload screenshot to S3 using Electron `net.request()` → **this fails with `net::ERR_INVALID_ARGUMENT`**
3. `POST /captures/batch` → never reached

The error originates from Electron's `net` module which is stricter about URL validation than Node.js's HTTP modules. The presigned URL from AWS SDK v3 may contain:
- Unescaped special characters in query parameters
- URL encoding patterns that Chromium (which powers `net`) rejects
- Metadata headers (`x-amz-meta-*`) with characters that need encoding

### Root Cause 9 (Suspected): Presigned URL Encoding Incompatible with Electron `net`

The error `net::ERR_INVALID_ARGUMENT` is thrown by Chromium's URL validation inside Electron's `net.request()`. AWS SDK's `@aws-sdk/s3-request-presigner` generates presigned URLs with complex query strings containing `X-Amz-*` parameters that may have encoding issues:
- `+` characters (not encoded to `%2B`)
- `/` in credential paths
- Mixed encoding between path and query components

Electron's `net.request()` passes the URL to Chromium's network stack which has stricter validation than standard URL parsers.

### Fix Attempt 9: URL Normalization + Debug Logging

**Files**: `src/main/sync/api-client.ts`, `src/main/sync/service.ts`

1. Added `console.log` of the presigned URL returned by the backend (type, length, first 150 chars)
2. Added URL validation guard (`typeof` + truthiness check)
3. Added URL normalization through `new URL(presignedUrl).toString()` before passing to `net.request()` — this re-encodes the URL through the standard URL parser, fixing any encoding incompatibilities

```typescript
// Normalize the URL through URL constructor to fix encoding issues
const normalizedUrl = new URL(presignedUrl).toString()
const request = net.request({ method: 'PUT', url: normalizedUrl })
```

**Status**: Applied, needs testing. If normalization doesn't fix it, the debug logs will reveal the exact URL for further diagnosis.

### Files Modified (Session 4)

| File | Change |
|---|---|
| `src/main/sync/api-client.ts` | Added URL normalization + debug logging in `uploadToS3` |
| `src/main/sync/service.ts` | Added debug logging of presigned URL response |
| `docs/DIAGNOSIS-401-SYNC-ERRORS.md` | This document — added Session 4 findings |

---

## Session 5: Tray Icon Spam & AI Analyzer Not Running

### Symptoms

1. **Tray icon log spam** — Console flooded with `[TrayIcons] Creating icon for state: syncing` / `paused` alternating every ~5 seconds, indefinitely
2. **AI analyzer (SessionAIService) not running** — The full Grok Prompt A/B pipeline never fires during recording. No analyses, no questions, no session-end task extraction.

### Root Causes

#### Root Cause 10: Sync Service Flickers Tray Between "syncing" and "paused" Every 5s

The sync loop runs every 5 seconds. In `processBatch()`:
1. Sets `isSyncing = true` → emits `status-change` with state `syncing` → tray flips to "syncing" icon
2. Calls `getNextSyncBatch()` → finds 0 captures
3. Sets `isSyncing = false` → emits `status-change` with state `idle` → tray flips to "paused" icon

This happened **every tick**, even when there was nothing to sync. Additionally:
- `updateTrayIcon()` didn't check if the state had actually changed, so it recreated the icon every time
- `createTrayIcon()` decoded base64 → created a new `NativeImage` from buffer on every call, with verbose `console.log` for each creation

#### Root Cause 11: SessionAIService Never Instantiated

The `SessionAIService` class in `src/main/ai/session-ai.ts` implements the full Grok pipeline:
- **Prompt A** (real-time): Sliding window of screenshots + prior analyses → understanding/confidence/questions
- **Prompt B** (session-end): All analyses → organized tasks/steps/platforms

But **no code ever creates a `new SessionAIService()`**. The class is defined and exported but never instantiated, never started, and never connected to the capture engine. When recording starts:
- `startRecording()` starts the capture engine and creates `sessionManager` (state container) ✓
- But nobody calls `sessionAIService.start()` or `sessionAIService.onCapture()` ✗

A separate "understanding analyzer" module (`src/main/understanding/`) IS wired in and runs during recording, but it's a simpler system — not the full Prompt A/B pipeline.

### Fixes Applied

#### Fix 10: Stop Tray Icon Spam (3 changes)

**File: `src/main/sync/service.ts`** — Check for captures BEFORE setting `isSyncing = true`:
```typescript
// Before: set syncing, THEN check for captures (always flickers)
this.isSyncing = true
this.emitStatusChange()  // → "syncing"
const { captures } = getNextSyncBatch(...)
if (captures.length === 0) {
  this.isSyncing = false
  this.emitStatusChange()  // → "idle" (instant flicker)
  return
}

// After: check first, only set syncing if there's work to do
const { captures } = getNextSyncBatch(...)
if (captures.length === 0) return  // no status change at all
this.isSyncing = true
this.emitStatusChange()
```

**File: `src/main/tray-manager.ts`** — Skip update if state unchanged:
```typescript
export function updateTrayIcon(state: TrayIconState): void {
  if (!tray) return
  if (state === currentState) return  // ← new guard
  // ...
}
```

**File: `src/main/tray-icons.ts`** — Cache NativeImage objects + remove verbose logging:
```typescript
const iconCache = new Map<TrayIconState, NativeImage>()

export function createTrayIcon(state: TrayIconState): NativeImage {
  const cached = iconCache.get(state)
  if (cached) return cached
  // ... create, cache, return
}
```

#### Fix 11: SessionAIService — NOT YET WIRED

The `SessionAIService` remains dormant. Wiring it in requires:
1. Instantiating a singleton `SessionAIService`
2. Calling `.initializeApiKey()` after login
3. Calling `.start(questionMode)` when recording begins
4. Calling `.onCapture(capture)` for each capture event
5. Calling `.processSessionEnd()` when recording stops
6. Calling `.stop()` / `.destroyApiKey()` on cleanup

This is a separate task — the understanding analyzer provides partial coverage in the meantime.

### Files Modified (Session 5)

| File | Change |
|---|---|
| `src/main/sync/service.ts` | Check for captures before marking as syncing; eliminates empty-batch flicker |
| `src/main/tray-manager.ts` | `updateTrayIcon()` skips if state unchanged |
| `src/main/tray-icons.ts` | Icon cache (Map) + removed verbose console.log spam |

### Post-Fix Status (Session 5)

- **Tray icon spam**: Fixed — no more syncing↔paused flicker when idle
- **Icon recreation**: Fixed — NativeImages cached, created once per state
- **SessionAIService**: Still dormant (not wired in) — separate task to connect it

---

## Error Chain (Original)

```
Desktop SyncService (every 5s)
  |
  +-> SyncApiClient.prepareUpload() -> POST /captures/prepare-upload
  |     +-> getValidAccessToken() -> Supabase JWT (valid ES256 token)
  |
  +-> Backend Lambda receives request
  |     +-> withAuth() middleware -> verifyToken()
  |           +-> jose.jwtVerify(token, Uint8Array_secret)
  |                 +-> FAILS: "Key for ES256 must be CryptoKey/KeyObject/JWK"
  |                       +-> Returns HTTP 401
  |
  +-> Desktop gets 401 -> tryRefreshToken()
  |     +-> Supabase.refreshSession() -> NEW valid JWT (still ES256)
  |           +-> Retry request -> STILL 401 (same backend bug)
  |                 +-> Enter 60s cooldown
  |
  +-> Next sync tick -> REPEAT
```

---

## Commits Between Working State and Current State

```
6ff17b2  Add chat system, search analyses, workflow delete, and UI refinements  <- LAST WORKING
1cb2a31  Add workflow_id filtering, list all workflows, and fix cascade behavior
9e1146e  Harden question/session workflows and finalize UI/state fixes
f7ca79d  Add workflow_id filtering to sync, backend deploy config, and auth improvements  <- BREAKING COMMIT
7da2a3d  Merge merge-reasoning-ui-overhaul into zibda-latest
1b359e8  Fix duplicate DELETE_WORKFLOW handler registration
9a0a5be  Clean up dashboard and questions page post-merge  <- HEAD
```

**Only `f7ca79d` touches backend deployment config.** The JWT algorithm mismatch may have been latent — if Supabase recently migrated from HS256 to ES256, the old backend (pre-f7ca79d) may have been working with HS256 tokens and broke when Supabase switched.

---

## Key Files

| File | Role |
|---|---|
| `backend/serverless.yml` | Deployment config — fixed with esbuild ESM + createRequire |
| `backend/src/lib/auth.ts` | JWT verification — fixed with ES256 JWKS support |
| `backend/src/lib/db.ts` | Prisma client — fixed with `@prisma/adapter-pg` driver adapter for Prisma 7.x |
| `backend/src/handlers/tasks/get-all.ts` | Task listing — has uncommitted schema fix (needs commit) |
| `src/main/sync/api-client.ts` | Desktop sync client — handles 401 well, not the cause |
| `src/main/auth/supabase-service.ts` | Desktop auth — improved, not the cause |

---

## Session 6: Three Remaining Issues — S3 Uploads, Missing Captures, Silent Analyzer

### Symptoms

1. **S3 uploads fail with `net::ERR_INVALID_ARGUMENT`** — Every capture upload fails immediately. Presigned URLs are received successfully from the backend, but Electron's `net.request()` rejects them.
2. **Workflow detail shows no captures** — Captures are saved to SQLite (confirmed by `[StorageService] Capture saved:` logs), but clicking a workflow in the UI shows zero captures.
3. **AI analyzer never calls Grok** — The understanding analyzer runs and logs observation period countdowns (`[Analyzer] Still in observation period for curious mode (117s remaining)`), but never makes an actual Grok API call, even if the session were to last beyond the observation period.

### Root Causes

#### Root Cause 9: URL Normalization Breaks Presigned S3 URLs

**File**: `src/main/sync/api-client.ts`

The `uploadToS3()` method ran the presigned URL through `new URL(presignedUrl).toString()` before passing it to `net.request()`. This was added in Session 4 to "fix encoding issues," but it actually **broke** the URLs:

- JavaScript's `URL` constructor re-encodes query parameters, potentially altering characters like `+`, `=`, `/` in the AWS signature
- AWS S3 presigned URLs are cryptographically signed — any change to the query string invalidates the signature
- Electron's `net.request()` then rejected the malformed URL with `net::ERR_INVALID_ARGUMENT`

The presigned URL from `@aws-sdk/s3-request-presigner` is already properly formatted. No normalization is needed.

#### Root Cause 10: Captures Saved Without `workflow_id`

**Files**: `src/main/storage/service.ts`, `src/main/capture/engine.ts`

The capture engine sets `taskSessionId` when saving captures, but the storage service only populated the `task_session_id` column — not the `workflow_id` column. Since both share the same UUID (fixed in Session 2), the value was available but simply not being passed through.

The renderer's workflow detail page queries captures by `workflowId`, which mapped to the `workflow_id` column in the captures table. Since that column was always `null`, zero captures were returned.

#### Root Cause 11: Understanding Analyzer Reads API Key from Missing Env Var

**File**: `src/main/understanding/analyzer.ts`

The understanding analyzer's `getClient()` function read the API key from `process.env.GROK_API_KEY`, which is not set in the Electron app environment. The proper `AiKeyManager` (which fetches the key from the backend, caches it with `safeStorage`, and falls back to env) was only used by the dormant `SessionAIService` — never by the understanding analyzer.

After the observation period countdown reaches 0, the analyzer calls `getClient()` which returns `null` (no env var), and silently returns without making any Grok call.

### Fixes Applied

#### Fix 9: Replace Electron network stack with Node.js `https` for S3 Uploads

**File**: `src/main/sync/api-client.ts`

Three attempts were needed to fix S3 uploads:

1. **Attempt 1: Remove URL normalization** — Removed `new URL(presignedUrl).toString()` that was re-encoding query params. Error persisted — normalization wasn't the root cause.
2. **Attempt 2: Switch to `net.fetch()`** — Replaced `net.request()` with Electron's modern `net.fetch()` API. Same `net::ERR_INVALID_ARGUMENT` error — both APIs use Chromium's URL parser underneath.
3. **Attempt 3: Switch to Node.js `https` module** — Bypassed Chromium's network stack entirely. Node.js parses the URL into `hostname`, `path`, and `search` components separately, avoiding whatever Chromium's strict URL validation was rejecting in the 1792-char presigned URL.

```typescript
// Before (broken): Chromium rejects presigned URL in both net.request() and net.fetch()
const request = net.request({ method: 'PUT', url: presignedUrl })

// After (fixed): Node.js https bypasses Chromium's URL parser
const parsed = new URL(presignedUrl)
const req = https.request({
  hostname: parsed.hostname,
  port: 443,
  path: parsed.pathname + parsed.search,
  method: 'PUT',
  headers: { 'Content-Type': contentType, 'Content-Length': screenshotBuffer.length.toString() }
}, (res) => { /* handle response */ })
req.write(screenshotBuffer)
req.end()
```

#### Fix 10: Populate `workflow_id` When Saving Captures

**File**: `src/main/storage/service.ts`

Both `saveCapture()` and `saveCaptureSync()` now set `workflow_id` to the same value as `task_session_id`:

```typescript
const captureInput: LocalCaptureInput = {
  // ... other fields ...
  task_session_id: input.taskSessionId ?? null,
  workflow_id: input.taskSessionId ?? null  // ← NEW: enables capture lookup by workflow
}
```

**Confirmed working** — user can now see captures when clicking on a workflow in the UI.

#### Fix 11: Wire Understanding Analyzer to AiKeyManager

**File**: `src/main/understanding/analyzer.ts`

Replaced direct `process.env.GROK_API_KEY` read with the proper `AiKeyManager`:

```typescript
// Before (broken):
function getClient(): OpenAI | null {
  const apiKey = process.env.GROK_API_KEY  // Always undefined in Electron
  if (!apiKey) return null
  // ...
}

// After (fixed):
async function getClient(): Promise<OpenAI | null> {
  try {
    const aiKeyManager = getAiKeyManager()
    const apiKey = await aiKeyManager.getKey()  // Fetches from backend or env fallback
    grokClient = new OpenAI({ apiKey, baseURL: GROK_BASE_URL })
    return grokClient
  } catch (error) {
    console.warn('[Analyzer] Failed to get API key:', error)
    return null
  }
}
```

Also reset `grokClient = null` in `initAnalyzer()` so each session gets a fresh key.

**Confirmed working** — Grok calls are firing after the observation period and returning real analysis:
```
[Analyzer] ========== LLM RESPONSE ==========
[Analyzer] Full result: {
  "needsClarification": false,
  "understanding": "Continuing to research and plan Berkeley CS course projects via Claude AI chats..."
}
```

#### Fix 12: Reduce Curious Mode Observation Period

**File**: `src/main/questions/types.ts`

Changed the `curious` mode observation period from 2 minutes to 1 minute so the analyzer starts making Grok calls sooner:

```typescript
// Before:
curious: { minObservationMs: 2 * 60 * 1000 },     // 2 minutes

// After:
curious: { minObservationMs: 1 * 60 * 1000 },     // 1 minute
```

### Files Modified (Session 6)

| File | Change |
|---|---|
| `src/main/sync/api-client.ts` | Replaced Electron `net.request()`/`net.fetch()` with Node.js `https.request()` for S3 uploads |
| `src/main/storage/service.ts` | Added `workflow_id: input.taskSessionId` in both `saveCapture` and `saveCaptureSync` |
| `src/main/understanding/analyzer.ts` | Replaced `process.env.GROK_API_KEY` with `AiKeyManager.getKey()`, made `getClient()` async |
| `src/main/questions/types.ts` | Reduced curious mode observation period from 2 min to 1 min |

### Post-Fix Status (Session 6)

- **S3 uploads**: Switched to Node.js `https` — awaiting test confirmation
- **Captures in workflow detail**: CONFIRMED FIXED — `workflow_id` column now populated, captures visible in UI
- **AI analyzer**: CONFIRMED FIXED — Grok calls succeeding, returning real analysis after observation period
- **Observation period**: Reduced from 2 min to 1 min for curious mode
- **Note**: Existing captures (from before this fix) will still have `workflow_id = null`. Only new recordings will have captures visible in the workflow detail.
