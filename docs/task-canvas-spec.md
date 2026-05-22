# Task Canvas — Spec

## Problem

Nimbus auto-generates task and platform knowledge from screen recordings, but the AI observer is inherently lossy. It sees *what* happened on screen but often misses *why*, gets step boundaries wrong, or lacks context the user takes for granted. Users are the ultimate authority on their own workflows and need a way to correct, enrich, and refine the captured data.

Traditional form-based editing (click field, retype text) treats tasks and platforms as database records. But they're knowledge artifacts — they have semantic relationships, conditional logic, and tacit context that doesn't fit in text fields. Editing them should feel like collaborating with someone who already understands the task.

## Solution

The **Task Canvas** is a two-panel view where users see all captured data about a task or platform and talk to an AI agent that proposes structured edits. Changes appear as inline diffs on the data display, requiring explicit accept/reject. Accepted changes can be undone. Edited data is protected from future AI overwrites.

Applies to: **Tasks** and **Platforms**.

---

## Scope

**In scope:**
- Rewrite/enrich descriptions, add conditional notes to steps, update platform knowledge, add missing context
- Agent proposes changes as inline diffs; user accepts or rejects each one
- Undo accepted changes (revert to previous value)
- Auto-set `user_verified` / `user_edited` flags to protect edited data from future AI overwrites

**Out of scope:**
- Merging/splitting/deleting/reordering steps or tasks
- Creating new tasks or platforms
- Direct inline editing (all edits go through the agent)

---

## User Interaction Examples

| User says | Agent does |
|-----------|-----------|
| "Step 3 is wrong, I actually click 'Export' not 'Download'" | Updates step description, proposes diff |
| "Sometimes I skip step 6 if the amount is under $500" | Adds conditional note to the step description |
| "This task description is too vague, add that it's specifically for quarterly reports" | Rewrites task description with the added context |
| "The platform knowledge is missing that I use the keyboard shortcut Cmd+Shift+E" | Updates platform knowledge text |
| "Add a note that this step requires manager approval first" | Adds prerequisite context to the step |

---

## Architecture

### Layout

Two-panel layout on dedicated routes. Left panel shows all entity data. Right panel is a scoped chat with an AI agent.

```
/canvas/task/:taskId
/canvas/platform/:platformId

┌──────────────────────────────────────────┐
│  ← Back             "Editing: [name]"    │
├────────────────────┬─────────────────────┤
│  DATA PANEL (60%)  │  CHAT PANEL (40%)   │
│                    │                     │
│  [Name]            │  Agent messages     │
│  [Description]     │  with change cards  │
│   ── diff here ──  │                     │
│  [Platforms]       │                     │
│  [Execution 1]     │                     │
│    Step 1          │                     │
│    Step 2 ── diff  │                     │
│  [Undo History]    │  [Input box]        │
└────────────────────┴─────────────────────┘
```

- **Data Panel** (left, scrollable): Renders all entity data. When a change is proposed, the affected field shows a diff view (old value struck through, new value highlighted) with Accept/Reject controls.
- **Chat Panel** (right, scrollable): Conversational interface. Agent's text responses appear here. Change proposals from the `<changes>` block render as compact cards linking to the corresponding diff in the data panel.

### Canvas Agent Service

A separate service from the general chat (`CanvasAgentService`). Reuses the same `AIClient`/`AIProxyClient` and streaming infrastructure but has its own prompting, context loading, and response parsing.

**Flow:**
1. Load full entity data from local SQLite (`getLocalTaskDetail` / `getLocalPlatformDetail`)
2. Build system prompt with full entity context serialized
3. Stream AI response via `aiClient.analyzeStream()`
4. Parse response into conversational text + structured changes
5. Return via generator (chunks) + final result (changes array)

### Change Proposal Format

The agent returns structured JSON change proposals embedded in its response inside a `<changes>` block:

```json
{
  "changes": [
    {
      "id": "change-1",
      "target": "task.description",
      "action": "replace",
      "currentValue": "Submit expense report",
      "proposedValue": "Submit quarterly expense report for the finance team, including receipt attachments",
      "reason": "Added specificity about report type and requirements"
    },
    {
      "id": "change-2",
      "target": "step.{stepId}.description",
      "action": "replace",
      "currentValue": "Click submit",
      "proposedValue": "Click submit (skip if amount < $500 — small amounts auto-approve)",
      "reason": "Added conditional note about auto-approval threshold"
    }
  ]
}
```

**Supported targets:**
- `task.name` — task display name
- `task.description` — task description
- `step.{stepId}.description` — individual step text
- `platform.name` — platform display name
- `platform.knowledge` — platform knowledge text
- `execution.{execId}.context.notes` — execution context notes

### Change Application Flow

1. User types a message (e.g., "Add a note to step 3 that says skip if amount under $500")
2. Agent streams response: conversational explanation + `<changes>` block
3. Store parses changes, adds to `pendingChanges`
4. Data panel highlights step 3 with inline diff preview (Accept / Reject)
5. User clicks **Accept** → IPC call updates SQLite + auto-sets `user_verified = true` → returns `{ success, changeRecord: { previousValue } }`
6. Change moves from `pendingChanges` to `appliedChanges` (with previousValue for undo)
7. Data panel refreshes, shows updated text + Undo button
8. User clicks **Undo** → IPC call reverts SQLite to previousValue → removes from `appliedChanges`

### Edit Protection

When the canvas applies an edit:
- **Tasks**: Sets `user_verified = true`. Prompt B post-processing checks this flag and skips overwriting the description during task matching.
- **Platforms**: Sets `user_edited = true` (new field). Platform knowledge merge skips or uses append-only mode for user-edited platforms.

---

## Implementation

### 1. Database layer — local SQLite

**File: `src/main/storage/database.ts`**

Add functions following the `updateLocalTask` pattern:

- `updateLocalPlatform(platformId, { name?, knowledge?, user_edited? })`
- `updateLocalStep(stepId, { description })`
- `getLocalPlatformDetail(platformId)` — platform + related tasks via `task_platforms` join

Add migration:
```sql
ALTER TABLE platforms ADD COLUMN user_edited INTEGER NOT NULL DEFAULT 0
```

### 2. Backend endpoints

**New: `backend/src/handlers/platforms/update.ts`**
- `PUT /platforms/:platformId` — accepts `{ name?, knowledge?, user_edited? }`
- Follow pattern from `backend/src/handlers/tasks/update.ts`

**New: `backend/src/handlers/steps/update.ts`**
- `PUT /steps/:stepId` — accepts `{ description }`
- Verify ownership via step → taskExecution → userId chain

**Update: `backend/serverless.yml`** — add both routes

**Update: `prisma/schema.prisma`** — add `userEdited Boolean @default(false) @map("user_edited")` to Platform model

### 3. IPC layer

**Update: `src/main/platforms/ipc.ts`**
- Add `platforms:update` and `platforms:get-detail` handlers

**New: `src/main/canvas/ipc.ts`**

Three channels following the streaming pattern from `src/main/chat/ipc.ts`:

- `canvas:send-stream` — takes `{ entityType, entityId, message, history }`, returns `{ streamId }`, pushes chunks via `canvas:stream-chunk`, final response via `canvas:stream-done`
- `canvas:apply-change` — takes `{ entityType, entityId, target, proposedValue, previousValue }`, applies update to local SQLite, returns `{ success, changeRecord }`
- `canvas:undo-change` — takes `{ entityType, entityId, target, previousValue }`, reverts field

**Update: `src/preload/index.ts` + `src/preload/index.d.ts`**
- Add `canvas` namespace (sendStream, applyChange, undoChange, onStreamChunk/Done/Error)
- Add `platforms.update`, `platforms.getDetail`

### 4. Canvas agent service

**New: `src/main/canvas/service.ts`**

Reuses `AIClient`/`AIProxyClient` from `src/main/ai/ai-client.ts` and `ensureAiClient()` pattern from `src/main/chat/service.ts`.

**New: `src/main/canvas/prompts.ts`**

System prompt instructs the AI to:
- See all entity data (serialized in prompt)
- Respond conversationally AND include a `<changes>` JSON block when proposing edits
- Each change: `{ id, target, action, currentValue, proposedValue, reason }`

**New: `src/main/canvas/parser.ts`**

Extracts `<changes>[...]</changes>` from AI response. Returns `{ conversationalContent, changes[] }`.

### 5. Renderer — store

**New: `src/renderer/stores/canvas-store.ts`**

```typescript
interface CanvasState {
  entityType: 'task' | 'platform' | null
  entityId: string | null
  taskDetail: TaskDetailData | null
  platformDetail: PlatformDetailData | null
  isEntityLoading: boolean

  // Chat
  messages: CanvasChatMessage[]
  isStreaming: boolean
  streamingContent: string
  activeStreamId: string | null

  // Changes
  pendingChanges: CanvasChange[]         // proposed, not yet accepted
  appliedChanges: AppliedChange[]        // accepted, with previousValue for undo

  // Actions
  openCanvas(entityType, entityId): void
  sendMessage(content: string): void
  acceptChange(changeId: string): Promise<void>
  rejectChange(changeId: string): void
  undoChange(changeId: string): Promise<void>
}
```

Not persisted — canvas sessions are ephemeral.

**Update: `src/renderer/stores/platform-store.ts`** — add `updatePlatform` action

### 6. Renderer — stream listener hook

**New: `src/renderer/hooks/useCanvasStreamListener.ts`**

Same pattern as `src/renderer/hooks/useChatStreamListener.ts` — subscribes to `canvas:stream-chunk/done/error` and calls canvas store handlers.

### 7. Renderer — UI components

All in `src/renderer/components/canvas/`:

| Component | Purpose |
|-----------|---------|
| `CanvasPage.tsx` | Route component — reads URL params, calls `openCanvas`, renders layout |
| `TaskCanvas.tsx` | Two-panel layout for tasks |
| `PlatformCanvas.tsx` | Two-panel layout for platforms |
| `CanvasDataPanel.tsx` | Left panel — entity data with inline diffs for pending changes, undo buttons for applied changes |
| `CanvasChatPanel.tsx` | Right panel — message list + input |
| `CanvasChatMessage.tsx` | Message bubble + change proposal cards |
| `CanvasChangePreview.tsx` | Inline diff (old struck-through, new highlighted) with Accept/Reject |

### 8. Route + navigation integration

**Update: `src/renderer/App.tsx`** — add canvas routes

**Update: `src/renderer/components/tasks/TaskDetail.tsx`** — add "Edit" button in header

**Update: `src/renderer/components/tasks/PlatformsTabContent.tsx`** — add "Edit" button per platform

### 9. Edit protection

**In Prompt B post-processing** (`src/main/ai/session-ai.ts`):
- Task matching: check `user_verified === true` → skip description update
- Platform merge: check `user_edited === true` → append-only or skip

### 10. Register handlers

**Update: `src/main/index.ts`** — call `registerCanvasIpcHandlers()` during app init

---

## Files Summary

**New files (16):**
- `src/main/canvas/service.ts`, `prompts.ts`, `parser.ts`, `ipc.ts`, `index.ts`
- `src/renderer/stores/canvas-store.ts`
- `src/renderer/hooks/useCanvasStreamListener.ts`
- `src/renderer/components/canvas/CanvasPage.tsx`, `TaskCanvas.tsx`, `PlatformCanvas.tsx`, `CanvasDataPanel.tsx`, `CanvasChatPanel.tsx`, `CanvasChatMessage.tsx`, `CanvasChangePreview.tsx`
- `backend/src/handlers/platforms/update.ts`, `backend/src/handlers/steps/update.ts`

**Modified files (11):**
- `src/main/storage/database.ts` — add update/detail functions + migration
- `src/main/platforms/ipc.ts` — add update + detail channels
- `src/preload/index.ts` + `src/preload/index.d.ts` — add canvas + platform update APIs
- `src/main/index.ts` — register canvas IPC handlers
- `src/renderer/App.tsx` — add canvas routes
- `src/renderer/components/tasks/TaskDetail.tsx` — add Edit button
- `src/renderer/components/tasks/PlatformsTabContent.tsx` — add Edit button
- `src/renderer/stores/platform-store.ts` — add updatePlatform
- `backend/serverless.yml` — add routes
- `prisma/schema.prisma` — add userEdited to Platform
- `docs/SYSTEM-OVERVIEW.md` — document canvas feature

---

## Verification

1. **Unit tests**: Parser (extracts changes from AI response), canvas store (accept/reject/undo state transitions), database functions (updateLocalPlatform, updateLocalStep)
2. **Manual test flow**:
   - Navigate to a task → click Edit → canvas opens with full data displayed
   - Send a message → agent streams response with change proposals
   - Accept a change → field updates in data panel, undo button appears
   - Undo the change → field reverts
   - Reject a change → diff disappears
   - Navigate to a platform → same flow for platform knowledge
3. **Run tests**: `npx vitest run --project main src/main/canvas/` + `npx vitest run --project renderer src/renderer/stores/canvas-store.test.ts`
4. **Edit protection**: Record a new session after editing a task → verify Prompt B does not overwrite the user-edited description
