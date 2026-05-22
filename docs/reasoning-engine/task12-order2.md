# Task 12: Frontend Changes (Stores & UI Components)

## Order
2

## Dependencies
- Task 6 (Session Manager & IPC Channels) — needs IPC channel definitions and TypeScript types

## Description

Update the renderer-side stores and UI components to work with the new data model. This covers Zustand stores, timeline view, tasks view, recording status display, and questions integration.

### New store: `src/renderer/stores/workflow-store.ts`

Replaces parts of `task-sessions-store.ts`.

```typescript
interface WorkflowStore {
  // State
  activeWorkflow: {
    id: string;
    status: 'recording' | 'processing' | 'completed' | 'error';
    captureCount: number;
    analysisCount: number;
    aiStatus: 'idle' | 'analyzing' | 'processing_session';
  } | null;
  recentWorkflows: WorkflowSummary[];
  isLoading: boolean;

  // Actions
  startWorkflow: () => Promise<void>;    // calls window.electron.session.start()
  stopWorkflow: () => Promise<void>;     // calls window.electron.session.stop()
  fetchRecentWorkflows: () => Promise<void>;

  // Event handlers (called from IPC listeners)
  handleSessionStarted: (workflowId: string) => void;
  handleSessionProcessing: () => void;
  handleSessionCompleted: (summary: SessionSummary) => void;
  handleSessionError: (error: string) => void;
  handleNewAnalysis: (analysis: AnalysisRecord) => void;
  handleAiStatusChange: (status: string) => void;
}
```

**IPC listener setup:** On store initialization, register listeners:
```typescript
window.electron.session.onStarted(handleSessionStarted);
window.electron.session.onProcessing(handleSessionProcessing);
window.electron.session.onCompleted(handleSessionCompleted);
window.electron.session.onError(handleSessionError);
window.electron.ai.onNewAnalysis(handleNewAnalysis);
window.electron.ai.onStatusChange(handleAiStatusChange);
```

### Modified store: `src/renderer/stores/task-store.ts`

Adapt to the new Task model:
- Tasks now have `description` (single free-form field) instead of `intent`, `prerequisites`, `outcomes` (JSONB)
- Tasks have `platforms[]` (array of platform names)
- Tasks have `occurrenceCount`, `confidence`, `firstSeenAt`, `lastSeenAt`
- Remove: Any references to `Sequence`, `SequenceStep`
- Add: Ability to fetch `TaskExecution` history for a task (with steps)

### Modified store: `src/renderer/stores/questions-store.ts`

- Remove: Cloud polling interval (30-second `setInterval` that called `getPendingQuestions`)
- Remove: `getPending`, `getStats`, `getPendingCount`, `createMock` actions
- Add: IPC event listener for `questions:onNewQuestion`
- Questions now linked to workflows (not captures), but the store mostly just shows question text + suggested answers — minimal UI change

### Modified store: `src/renderer/stores/captures-store.ts`

- Captures now belong to workflows (have `workflowId`, `position`)
- Remove references to `ocrText`, `uiElements`, `screenState`, `appCategory`
- Add ability to fetch captures scoped by workflowId

### Remove: `src/renderer/stores/task-sessions-store.ts`

This store is replaced by `workflow-store.ts`. Remove the file and update any imports.

### UI Component Changes:

#### Recording Status (sidebar + floating panel)

Update the recording status display to show:
- Recording active/paused (existing)
- Capture count (existing)
- **Analysis count** (new — how many AI analyses completed)
- **AI status indicator** (new — "Analyzing..." / "Understanding..." / idle)

Files to modify:
- `src/renderer/components/layout/RecordingStatus.tsx` (or equivalent sidebar component)
- Any floating panel recording UI

The AI status should show:
- Idle (dot or no indicator) when not analyzing
- "Analyzing..." with a subtle animation when a Grok call is in-flight
- "Processing session..." when Prompt B is running after stop

#### Timeline View

Update the capture card or timeline entry to show:
- The AI's `understanding` text for each capture (from linked Analysis)
- Confidence indicator (small badge or color)
- Which workflow the capture belongs to (group header)
- Remove: Any OCR text display

Files to modify:
- `src/renderer/components/timeline/CaptureCard.tsx`
- `src/renderer/components/timeline/TimeGroup.tsx` or equivalent grouping component

#### Tasks View

Replace the current task detail display:
- Show `name` and `description` (single free-form text block, possibly in a collapsible section)
- Show platform tags (chips/badges)
- Show `occurrenceCount` and `confidence`
- Show expandable list of recent `TaskExecution` history
- Each execution shows: date, context summary, and expandable steps list
- Each step shows: position, description, screenshot thumbnail (if available)
- Remove: `intent`, `prerequisites`, `outcomes` fields display
- Remove: `Sequence` / `SequenceStep` display

Files to modify:
- `src/renderer/components/tasks/TaskList.tsx`
- `src/renderer/components/tasks/TaskStep.tsx` (or equivalent)
- `src/renderer/pages/` (any task detail page)

#### Questions Page

Minimal changes — the UI structure stays the same. Questions still show:
- `questionText`
- `suggestedAnswers` as buttons
- Status (pending/answered/dismissed)
- Answer input

The data source changes (from cloud polling → IPC events) but the UI doesn't need to know. This is handled by the store changes above.

#### Settings

No changes needed. Question mode selector (silent/curious/interactive/off) stays the same. Capture settings stay the same.

## Acceptance Criteria

- [ ] `workflow-store.ts` created with complete state and actions
- [ ] Workflow store listens to IPC events and updates state reactively
- [ ] `task-sessions-store.ts` removed, all imports updated
- [ ] `task-store.ts` adapted to new Task model (description, platforms, occurrenceCount)
- [ ] `questions-store.ts` uses IPC events instead of polling
- [ ] `captures-store.ts` supports workflow scoping
- [ ] Recording status shows analysis count and AI status indicator
- [ ] Timeline captures show AI understanding text and confidence
- [ ] Tasks view shows free-form description, platform tags, execution history with steps
- [ ] OCR text display removed from all components
- [ ] No references to Sequence or SequenceStep in renderer code
- [ ] `npm run typecheck` passes
- [ ] `npm run dev:renderer` starts without errors

## Technical Notes

- Read existing store files before modifying to understand the Zustand patterns used
- Read existing UI components before modifying to understand the shadcn/ui component usage
- Follow the existing patterns: Zustand with `create`, actions as methods, optional localStorage persistence
- IPC listeners should be set up in the store's `create()` call or via a `useEffect` in a top-level component
- The `window.electron` API types should come from the preload type definitions (updated in Task 6)
- For the tasks view with execution history, consider a collapsible/accordion pattern — don't show all steps by default
- The AI understanding text on timeline captures can be shown as a tooltip or expandable text below the screenshot
- Use Framer Motion for any new animations (e.g., AI status indicator pulse)
- Follow AGENTS.md guidelines: use Context7 MCP for any new shadcn/ui components

## Execution Log
[Agent will fill this in during execution]

## Status
- [ ] Todo
- [ ] In Progress
- [ ] Complete
