# Dead Code & Dependency Cleanup Audit

**Date:** 2026-02-18
**Scope:** Full codebase scan — desktop app (main + renderer), backend, MCP server, preload

---

## SECTION 1: DELETE — Dead Files & Modules

Confirmed dead. No active code references these. Safe to delete entirely.

| # | What | Why Dead | Action |
|---|------|----------|--------|
| 1 | `src/main/understanding/` (3 files: `analyzer.ts`, `prompts.ts`, `index.ts`) | Grok-based alternative to the Gemini session-ai pipeline. Only referenced in `index.ts.backup`. Never imported by any active code. | **Delete directory** |
| 2 | `src/main/storage/backup.ts` | Backup scheduler that `service.ts` reimplements inline. Never imported outside `storage/`. | **Delete file**, remove from `storage/index.ts` barrel |
| 3 | `src/main/storage/metrics.ts` | Storage metrics that `service.ts` reimplements inline. Never imported externally. | **Delete file**, remove from `storage/index.ts` barrel |
| 4 | `src/main/index-minimal.ts` | Orphan entry point. Not referenced by any config or build tool. | **Delete file** |
| 5 | `src/main/index.ts.backup` | Backup file checked into repo. | **Delete file** |
| 6 | `src/renderer/components/brand/LogoConcepts.tsx` | Design exploration from prototyping. Never imported. | **Delete file** |
| 7 | `src/main/questions/ipc.ts` registration system | Question IPC handlers are already registered directly in `ipc-handlers.ts` (lines 558-823). The `registerQuestionIpcHandlers()`/`unregisterQuestionIpcHandlers()` in `questions/ipc.ts` is a duplicate system that was never called. Questions work fine through the existing handlers. | **Delete `registerQuestionIpcHandlers`, `unregisterQuestionIpcHandlers`, and `QuestionChannels` from `questions/ipc.ts`**. Remove re-exports from `questions/index.ts`. |

---

## SECTION 2: DELETE — Unused NPM Dependencies

### Root package.json (Desktop App)

| Package | Type | Why Unused | Action |
|---------|------|------------|--------|
| `next-themes` | dependency | Zero imports. App is dark-mode-only with no theme switching. | **Remove** |
| `electron-store` | dependency | Zero imports. App uses better-sqlite3 + safeStorage instead. | **Remove** |
| `@electron-toolkit/utils` | dependency | Only referenced in `index.ts.backup` (being deleted). | **Remove** |
| `@types/react-router-dom` | devDependency | react-router-dom 7.x ships its own types. | **Remove** |
| `@types/uuid` | devDependency | Modern uuid ships its own types. | **Remove** |

### Backend package.json

| Package | Type | Why Unused | Action |
|---------|------|------------|--------|
| `@aws-sdk/client-sqs` | dependency | Zero imports. No SQS consumer exists. From removed processing pipeline. | **Remove** |
| `@aws-sdk/client-textract` | dependency | Zero imports. No OCR processing. From removed processing pipeline. | **Remove** |
| `@aws-sdk/client-secrets-manager` | dependency | Zero imports. App uses SSM Parameter Store (`@aws-sdk/client-ssm`) instead. | **Remove** |

**Estimated savings:** ~6MB removed from Lambda bundles.

---

## SECTION 3: DELETE — Dead Backend Code

### `backend/src/types/api.ts` — Remove OCR/Processing Pipeline Types (~190 lines)

These types are from a removed server-side processing pipeline (SQS + Textract). The app now does all AI processing on the desktop via Gemini. Delete these types:

`CaptureProcessingMessage`, `ScreenState`, `AppCategory`, `UIElement`, `OCRResult`, `OCRBlock`, `ContextExtractionResult`, `URLParts`, `TaskDetectionResult`, `CaptureProcessingResult`, `ActionType`, `StepAction`, `ProcessedStep`, `DetectedTask`, `NewPattern`, `ReusablePattern`, `UnderstandingResult`

Also remove `PaginationParams` and `SortParams` (never imported by any handler).

### `backend/src/lib/mcp-usage.ts` — Dead Functions

| Export | Action |
|--------|--------|
| `getMCPUsageStats()` | **Delete** — never imported |
| `MCP_USAGE_MIGRATION` | **Delete** — SQL migration string in code, never executed |

Note: `trackMCPUsage()` IS used and should be kept.

### `backend/src/lib/response.ts` — Dead Functions

| Export | Action |
|--------|--------|
| `corsPreflightResponse()` | **Delete** — CORS is handled by API Gateway |
| `withErrorHandling()` | **Delete** — never imported |

### `backend/src/lib/rate-limit.ts` — Dead Function

| Export | Action |
|--------|--------|
| `checkRateLimitInMemory()` | **Delete** — dev/test utility never used |

`checkRateLimit()` and `recordRequest()` are used internally by `enforceRateLimit()` — keep but can remove `export` keyword.

### `backend/src/lib/s3.ts` — Dead Functions

| Export | Action |
|--------|--------|
| `verifyUploadComplete()` | **Delete** — never imported |
| `checkHashExists()` | **Delete** — handler does DB-based dedup instead |

Keep `getScreenshotUrl()` (used internally by `generatePresignedUploadUrl()`).

### `backend/src/lib/errors.ts`

| Export | Action |
|--------|--------|
| `ServiceUnavailableError` | **Delete** — never imported |

### `backend/src/lib/db.ts`

| Export | Action |
|--------|--------|
| `disconnectPrisma()` | **Delete** — Lambda containers are disposable, no need for graceful disconnect |

### `backend/src/types/mcp.ts` — Dead Types

| Export | Action |
|--------|--------|
| `MCPError` | **Delete** |
| `MCPUsageRecord` | **Delete** |
| `MCPResponse` | **Delete** — handlers use their own response format |

### Dead IPC Channel

| Channel | File | Action |
|---------|------|--------|
| `tasks:get-sequences` | `src/preload/index.ts:977` | **Delete** — from removed subtask hierarchy. No handler exists, no renderer calls it. |

### Dead Barrel File

`backend/src/handlers/index.ts` and its re-exports in `backend/src/index.ts` are dead. Serverless.yml uses direct file paths to handlers.

**Action:** Delete `backend/src/handlers/index.ts`. Remove handler re-exports from `backend/src/index.ts`.

---

## SECTION 4: DELETE — Dead CSS Classes

All of these CSS classes in `globals.css` are superseded by JS-based Framer Motion animations or inline styles. No component references them.

| Class | Line | Why Dead |
|-------|------|----------|
| `.transition-base` | ~239 | Components use Framer Motion `transitions` instead |
| `.transition-slow` | ~243 | Same |
| `.hover-lift` | ~247 | JS `hoverLift` animation preset is used instead |
| `.focus-ring` | ~251 | Components use Tailwind `focus:ring-*` classes directly |
| `.recording-indicator` | ~256 | Components use JS `recordingPulse` instead |
| `.btn-press` | ~262 | Never used |
| `.floating-control-btn` | ~348 | Never used |
| `.animate-slide-up` | ~395 | Components use Framer Motion `variants.slideUp` instead |
| `.drag-region` | ~283 | Components use inline `-webkit-app-region: drag` (required for Electron) |

---

## SECTION 5: ✅ COMPLETED — Power Monitor Unused Functions (Deleted 2026-02-21)

The core power monitor infrastructure IS used — `initPowerMonitor()` is called in `index.ts:358` with callbacks for power state, idle, and battery changes. The following helper/policy functions were deleted as they were never called:

| Export | Line | Status |
|--------|------|--------|
| `getCurrentPowerState()` | ~174 | ✅ Deleted |
| `getIdleTime()` | ~181 | ✅ Deleted |
| `isSystemIdle()` | ~188 | ✅ Deleted |
| `isRunningOnBattery()` | ~195 | ✅ Deleted |
| `shouldCaptureBeActive()` | ~202 | ✅ Deleted |
| `shouldPerformSync()` | ~211 | ✅ Deleted |

Kept: `initPowerMonitor()`, `destroyPowerMonitor()`, `SystemPowerState`, `PowerMonitorCallbacks` — these are actively used.

---

## SECTION 6: DELETE — Renderer Dead Code

### Dead Stores/Exports

| Store | Export | Action |
|-------|--------|--------|
| `auth-store.ts` | `useInitAuth()` (~491) | **Delete** — empty function body, does nothing |
| `chat-store.ts` | `ChatWorkflowOption` type (~31) | **Delete** — never imported |

### Dead Components

| Component | File | Action |
|-----------|------|--------|
| `QuestionBadgeInline` | `components/questions/QuestionBadge.tsx:50` | **Delete** — never rendered |

### Dead Lib

| Export | File | Action |
|--------|------|--------|
| `sidebarCollapse` | `lib/animations.ts:126` | **Delete** — never imported |

---

## SECTION 7: KEEP — Not Actually Dead

These were flagged by the scan but should NOT be removed.

### Liquid Glass Exports (`src/main/liquid-glass.ts`)

`isGlassEnabled()`, `setGlassEnabled()`, `GlassResult`, `shouldReduceTransparency()`, `applyGlassEffect()` — these are the **internal API** of the liquid glass module. They're used by `applyGlassEffectOnLoad()`, `window-manager.ts`, `floating-window.ts`, and `ipc-handlers.ts`. They're essential for macOS 26 Liquid Glass support. **Keep all.**

### OpenSearch Functions (`backend/src/lib/opensearch.ts`)

MCP search now uses pgvector semantic search (`vector-search.ts`) instead of OpenSearch. The OpenSearch search functions (`searchTasks`, `searchPlatforms`, etc.) are **no longer on the active search path**. Only `ensureIndices`, `indexAnalysesBatch`, and `deleteAnalysesByWorkflow` are still imported by handlers for background analysis indexing. The unused search functions could be removed, but keeping them is low-risk since the file isn't bundled into MCP handlers.

### Status Notification Functions (`src/main/ipc-handlers.ts`)

`updateCaptureCount()`, `updateSyncStatus()`, `notifyTrayStatusChange()` — the renderer doesn't listen for these channels and gets status through IPC invoke calls and store refreshes instead. These are dead push-notification functions that were never integrated. **However**, they represent a valid optimization (push vs poll). **Keep for now** — consider wiring up later for real-time UI updates.

### Store Selectors Used Only in Tests

`deriveSyncVisualState`, `exportSettings` — used in tests. Tests validate these functions work correctly. **Keep.**

### Hooks That Could Be Used

`useDebounce` — a well-implemented debounce hook. Components that do search/filter could benefit from it. **Keep** for future use.

`useGlassPlatformInfo` — companion to the glass mode system. **Keep** alongside other liquid glass code.

### Onboarding Store Selectors

`useOnboardingStatus`, `useOnboardingPermissions` — optimized selector hooks for onboarding. The onboarding flow might use these when refined. **Keep.**

### Store/Component Exports Used Internally

`usePlatformCount`, `formatDateLabel`, `formatTimeRange`, `TIME_GROUP_INTERVAL_MINUTES`, `safeJsonParse` — used internally within their files. The `export` keyword is unnecessary but harmless. **Low priority** — optionally remove `export` keyword.

### Capture/Storage/Sync Module Barrel Re-exports

Functions like `captureAllDisplays`, `getAllDisplays`, `getScreenCaptureStats`, etc. are internal module APIs re-exported via barrel files. They provide a clean public API surface for each module even if not all functions are called yet. **Keep** — this is standard module design.

---

## SECTION 8: YOUR CALL — Unfinished Features

These are polished, ready-to-use components that were built but never wired into the app. They're not dead code — they're unshipped features. Up to you whether to wire them in or remove them.

### ChatSuggestions (`src/renderer/components/chat/ChatSuggestions.tsx`)

A clean 39-line component showing suggestion chips ("What tasks do I do most often?", "How do I submit assignments on Canvas?", etc.). Uses Framer Motion stagger animations. Takes an `onSelect` callback.

**Options:** Wire into ChatPage as empty-state suggestions, or delete if chat doesn't need them.

### StartRecordingBanner (`src/renderer/components/shared/StartRecordingBanner.tsx`)

A polished 74-line banner component with a "Ready to start capturing?" CTA, Play button, dismissible. Comments say "Per manual recording start plan" — this was designed for first-time users.

**Options:** Show on DashboardPage when no recordings exist, or delete if onboarding handles this.

### TasksSkeleton & TaskDetailSkeleton (`src/renderer/components/tasks/TasksSkeleton.tsx`)

Proper loading skeletons for the tasks view (filter bar + card list skeleton, detail view skeleton). Currently, TasksPage handles loading inline.

**Options:** Use as loading states in TasksPage/TaskDetail, or delete if inline loading is preferred.

---

## SECTION 9: REFACTOR — Duplicate Logic

### DUP-1: MCP Handler Rate-Limit Boilerplate (6 files, identical block)

**Files:** All MCP handlers in `backend/src/handlers/mcp/`

```typescript
const apiKeyHeader = event.headers['X-Api-Key'] || event.headers['x-api-key'] || ''
let rateLimitKey: string
if (apiKeyHeader.length > 0) {
  const crypto = await import('crypto')
  rateLimitKey = crypto.createHash('sha256').update(apiKeyHeader).digest('hex')
} else {
  rateLimitKey = `user:${userId}`
}
```

**Action:** Extract to `getRateLimitKey(event, userId)` in `rate-limit.ts`.

### DUP-2: `AnalysisRecord` Interface Defined Twice

- `src/main/ai/prompts.ts:32` — duplicate
- `src/shared/types.ts:154` — canonical

**Action:** Delete from `prompts.ts`, import from `@/shared/types`.

### DUP-3: `LocalCapture` Interface Duplicated

- `src/main/storage/types.ts:22` — canonical (full version)
- `src/renderer/types/index.ts:23` — simplified copy
- `src/preload/index.d.ts:339` — mirrors renderer version

**Action:** Low priority. Electron IPC boundary makes sharing types tricky. Could use a shared types file but not worth the risk right now.

---

## SECTION 10: DELETE — Dead Workflow-Picker Plumbing in Chat

Infrastructure for a workflow-picker feature that was built but never wired to any UI component. No renderer component reads or sets any of these values.

### Dead Fields in Response/Store Types

| Field | Locations | Action |
|-------|-----------|--------|
| `workflowOptions` | `ChatResponse` type (`src/main/chat/types.ts`), IPC response (`src/main/chat/ipc.ts`), chat store (`src/renderer/stores/chat-store.ts`) | **Delete** |
| `selectedWorkflowId` | Same three locations | **Delete** |
| `workflowSelectionSuggested` | Same three locations | **Delete** |
| `workflowDigest` | Response type + chat store | **Delete** |
| `selectedWorkflowDetail` | Response type + chat store | **Delete** |

### Dead Service Methods (`src/main/chat/service.ts`)

| Method | Action |
|--------|--------|
| `isWorkflowIntent()` | **Delete** — detects workflow intent for picker logic, never called |
| `getSelectedWorkflowDetail()` | **Delete** — fetches detail for selected workflow, never called |

### Dead Store Action (`src/renderer/stores/chat-store.ts`)

| Export | Action |
|--------|--------|
| `setSelectedWorkflowId` | **Delete** — action to set selected workflow, never called by any component |

---

## EXECUTION PLAN

### Phase 1: Safe Deletions (no behavior change)
1. Delete 8 unused npm dependencies (Section 2)
2. Delete dead files & modules (Section 1): `understanding/`, `backup.ts`, `metrics.ts`, `index-minimal.ts`, `index.ts.backup`, `LogoConcepts.tsx`, question IPC registration
3. Delete dead backend code (Section 3): OCR types, dead functions, dead barrel
4. Delete dead CSS classes (Section 4)
5. Delete power monitor unused functions (Section 5)
6. Delete renderer dead code (Section 6)
7. Remove dead IPC channel `tasks:get-sequences` from preload

### Phase 2: Refactoring (low risk)
8. Extract MCP rate-limit boilerplate to shared function (DUP-1)
9. Deduplicate `AnalysisRecord` interface (DUP-2)

### Phase 3: Your Decision (unfinished features)
10. ChatSuggestions — wire in or delete?
11. StartRecordingBanner — wire in or delete?
12. TasksSkeleton — wire in or delete?
