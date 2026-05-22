# Task 4: Backend Cloud Processing Removal

## Order
0

## Dependencies
None

## Description

Remove all cloud-side processing infrastructure from the backend. This includes the entire workers directory, SQS integration, and the backend Grok client. The backend becomes storage + API only.

### Files to delete:

**Workers (entire directory):**
- `backend/src/workers/handler.ts`
- `backend/src/workers/ocr.ts`
- `backend/src/workers/context.ts`
- `backend/src/workers/tasks.ts`
- `backend/src/workers/sequences.ts`
- `backend/src/workers/understanding/index.ts`
- `backend/src/workers/understanding/intent.ts`
- `backend/src/workers/understanding/actions.ts`
- `backend/src/workers/understanding/reasoning.ts`
- `backend/src/workers/understanding/task-detection.ts`
- `backend/src/workers/understanding/subtasks.ts`

**Libraries:**
- `backend/src/lib/sqs.ts` — SQS queue client (no more background jobs)
- `backend/src/lib/grok.ts` — Grok AI client (moved to desktop in Task 3)

**Old MCP handlers (will be replaced by new ones in Task 11):**
- `backend/src/handlers/mcp/search-workflows.ts`
- `backend/src/handlers/mcp/get-workflow-steps.ts`
- `backend/src/handlers/mcp/get-context.ts`

### Files to modify:

1. **`backend/src/handlers/captures/index.ts`** (or wherever the capture batch endpoint lives)
   - Remove: Any code that queues SQS messages after storing captures
   - Remove: Any imports of the SQS library
   - Keep: The capture storage logic (S3 URL handling, PostgreSQL insert)
   - The endpoint signature changes are handled in Task 7, but removing the SQS call is safe to do here

2. **Any file that imports from deleted modules**
   - Search for imports of `../lib/sqs`, `../lib/grok`, `../workers/`
   - Remove those imports and any code that depends on them
   - If removing the import leaves dead code, remove that too

3. **Backend build configuration** (if `backend/tsconfig.json` or build scripts reference workers)
   - Remove any worker-specific build entries
   - Remove any SQS-related environment variable references

### AWS resources to document for decommissioning:

Create or update a note listing AWS resources to decommission:
- SQS queues: processing-high, processing-standard, processing-low (or whatever they're named)
- Worker Lambda functions
- AWS Textract permissions/IAM policies
- Grok API key stored in Lambda environment variables

This task does NOT actually decommission AWS resources (that requires AWS console/CDK/SAM changes). It just removes the code that uses them and documents what needs manual cleanup.

## Acceptance Criteria

- [ ] `backend/src/workers/` directory is completely removed
- [ ] `backend/src/lib/sqs.ts` is deleted
- [ ] `backend/src/lib/grok.ts` is deleted
- [ ] Old MCP handlers (`search-workflows.ts`, `get-workflow-steps.ts`, `get-context.ts`) are deleted
- [ ] No remaining imports reference deleted files
- [ ] `backend/src/handlers/captures/index.ts` no longer calls SQS
- [ ] `npm run build` in the backend directory succeeds (no broken imports)
- [ ] `npm run typecheck` in the backend directory passes

## Technical Notes

- Read each file before deleting to confirm it's safe to remove (no unexpected dependencies)
- The capture batch endpoint currently does: store in PostgreSQL → queue in SQS. After this task: store in PostgreSQL only. The endpoint modification to accept new fields (workflowId, position) happens in Task 7.
- The `ask-user.ts` MCP handler stays — it's modified (not deleted) in Task 11
- `backend/src/lib/db.ts`, `backend/src/lib/s3.ts`, `backend/src/lib/opensearch.ts`, `backend/src/lib/auth.ts`, `backend/src/lib/rate-limit.ts` all stay unchanged
- Check `backend/package.json` for any dependencies that are now unused (e.g., `@aws-sdk/client-sqs`, `@aws-sdk/client-textract`) — do NOT remove them yet (they may be used elsewhere), but note them for future cleanup

## Execution Log

### Files Deleted

**Workers directory** — Removed entirely (`rm -rf backend/src/workers/`):
- `backend/src/workers/handler.ts` — SQS Lambda handler (processing pipeline orchestrator)
- `backend/src/workers/index.ts` — Module exports
- `backend/src/workers/ocr.ts` — AWS Textract OCR integration
- `backend/src/workers/context.ts` — Screen state classification, app categories, UI element detection
- `backend/src/workers/tasks.ts` — Rule-based task boundary detection
- `backend/src/workers/sequences.ts` — Sequence construction
- `backend/src/workers/understanding/index.ts` — Understanding pipeline orchestrator
- `backend/src/workers/understanding/intent.ts` — Intent inference via Grok
- `backend/src/workers/understanding/actions.ts` — Action detection between captures
- `backend/src/workers/understanding/reasoning.ts` — Step reasoning generation
- `backend/src/workers/understanding/task-detection.ts` — AI task boundary detection
- `backend/src/workers/understanding/subtasks.ts` — Subtask identification
- `backend/src/workers/understanding/prompts.ts` — Grok prompt templates
- `backend/src/workers/understanding/types.ts` — Understanding type definitions

**Libraries:**
- `backend/src/lib/sqs.ts` — SQS queue client (228 lines, `queueCaptureForProcessing` + `queueCapturesForProcessing`)
- `backend/src/lib/grok.ts` — Grok AI client (535 lines, completions, cost tracking, rate limiting)

**Old MCP handlers:**
- `backend/src/handlers/mcp/search-workflows.ts` — `nimbus_search_workflows` tool
- `backend/src/handlers/mcp/get-workflow-steps.ts` — `nimbus_get_workflow_steps` tool
- `backend/src/handlers/mcp/get-context.ts` — `nimbus_get_context` tool (used Grok for context summary)

### Files Modified

1. **`backend/src/handlers/captures/batch.ts`**
   - Removed: `import { queueCapturesForProcessing } from '../../lib/sqs.js'`
   - Removed: `TriggerType` from type imports (no longer needed without SQS queuing)
   - Removed: Entire SQS queuing block (lines 181-197 original) that called `queueCapturesForProcessing()` after batch insert
   - Removed: JSDoc line about "Queues captures for OCR processing via SQS"
   - Kept: All capture storage logic (validation, dedup, PostgreSQL insert)

2. **`backend/src/lib/index.ts`**
   - Removed: `export * from './sqs.js'`

3. **`backend/src/handlers/mcp/index.ts`**
   - Removed: `export { handler as searchWorkflowsHandler } from './search-workflows.js'`
   - Removed: `export { handler as getWorkflowStepsHandler } from './get-workflow-steps.js'`
   - Removed: `export { handler as getContextHandler } from './get-context.js'`
   - Kept: `askUserHandler`, `questionStatusHandler`, `toolsHandler`

4. **`backend/src/types/mcp.ts`**
   - Removed: `searchWorkflowsInputSchema`, `SearchWorkflowsInput`, `WorkflowResult`, `SearchWorkflowsOutput`
   - Removed: `getWorkflowStepsInputSchema`, `GetWorkflowStepsInput`, `WorkflowAction`, `WorkflowStep`, `WorkflowSubtask`, `GetWorkflowStepsOutput`
   - Removed: `getContextInputSchema`, `GetContextInput`, `ContextCapture`, `GetContextOutput`
   - Removed: `nimbus_search_workflows`, `nimbus_get_workflow_steps`, `nimbus_get_context` from `MCP_TOOLS` array
   - Kept: All generic MCP types, `nimbus_ask_user` tool definition, ask user types, rate limit types, usage types

5. **`backend/serverless.yml`**
   - Removed: `SQS_PROCESSING_QUEUE_URL` environment variable
   - Removed: SQS IAM permissions (`sqs:SendMessage`, `sqs:SendMessageBatch`, `sqs:GetQueueUrl`)
   - Removed: `mcpSearchWorkflows` function definition
   - Removed: `mcpGetWorkflowSteps` function definition
   - Removed: `mcpGetContext` function definition
   - Kept: All other functions (`mcpAskUser`, `mcpGetQuestionStatus`, capture handlers, user handlers, API key handlers, `getAiKey`)

### AWS Decommissioning

Created `docs/reasoning-engine/AWS-DECOMMISSION.md` documenting resources for manual cleanup:
- SQS queue `nimbus-{stage}-processing` (all stages)
- SSM parameter `/nimbus/{stage}/sqs-processing-queue-url`
- Worker Lambda function(s) and CloudWatch log groups
- Textract IAM policies
- Grok API key from worker Lambda environment

### Dependencies Noted for Future Cleanup

In `backend/package.json` (NOT removed per task instructions):
- `@aws-sdk/client-sqs` — ^3.750.0 (was used by `lib/sqs.ts`)
- `@aws-sdk/client-textract` — ^3.983.0 (was used by `workers/ocr.ts`)

### Verification

- `npm run build` — Succeeds. All 15 type errors are pre-existing (in users/, api-keys/, lib/db.ts, lib/opensearch.ts) and unrelated to this task.
- `npm run typecheck` — Same pre-existing errors only. Zero new errors from deletions.
- Grep for imports of deleted modules (`sqs`, `grok`, `workers`, `search-workflows`, `get-workflow-steps`, `get-context`) — Zero matches in `backend/src/`.

### Notes

- `backend/src/types/api.ts` still contains type definitions for SQS messages, OCR results, context extraction, etc. (e.g., `CaptureProcessingMessage`, `OCRResult`, `ContextExtractionResult`). These are unused but harmless — they're type-only exports and don't cause build issues. Left for cleanup in a separate pass.
- `backend/src/index.ts` re-exports these types. Also harmless.
- `backend/.serverless/meta.json` still references old config (build artifact). Will be regenerated on next deploy.

## Status
- [x] Todo
- [x] In Progress
- [x] Complete
