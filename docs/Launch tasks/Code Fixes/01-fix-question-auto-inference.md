# Order: 1
# Depends on: None
# Parallel group: All other Order 1 code fixes
# COMPLETED

## Summary
Re-run Prompt B once all questions from a session are resolved (answered by user, expired, or dismissed), so the final task/step/platform output reflects the complete Q&A context.

## Why This Matters
Currently, Prompt B runs immediately when a recording session ends. At that point, questions generated during Prompt A are often still pending — the user hasn't answered them yet. Prompt B receives only the answers collected *during* the recording, which is usually zero or very few.

The deeper problem: answering a question after the session ends does nothing useful. The `questions:answer` IPC handler pushes the answer into `pendingAnsweredQuestions` on the SessionAI service, but that array is only consumed by the *next* Prompt A call — which never comes because the session is over. The answer updates the SQLite record to `status: 'answered'` but never feeds back into the AI pipeline. It's a dead end.

Meanwhile, questions that expire after 24h are simply marked `expired` with a TODO comment and discarded entirely.

The fix: track when ALL questions from a completed session are resolved, and re-run Prompt B with whatever user-provided answers exist. This produces significantly better task understanding.

## Implementation Status: COMPLETE

### What was implemented (simplified scope — no auto-inference)

Auto-inference was explicitly excluded because AI guesses for expired questions would be unreliable. Instead, the system simply waits for all questions to be resolved (answered, expired, or dismissed) and re-runs Prompt B with only the user-provided answers.

### Files Changed

#### 1. `src/main/storage/types.ts` — Added `prompt_b_rerun` flag
- Added `prompt_b_rerun: number` (SQLite boolean 0/1) to `LocalWorkflow` interface
- Added `prompt_b_rerun?: number` to `WorkflowUpdate` interface

#### 2. `src/main/storage/database.ts` — DB schema + migration
- Added `prompt_b_rerun INTEGER NOT NULL DEFAULT 0` to workflows CREATE TABLE
- Added migration to add column if missing on existing databases
- Added `prompt_b_rerun` handling in `updateWorkflow` function

#### 3. `src/main/ai/session-ai.ts` — `rerunPromptBForWorkflow` method
- New public method on `SessionAIService` that reconstructs session state from the database (since in-memory state is gone after session completion)
- Loads analyses, captures, and workflow metadata from SQLite
- Builds Prompt B with answered questions included
- Calls the AI provider via p-limit for concurrency safety
- Calls `processPromptBResults` to update existing tasks/steps/platforms (no duplicates)
- Updates workflow summary and sets `prompt_b_rerun: 1`
- Sends `session:prompt-b-rerun` IPC event to renderer

#### 4. `src/main/ai/session-ai-orchestrator.ts` — `rerunPromptB` method
- New public method that delegates to `SessionAIService.rerunPromptBForWorkflow`

#### 5. `src/main/questions/service.ts` — `checkAndRerunPromptB` function
- Exported async function that checks if all questions for a workflow are resolved
- Guards: no pending questions remain, workflow is completed, `prompt_b_rerun` is 0, workflow is within 7-day window
- Gathers answered questions (status === 'answered') and formats as `AnsweredQuestion[]`
- Calls orchestrator's `rerunPromptB`
- Called by `expireOldQuestions` after expiring questions (collects affected workflow IDs)

#### 6. `src/main/ipc-handlers.ts` — Trigger on answer/dismiss
- `questions:answer` handler: after answering, fire-and-forget call to `checkAndRerunPromptB`
- `questions:dismiss` handler: after dismissing, fire-and-forget call to `checkAndRerunPromptB`

### Design Decisions
- **No auto-inference**: Expired questions are left as `expired`. Only user-provided answers feed into the re-run.
- **No UI changes**: No new statuses, badges, or components needed.
- **7-day cap**: Workflows older than 7 days are not eligible for re-run (not worth the API cost).
- **Single re-run**: `prompt_b_rerun` flag prevents infinite loops. Each workflow gets at most one re-run.
- **Fire-and-forget**: The re-run is triggered asynchronously and errors are logged but don't block the user's action.
- **Existing matching**: `processPromptBResults` uses name matching (exact → fuzzy) to UPDATE existing task/step/platform records, not create duplicates.

## Verification
- Record a short session that generates 1-2 questions
- Stop the session (Prompt B runs with no answers, producing initial output)
- Answer the question(s) from the UI after the session ends
- Verify `checkAndRerunPromptB` triggers once the last question is answered
- Verify Prompt B re-runs with the answers included and task output improves
- Verify `prompt_b_rerun` flag is set, preventing further re-runs
- Test the expiry path: let a question expire, verify it triggers the re-run check
- Verify that if ALL questions are dismissed (no actual answers), no re-run occurs
- Verify that a session with no questions at all is unaffected
- Verify the re-run correctly updates existing task/step/platform records (not duplicates)
- Verify the 7-day window cap prevents re-processing stale sessions

## Estimated Effort
~1 day (implemented in simplified form without auto-inference)
