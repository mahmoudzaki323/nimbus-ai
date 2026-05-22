# Task 13: Documentation & Final Integration

## Order
3

## Dependencies
- All previous tasks (1–12) — this task documents the final state of the system

## Description

Update all documentation to reflect the new architecture. This is the final task — it ensures the system documentation matches the implemented reality.

### File 1: `docs/SYSTEM-OVERVIEW.md` — Full rewrite

Rewrite the system overview to describe the new architecture. This document explains HOW the system works from a user and technical perspective.

**Sections to cover:**

1. **What Nimbus Does** — Background screen recorder that captures workflows for AI agent consumption
2. **Recording Flow** — Start → capture → real-time AI analysis → stop → session organization
3. **AI Processing** — Desktop-side Grok calls, Prompt A (real-time), Prompt B (session end)
4. **Data Model** — Workflows, Captures, Analyses, Tasks, TaskExecutions, Steps, Platforms
5. **Platform Knowledge** — How knowledge accumulates across sessions
6. **Question System** — 4 modes, real-time generation from AI analysis
7. **Cloud Sync** — Desktop uploads to S3/PostgreSQL/OpenSearch (storage only)
8. **MCP API** — 5 tools for AI agent access (search_tasks, get_task, search_platforms, get_platform, ask_user)
9. **Key Numbers** — All thresholds, intervals, costs (from spec Section 18)

**Remove from the document:**
- Any mention of SQS, Lambda workers, OCR, AWS Textract
- Any mention of rule-based task detection or sequence building
- Any mention of cloud-side AI processing
- References to old MCP tools (search_workflows, get_workflow_steps, get_context)
- References to Sequence and SequenceStep models

### File 2: `docs/reasoning-engine/CHANGES.md` — Mark as superseded

Add a note at the top:

```markdown
> **This document has been superseded by [reasoning-refactor-spec.md](./reasoning-refactor-spec.md).**
> The changes described here have been implemented. See the spec for the complete technical specification.
```

### File 3: `CLAUDE.md` — Update relevant sections

Update the following sections in CLAUDE.md to reflect the new architecture:

1. **Architecture Overview** — Update the directory tree to show `src/main/ai/` directory, remove `backend/src/workers/`
2. **Key System Behaviors** section:
   - Update "Capture System" to mention AI analysis pipeline
   - Update "Question System" to describe real-time generation from AI analysis
   - Update "MCP API" to list new 5 tools
   - Add "AI Processing" subsection describing Prompt A/B
3. **Key Data Models** — Update to reflect new models (Workflow, Analysis, Platform, TaskExecution, Step) and removed models (Sequence, SequenceStep)
4. **Database Architecture** — Update local SQLite section to mention workflows/analyses tables
5. **Cloud Architecture** — Remove SQS/Worker Lambda references, note that cloud is storage-only
6. **Key Development Commands** — No changes needed (build/dev commands unchanged)

### File 4: Verify no stale references

Search the codebase for any remaining references to removed concepts:
- `SequenceStep` in any TypeScript types or imports
- `Sequence` model references (outside of deprecated Prisma model)
- `ocrText` field references
- `backend/src/workers/` imports
- `backend/src/lib/sqs.ts` imports
- `backend/src/lib/grok.ts` imports (backend side)
- `search-workflows` or `get-workflow-steps` or `get-context` MCP tool references

Flag any stale references found for cleanup.

## Acceptance Criteria

- [ ] `docs/SYSTEM-OVERVIEW.md` fully rewritten to describe new architecture
- [ ] No mention of SQS, Lambda workers, OCR, Textract in SYSTEM-OVERVIEW.md
- [ ] MCP API section describes all 5 new tools
- [ ] Key Numbers section reflects spec Section 18 (unchanged, new, removed)
- [ ] `docs/reasoning-engine/CHANGES.md` marked as superseded
- [ ] `CLAUDE.md` architecture sections updated
- [ ] Codebase search for stale references completed, findings documented
- [ ] Documentation is accurate to the implemented state

## Technical Notes

- SYSTEM-OVERVIEW.md is referenced in CLAUDE.md as a critical document — it must be kept in sync
- CLAUDE.md says "UPDATE AFTER CHANGES" — this task fulfills that requirement for the entire refactor
- Keep the document style consistent with the existing voice — technical but accessible
- Include the data flow diagrams from the spec (ASCII art)
- The Key Numbers section should be a table format matching the existing style
- Do NOT document implementation details that are better served by code comments — focus on behavioral documentation

## Execution Log

### 1. `docs/SYSTEM-OVERVIEW.md` — Full rewrite (DONE)
Rewrote the entire document to reflect the new architecture:
- Sections covered: What Nimbus Does, Recording Flow, AI Processing (Prompt A/B), Data Model (Workflow, Capture, Analysis, Task, TaskExecution, Step, Platform, Question), Platform Knowledge, Question System, Cloud Sync (storage-only), MCP API (5 tools), First-Time Setup, Main Interface, Recording Engine, Privacy, Local Storage, Cloud Storage, Settings, Authentication, Key Numbers
- Removed all mentions of: SQS, Lambda workers, OCR, Textract, rule-based task detection, sequence building, cloud-side AI processing, old MCP tools (search_workflows, get_workflow_steps, get_context), Sequence/SequenceStep models
- Key Numbers section split into: Capture Engine, AI Processing (new), Storage & Sync, MCP API, Questions, UI
- Added new AI-specific numbers from spec Section 18

### 2. `docs/reasoning-engine/CHANGES.md` — Marked as superseded (DONE)
Added note at top: "This document has been superseded by reasoning-refactor-spec.md."

### 3. `CLAUDE.md` — Updated sections (DONE)
- **Architecture Overview**: Updated directory tree to show `src/main/ai/` directory, `src/main/sync/ai-key-manager.ts`, new MCP tool files. Removed `backend/src/workers/` directory, `backend/src/lib/sqs.ts`, `backend/src/lib/grok.ts`.
- **Cloud Architecture**: Removed SQS/Worker Lambda references, added note that cloud is storage-only.
- **Key System Behaviors**: Updated Storage Flow (removed cloud workers, added AI pipeline), added AI Processing subsection, updated Question System to describe real-time IPC delivery, updated MCP API to list all 5 new tools.
- **Key Data Models**: Updated to reflect new models (Workflow, Analysis, Platform, TaskExecution, Step, TaskPlatform, TaskExecutionPlatform) and removed models (Sequence, SequenceStep).
- **Database Architecture**: Updated local SQLite section to mention workflows/analyses/questions tables. Updated cloud storage to remove OCR/task detection references.

### 4. Stale Reference Search (DONE)
Searched codebase for remaining references to removed concepts:

| Pattern | Status | Location(s) | Assessment |
|---------|--------|-------------|------------|
| `SequenceStep` imports | Found | `src/types/index.ts`, `src/lib/db.ts` (Prisma re-exports) | **Valid** — deprecated model still in Prisma schema |
| `Sequence` model | Found | `src/types/index.ts`, `src/lib/db.ts`, `prisma/seed.ts` | **Valid** — deprecated model still in Prisma schema |
| `ocrText` field | Found | `backend/src/types/api.ts`, `prisma/seed.ts` | **Valid** — field still exists in Capture model |
| `backend/src/workers/` imports | Not found | — | Clean |
| `backend/src/lib/sqs` imports | Not found | — | Clean |
| `backend/src/lib/grok` imports | Not found | — | Clean |
| Old MCP tool names | Found | `packages/mcp-server/` (external pkg), spec/task docs (historical) | **Stale in external package** — `packages/mcp-server/` still uses old tool names (nimbus_search_workflows, etc.) and needs updating separately |
| SQS types | Found | `backend/src/types/api.ts` (CaptureProcessingMessage) | **Legacy** — unused type definitions, can be cleaned up |

**Findings:** No critical stale references in the core codebase. The `packages/mcp-server/` external package still references old MCP tool names and will need updating when the new MCP API is deployed. Legacy type definitions in `backend/src/types/api.ts` can be cleaned up in a future pass.

## Status
- [x] Todo
- [x] In Progress
- [x] Complete
