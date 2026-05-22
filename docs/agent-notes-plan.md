# Agent Notes Feature

## Context

AI agents performing tasks through Nimbus waste significant time on trial-and-error because they can't learn from previous agents' experiences. Example: an agent trying to paste text into NotebookLM cycled through textarea injection, base64 chunks, localhost fetch, and URL import — all failing — before finding `document.execCommand('insertText')` worked. If a previous agent had left a note saying "clipboard API is blocked, use execCommand", that effort would've been saved.

This feature creates a feedback loop: agents and users write notes/learnings to tasks → users can view and curate them in the app → future agents receive those notes when querying the task.

## Design Decisions

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Separate table vs JSON field | Separate `AgentNote` table | Concurrent-safe inserts, individual delete by ID, proper indexing, follows Question model pattern |
| Note scope | Task-level (not execution-level) | Notes are about "how to do this task in general", not one specific recording |
| Who can write | Both agents (via MCP) and users (via app UI) | Users may have tips too. User-created notes use source `"user"` |
| Who can delete | Users only (from desktop app) | Agents are write-only. No MCP delete tool needed |
| Note format | Plain text, single field | Free-form. No structured fields or tags |
| Note limit | 10 per task | Keeps notes high-value. Error returned when limit reached |
| Max content length | 1000 chars | Room for a solid paragraph with context |
| Note expiry | None | Notes persist until manually deleted. Tips like "clipboard API blocked" are timeless |
| Source field | Auto-fill from API key name, agent can override | API key name is the default; agent can pass `source` param to override |
| User note source | `"user"` | All user-created notes show source as `"user"` |
| User note sync | Synced to cloud | User notes are uploaded so agents see them via `nimbus_get_task` too |
| Notes in search results | Only in `nimbus_get_task` | `nimbus_search_tasks` stays lightweight — no note data |
| Notes position in MCP response | Before executions | Agents see tips immediately — that's the whole point |

## Implementation Plan

### 1. Database: New `AgentNote` model

**[prisma/schema.prisma](../prisma/schema.prisma)** — Add new model + relations:

```prisma
model AgentNote {
  id        String   @id @default(uuid()) @db.Uuid
  taskId    String   @map("task_id") @db.Uuid
  userId    String   @map("user_id") @db.Uuid
  content   String   @db.Text           // max 1000 chars, enforced by Zod
  source    String?  @db.VarChar(255)   // e.g. "claude-desktop", "cursor", "user"
  createdAt DateTime @default(now()) @map("created_at") @db.Timestamptz

  task      Task     @relation(fields: [taskId], references: [id], onDelete: Cascade)
  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([taskId, createdAt(sort: Desc)])
  @@index([userId])
  @@map("agent_notes")
}
```

Add `agentNotes AgentNote[]` to `Task` and `User` models. Run `db:generate` + `db:migrate`.

**[src/main/storage/database.ts](../src/main/storage/database.ts)** — Add local SQLite table in `ensurePromptBTables()`:

```sql
CREATE TABLE IF NOT EXISTS agent_notes (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  content TEXT NOT NULL,
  source TEXT,
  created_at INTEGER NOT NULL DEFAULT (strftime('%s','now') * 1000),
  sync_status TEXT NOT NULL DEFAULT 'pending',
  FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
);
```

Add helpers: `deleteLocalAgentNote(noteId)`, `upsertLocalAgentNote(note)`, `createLocalAgentNote(taskId, content)` (for user-created notes with source `"user"`).

### 2. Backend: New MCP tool `nimbus_add_task_note`

**[backend/src/types/mcp.ts](../backend/src/types/mcp.ts)** — Add:
- `addTaskNoteInputSchema` (Zod: `task_id` uuid, `content` 1-1000 chars, `source` optional 255 chars — described as "a gotcha, workaround, or non-obvious tip")
- `AddTaskNoteOutput` type (`{ note_id, status: 'created' }`)
- Update `GetTaskOutput` to include `agent_notes` array
- Add tool to `MCP_TOOLS` manifest array

**NEW: [backend/src/handlers/mcp/add-task-note.ts](../backend/src/handlers/mcp/add-task-note.ts)** — Handler following existing pattern:
1. Rate limit (API key hash or userId)
2. Zod validate input
3. Verify task exists and belongs to user
4. Enforce 10-note limit per task (return error `NOTE_LIMIT_REACHED` if at 10)
5. **Source resolution**: If agent passes `source`, use it. Otherwise, look up the API key's name/label from the database and use that as source
6. Create `AgentNote` record
7. Track MCP usage
8. Audit log (action: `create`, resourceType: `agent_note`)
9. Return `{ note_id, status: 'created' }`

**Tool descriptions (exact wording):**

`nimbus_get_task` (updated):
```
Get the full playbook for a task. Returns everything needed to replicate
or understand it: description, platform-specific knowledge (how to navigate
each app), agent notes (tips from previous agents about gotchas and
workarounds), and recent executions with step-by-step screenshots showing
exactly how the user performed it. Includes 2 recent executions by default
— set include_executions (1-5) to control how many.
```

`nimbus_add_task_note` (new):
```
Leave a note on a task for future agents. Only use this when you hit
something unexpected — a workaround, a gotcha, a broken approach, or
something non-obvious that would save the next agent time. Do NOT leave
notes for straightforward tasks that went smoothly. Future agents see
these notes via nimbus_get_task. Example: "Clipboard API is blocked in
NotebookLM — use document.execCommand('insertText') instead."
```

**[backend/src/handlers/mcp/index.ts](../backend/src/handlers/mcp/index.ts)** — Export new handler.

**[backend/serverless.yml](../backend/serverless.yml)** — Add `mcpAddTaskNote` Lambda function at `/mcp/v1/tools/nimbus_add_task_note`.

### 3. Backend: Modify `nimbus_get_task` to include notes

**[backend/src/handlers/mcp/get-task.ts](../backend/src/handlers/mcp/get-task.ts)** — Add `agentNotes` to Prisma include (ordered by `createdAt desc`, take 10), map to response as `agent_notes` array.

Update `nimbus_get_task` description in the tool manifest to mention agent notes exist (but NOT nudge agents to leave them).

### 4. Backend: Note deletion endpoint

**NEW: [backend/src/handlers/tasks/delete-note.ts](../backend/src/handlers/tasks/delete-note.ts)** — `DELETE /tasks/{taskId}/notes/{noteId}` with ownership validation.

**[backend/serverless.yml](../backend/serverless.yml)** — Add route.

### 5. Backend: Note creation endpoint (for user-created notes synced from desktop)

**NEW: [backend/src/handlers/tasks/create-note.ts](../backend/src/handlers/tasks/create-note.ts)** — `POST /tasks/{taskId}/notes` with JWT auth. Accepts `{ content }`, sets source to `"user"`. Enforces same 10-note limit. Used by the desktop sync to push user-created notes to cloud.

**[backend/serverless.yml](../backend/serverless.yml)** — Add route.

### 6. MCP Server Package

**[packages/mcp-server/src/types.ts](../packages/mcp-server/src/types.ts)** — Add `AddTaskNoteInput`, `AddTaskNoteOutput`, update `GetTaskOutput`.

**[packages/mcp-server/src/api-client.ts](../packages/mcp-server/src/api-client.ts)** — Add `addTaskNote()` method.

**[packages/mcp-server/src/index.ts](../packages/mcp-server/src/index.ts)** — Add tool definition, Zod schema, handler function, switch case. In `handleGetTask`, render agent notes section **before** executions so agents see tips immediately.

### 7. Desktop IPC + Preload

**[src/preload/index.d.ts](../src/preload/index.d.ts)** — Update `TaskDetailData` to include `agent_notes` array. Add `deleteAgentNote` and `addAgentNote` to API interface.

**[src/preload/index.ts](../src/preload/index.ts)** — Bridge `deleteAgentNote` and `addAgentNote` IPC calls.

**Task IPC handlers** — Handle:
- `tasks:delete-agent-note` → delete locally + call backend DELETE endpoint
- `tasks:add-agent-note` → create locally with source `"user"` + sync to cloud via backend POST endpoint

### 8. Frontend UI

**[src/renderer/stores/task-store.ts](../src/renderer/stores/task-store.ts)** — Add `deleteAgentNote(taskId, noteId)` and `addAgentNote(taskId, content)` actions.

**[src/renderer/components/tasks/TaskDetail.tsx](../src/renderer/components/tasks/TaskDetail.tsx)** — Add `AgentNotesSection` between the meta row and executions section:
- **Always visible** (even when empty — shows "Add note" input)
- Each note shows: content, source badge (e.g. "claude-desktop", "user"), relative timestamp, delete button with confirmation
- "Add note" input: simple text field + Add button at the bottom of the section
- Uses `MessageSquare` icon from lucide-react

### 9. Documentation

**[docs/SYSTEM-OVERVIEW.md](SYSTEM-OVERVIEW.md)** — Add Agent Notes section describing the feedback loop.

## Verification

1. **Schema**: `npm run db:generate && npm run db:migrate` succeeds
2. **Backend tests**: Run existing `get-task.test.ts` + new `add-task-note.test.ts`
3. **MCP server**: `cd packages/mcp-server && npm run build && npm run typecheck`
4. **Desktop**: `npm run typecheck` passes
5. **Manual tests**:
   - Agent flow: Use MCP tool to add a note → verify it appears in `nimbus_get_task` response → verify it shows in TaskDetail UI with correct source badge
   - User flow: Add a note from TaskDetail UI → verify it shows with "user" source badge → verify it syncs to cloud → verify agents see it via MCP
   - Deletion: Delete a note from the UI → verify it's gone locally and in cloud
   - Limit: Add 10 notes → verify 11th is rejected with clear error
