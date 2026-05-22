# Merge Decisions: zibda-latest → merge-reasoning-ui-overhaul

**Date:** 2026-02-07
**PR:** #5 — Zibda latest into zaki latest
**Base branch:** `merge-reasoning-ui-overhaul` (7 unique commits: recording orchestration, sidebar, dashboard layout, workflow deletion, question/session fixes)
**Source branch:** `zibda-latest` (3 unique commits: backend deploy config, sync workflow_id filtering, auth improvements, chat system)

---

## Summary of Decisions

| # | File | Decision | Rationale |
|---|------|----------|-----------|
| 1 | docs/SYSTEM-OVERVIEW.md | **Use other branch** | Describes the full AI stop flow (Prompt B, tasks/steps). Your branch's version says AI is "not yet wired up" which is outdated. |
| 2 | src/main/ai/session-ai.ts | **Use your branch** | Keep `getAiKeyManager` import. Your branch introduced a dedicated AI key manager module (fetching, caching, refresh). Cleaner than the old direct API client import. |
| 3 | src/main/ipc-handlers.ts | **Use other branch** | Both `session:stop` and `recording:stop` handlers use the centralized `stopRecording()` from `recording-control.ts`. All stop paths (tray, dashboard, floating panel) go through the same logic. |
| 4 | src/main/tray-icons.ts | **Use other branch** | Pre-encoded base64 PNG icons instead of programmatic pixel-by-pixel generation. Simpler, more reliable, avoids SVG decode failures. |
| 5 | DashboardPage.tsx (imports) | **Use other branch** | Imports `Pause`, `Play`, `Square` icons for recording controls. Remove duplicate `ArrowRight` import from your branch. |
| 6 | DashboardPage.tsx (component setup) | **Use other branch** | Adds `SyncSnapshot` type, `getQuestionContextLine` helper, per-selector Zustand access for `pendingQuestions`, and `syncSnapshot` state. More feature-complete. |
| 7 | DashboardPage.tsx (handleEndWorkflow) | **Use other branch** | Uses `stopWorkflow()` from the Zustand store instead of calling `window.api` directly. Proper separation of concerns. |
| 8 | DashboardPage.tsx (handleStartRecording) | **Use other branch** | Dashboard reacts to workflow started event (`handleWorkflowStarted`). The StartTaskDialog handles the actual start. |
| 9 | DashboardPage.tsx (bottom section) | **Use other branch** | Keeps the Sync Health card. Your branch had a duplicate "Recent Workflows" card (bug). |
| 10 | QuestionsPage.tsx | **Use other branch, minus stats** | Keep the full inline question list + detail panel + answer/dismiss/snooze from the other branch. **Remove** the `StatsCard` component, `formatRelativeTime` helper, and the `<StatsCard />` render at the bottom. The `QuestionsQueue` import from your branch is not needed. |
| 11 | StartTaskDialog.tsx | **Use other branch** | Clean one-liner `await startWorkflow(trimmedName)` instead of direct API call with fallback. |
| 12 | workflow-store.ts | **Use other branch** | Robust fetch with: API availability check, parallel fetch of sessions + active session, request deduplication, race condition handling, active workflow state preservation. |

---

## Detailed Resolution Plan

### 1. docs/SYSTEM-OVERVIEW.md (lines 82-100)
- **Keep other branch's version**: Full coordinated stop flow description
- **Remove your branch's version**: "immediately completed" / "not yet wired up" text

### 2. src/main/ai/session-ai.ts (lines 44-49)
- **Keep your branch's version**: `import { getAiKeyManager } from '../sync/ai-key-manager'`
- **Remove other branch's version**: `getSyncApiClient` and `getCurrentUser` imports

### 3. src/main/ipc-handlers.ts — Two conflict zones
- **session:stop (lines 413-452)**: Keep other branch's `stopRecording()` call with structured return
- **recording:stop (lines 511-551)**: Keep other branch's `stopRecording()` call with structured return

### 4. src/main/tray-icons.ts — Two conflict zones
- **Icon data (lines 17-157)**: Keep other branch's base64 PNG strings. Remove all programmatic rendering code (CRC32, pngChunk, encodePNG, renderIcon, smoothEdge, RENDERERS).
- **createTrayIcon (lines 165-182)**: Keep other branch's base64 decode + logging + error check.

### 5. DashboardPage.tsx — Six conflict zones
- **Imports (lines 12-21)**: Keep other branch's `Pause, Play, Plus, Square`. Remove duplicate `ArrowRight` and `ChevronRight`.
- **Component setup (lines 36-60)**: Keep other branch's version with SyncSnapshot, per-selector Zustand, pendingQuestions state.
- **syncSnapshot state (lines 65-68)**: Keep other branch's `syncSnapshot` state addition.
- **handleEndWorkflow (lines 138-154)**: Keep other branch's `stopWorkflow()` pattern.
- **handleStartRecording (lines 163-186)**: Keep other branch's `handleWorkflowStarted` callback.
- **Bottom section (lines 412-527)**: Keep other branch's Sync Health card. Remove your branch's duplicate Recent Workflows card.

### 6. QuestionsPage.tsx — Two conflict zones
- **Imports (lines 10-139)**: Keep other branch's full imports BUT remove the `StatsCard` component definition and `formatRelativeTime` helper function.
- **Main content (lines 265-476)**: Keep other branch's question list + detail panel. Remove `<StatsCard />` render.

### 7. StartTaskDialog.tsx (lines 56-73)
- **Keep other branch's version**: `const started = await startWorkflow(trimmedName)`

### 8. workflow-store.ts (lines 191-262)
- **Keep other branch's version**: Robust fetch with deduplication and active session handling.

---

## What Gets Preserved From Each Branch

### From zibda-latest (your branch):
- All backend changes (serverless.yml, backend package.json)
- sync/api-client.ts workflow_id filtering
- auth/supabase-service.ts improvements
- storage/database.ts + service.ts additions
- AI key manager import in session-ai.ts
- docs/HANDOFF-BACKEND-DEPLOY.md

### From merge-reasoning-ui-overhaul (other branch):
- recording-control.ts centralized orchestration
- Hardened IPC handlers using stopRecording()
- Base64 tray icons
- Full Dashboard UI (sync health, pause/resume, questions sidebar)
- Full Questions page (list + detail panel, no stats)
- Clean StartTaskDialog flow
- Robust workflow store fetch

---

**Action required:** Review this document and confirm to proceed with the merge resolution.
