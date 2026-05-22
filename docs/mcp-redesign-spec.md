# MCP Redesign Tech Spec

Source of truth: [docs/mcp-tool-descriptions.md](mcp-tool-descriptions.md)

---

## What's changing

The doc defines 8 tools. The current code has 9. We're removing `nimbus_get_platform`, renaming `nimbus_get_workflow_steps` to `nimbus_get_workflow`, changing its response shape, updating all tool descriptions, adding server-level instructions, changing defaults, and slimming down `nimbus_search_tasks` output.

---

## Changes by file

### 1. `packages/mcp-server/src/index.ts`

**Add server-level instructions**

The MCP `Server` constructor needs an `instructions` field in the server info so the agent gets context during `initialize`. Currently the server is created with just `name` and `version`.

```typescript
// CURRENT (line 678)
const server = new Server(
  { name: SERVER_NAME, version: SERVER_VERSION },
  { capabilities: { tools: {} } }
)

// NEW — add instructions
const server = new Server(
  { name: SERVER_NAME, version: SERVER_VERSION },
  {
    capabilities: { tools: {} },
    instructions: `Nimbus is the user's task memory...` // full text from doc lines 76-84
  }
)
```

If the low-level `Server` class doesn't support `instructions` in the options, we need to set it via a custom `initialize` request handler that returns the instructions field.

**Remove `nimbus_get_platform` tool**

- Delete the tool definition from the `TOOLS` array (lines 179-197)
- Delete `getPlatformSchema` Zod schema (lines 66-69)
- Delete `handleGetPlatform` handler function (lines 487-521)
- Remove the `case 'nimbus_get_platform'` from the switch statement (lines 709-710)

**Rename `nimbus_get_workflow_steps` → `nimbus_get_workflow`**

- Rename tool in `TOOLS` array: `name: 'nimbus_get_workflow'`
- Rename Zod schema: `getWorkflowStepsSchema` → `getWorkflowSchema`
- Rename handler: `handleGetWorkflowSteps` → `handleGetWorkflow`
- Update switch case: `case 'nimbus_get_workflow'`
- Remove `include_screenshots` and `include_reasoning` parameters from schema and JSON Schema (these were for step-level detail — the new tool is high-level)

**Change `nimbus_get_workflow` response formatting**

Current handler returns task_executions with nested steps and screenshots. New handler should return tasks only (high-level). Change the response formatter to output:
- Workflow header (name, status, captures, analyses, dates)
- List of tasks with: task name, task ID (the `task.id`, not the execution ID), task description
- Footer: "Use nimbus_get_task with a task ID to get the full step-by-step playbook with screenshots."

**Update all tool descriptions**

Replace every `description` string in the `TOOLS` array with the text from the doc:

| Tool | New description |
|------|----------------|
| `nimbus_search_tasks` | "Search how the user does something..." (doc line 92) |
| `nimbus_get_task` | "Get the full playbook for a task..." (doc line 118) |
| `nimbus_search_workflows` | "Search the user's recording sessions..." (doc line 162) |
| `nimbus_get_workflow` | "Get a high-level overview of a recording session..." (doc line 192) |
| `nimbus_search_platforms` | "Look up an app or website the user works with..." (doc line 227) |
| `nimbus_search_analyses` | "Search the raw AI observations from recording sessions..." (doc line 255) |
| `nimbus_ask_user` | "Ask the user a question when Nimbus data alone isn't enough..." (doc line 275) |
| `nimbus_get_question_status` | "Poll for the user's answer to a question..." (doc line 300) |

**Change `nimbus_get_task` default**

```typescript
// CURRENT
include_executions: z.number().int().min(0).max(5).optional().default(0)

// NEW
include_executions: z.number().int().min(1).max(5).optional().default(2)
```

Also update the JSON Schema description for `include_executions`:
```
"Number of recent executions to include (1-5, default 2). Each execution includes steps with screenshot URLs."
```

**Slim down `nimbus_search_tasks` response**

Current `handleSearchTasks` formats each task with confidence %, occurrence count, last performed date. The spec only shows name, description, platforms. Remove confidence/occurrence/last_performed from the formatted output (they still exist in the API response — just don't surface them in the text).

**Enrich `nimbus_search_platforms` response**

Current `handleSearchPlatforms` returns a compact format. The spec wants full detail per platform: identifiers (domains/bundleIds), first_seen, last_seen, full knowledge text, and tasks with IDs. This requires the backend to return more fields (see backend changes below), and the formatter to output the richer format.

---

### 2. `packages/mcp-server/src/api-client.ts`

**Remove `getPlatform` method**

Delete the `getPlatform(input)` method since the tool is being removed.

**Rename `getWorkflowSteps` → `getWorkflow`**

The method still calls the same backend endpoint (see backend section — the endpoint path changes too).

---

### 3. `packages/mcp-server/src/types.ts`

**Remove `GetPlatformInput` and `GetPlatformOutput` interfaces**

**Rename `GetWorkflowStepsInput` → `GetWorkflowInput`** — remove `include_screenshots` and `include_reasoning` fields.

**Rename `GetWorkflowStepsOutput` → `GetWorkflowOutput`**

**Update `SearchPlatformsOutput`** — add `identifiers`, `first_seen` fields to `PlatformResult` so the MCP server can format the full response.

---

### 4. `backend/src/handlers/mcp/get-platform.ts`

**Delete this file.** The tool no longer exists.

---

### 5. `backend/src/handlers/mcp/get-workflow-steps.ts`

**Rename to `get-workflow.ts`.**

**Simplify the Prisma query.** Current query joins through to steps and captures (for screenshots). The new tool only needs:
- Workflow metadata (name, status, dates, counts)
- Task executions with just the task info (task.id, task.name, task.description)

No need to fetch steps or captures.

```typescript
// NEW query shape
prisma.workflow.findUnique({
  where: { id: workflow_id },
  include: {
    taskExecutions: {
      orderBy: { startPosition: 'asc' },
      include: {
        task: { select: { id: true, name: true, description: true } },
      },
    },
  },
})
```

**Simplify the response.** Return `tasks` (deduplicated by task ID) instead of `task_executions` with nested steps. The response should list each unique task with its ID and description — if the same task was executed multiple times in the session, it appears once.

---

### 6. `backend/src/handlers/mcp/search-platforms.ts`

**Enrich the Prisma query.** Currently selects `id, name, type, knowledge, workflowCount, lastSeen` and related tasks. Add: `identifiers, firstSeen` to the select.

**Update the response format.** Add `identifiers` (bundleIds/domains) and `first_seen` to each platform in the response.

---

### 7. `backend/src/handlers/mcp/search-tasks.ts`

No changes needed. The backend still returns all fields (confidence, occurrence_count, etc). The slimming happens in the MCP server formatter only.

---

### 8. `backend/src/types/mcp.ts`

**Remove `GetPlatformOutput` and `getPlatformInputSchema`.**

**Rename `GetWorkflowStepsOutput` → `GetWorkflowOutput`.** Simplify the type — `task_executions` becomes `tasks` with just `{ id, name, description }`. Remove `steps`, `start_position`, `end_position`, `started_at`, `ended_at`, `context` from the output type.

**Rename `getWorkflowStepsInputSchema` → `getWorkflowInputSchema`.** Remove `include_screenshots` and `include_reasoning` fields.

**Update `SearchPlatformsOutput`.** Add `identifiers: { bundleIds?: string[]; domains?: string[] }` and `first_seen: string` to each platform result.

**Update `getTaskInputSchema`.** Change default of `include_executions` from 0 to 2, min from 0 to 1.

**Remove `nimbus_get_platform` from the `MCP_TOOLS` manifest array.**

**Rename `nimbus_get_workflow_steps` to `nimbus_get_workflow` in the `MCP_TOOLS` manifest array**, and update its description and input schema.

---

### 9. `backend/src/handlers/mcp/index.ts`

**Remove** the `getPlatformHandler` export.

**Rename** `getWorkflowStepsHandler` export to `getWorkflowHandler`, pointing to `./get-workflow.js`.

---

### 10. `backend/serverless.yml`

**Remove the `getPlatformFunction`** entry and its httpApi event.

**Rename `getWorkflowStepsFunction` → `getWorkflowFunction`**:
- Handler: `dist/handlers/mcp/get-workflow.handler`
- Path: `/mcp/v1/tools/nimbus_get_workflow`

---

### 11. Test files

**Delete** `backend/src/handlers/mcp/get-platform.test.ts` (if it exists).

**Rename** `backend/src/handlers/mcp/get-workflow-steps.test.ts` → `get-workflow.test.ts` and update the test cases to match the new simplified response.

**Update** `backend/src/handlers/mcp/tools.test.ts` — remove `nimbus_get_platform` from expected tool list, rename `nimbus_get_workflow_steps` to `nimbus_get_workflow`.

---

## Summary of tool changes

| Current tool | Action | New tool |
|-------------|--------|----------|
| `nimbus_search_tasks` | Update description, slim response format | `nimbus_search_tasks` |
| `nimbus_get_task` | Update description, change default to 2 executions | `nimbus_get_task` |
| `nimbus_search_workflows` | Update description | `nimbus_search_workflows` |
| `nimbus_get_workflow_steps` | Rename, simplify to high-level task list | `nimbus_get_workflow` |
| `nimbus_search_platforms` | Update description, enrich response with full details | `nimbus_search_platforms` |
| `nimbus_get_platform` | **Delete** | — |
| `nimbus_search_analyses` | Update description | `nimbus_search_analyses` |
| `nimbus_ask_user` | Update description | `nimbus_ask_user` |
| `nimbus_get_question_status` | Update description | `nimbus_get_question_status` |

---

## Verification

1. `cd packages/mcp-server && npm run typecheck` — no type errors
2. `cd backend && npm run typecheck` — no type errors
3. `cd backend && npm run test` — all tests pass
4. `npm run typecheck` (root) — no type errors
5. Deploy to dev: `cd backend && npm run deploy:dev`
6. Test with MCP client:
   - Call `nimbus_search_tasks` → confirm no confidence/occurrence in text output
   - Call `nimbus_get_task` with no `include_executions` → confirm 2 executions returned
   - Call `nimbus_get_workflow` → confirm returns task list (no steps/screenshots)
   - Call `nimbus_search_platforms` → confirm returns full knowledge, identifiers, tasks with IDs
   - Confirm `nimbus_get_platform` returns "Unknown tool" error
   - Confirm server instructions appear during initialize
