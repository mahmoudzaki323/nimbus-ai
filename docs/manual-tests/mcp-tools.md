# MCP Tools — Manual Tests

> When to use: After changes to `backend/src/handlers/mcp/`, `backend/src/lib/search.ts`,
> `backend/src/lib/vector-search.ts`, `backend/src/lib/embeddings.ts`,
> `packages/mcp-server/`, or `backend/src/lib/mcp-tools-logic.ts`.

## Prerequisites

Before running these tests, you need:
1. A Nimbus account with at least 2–3 recorded workflows and identified tasks.
2. A valid API key generated from Settings > Integrations.
3. The MCP server configured in Claude Desktop, or direct API access via curl.

## nimbus_search_tasks

- [ ] **Search for a task by name** — Call with a query matching a known task name. Verify the task appears with name, description, and occurrence count.
- [ ] **Search with a vague/semantic query** — Use natural language (e.g., "how do I submit expenses"). Verify semantic search returns relevant results.
- [ ] **Search with a platform filter** — Add a platform_filter parameter. Verify results are scoped to tasks on that platform.

## nimbus_get_task

- [ ] **Get a task by ID** — Call with a valid task_id. Verify the response includes task name, description, platforms, and up to 2 executions with steps and screenshots.
- [ ] **Request more executions** — Set `include_executions` to 5. Verify up to 5 executions are returned.
- [ ] **Get a task with an invalid ID** — Pass a non-existent UUID. Verify a clear error is returned.

## nimbus_search_workflows

- [ ] **Search for a workflow by name or content** — Verify matching workflows are returned with summary, start time, and task count.
- [ ] **Filter workflows by date range** — Use `after` and/or `before` parameters. Verify only workflows within that range are returned.

## nimbus_get_workflow

- [ ] **Get a workflow by ID** — Call with a valid workflow ID. Verify it returns the workflow summary and a deduplicated task list.

## nimbus_search_platforms

- [ ] **Search for a platform by name** — Call with a query like "Chrome" or "Slack". Verify the platform is returned with identifiers, knowledge, and up to 5 related tasks.
- [ ] **Search with a semantic query** — Use a query like "spreadsheet app" and verify relevant platforms are returned.

## nimbus_ask_user / nimbus_get_question_status

- [ ] **Submit a question to the user** — Call `nimbus_ask_user` with a question. Verify it appears in the Nimbus app's Questions page.
- [ ] **Poll for the answer** — Call `nimbus_get_question_status` with the question ID. Before answering, verify status is "pending". Answer in the app, then call again and verify status is "answered" with the answer text.

## Auth & Rate Limiting

- [ ] **Call any tool with an invalid API key** — Verify a 401 error is returned.
- [ ] **Call any tool with a revoked API key** — Verify a 401 error is returned.
- [ ] **Make many rapid requests** — Verify rate limiting returns 429 after exceeding the limit.
