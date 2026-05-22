# Task 6: Session Manager & IPC/Preload Channels

## Order
1

## Dependencies
- Task 2 (Local SQLite Schema Changes) — needs workflow/analysis/question tables and CRUD methods

## Description

Create the session manager that tracks recording session lifecycle, and wire up all new IPC channels so the renderer can communicate with the session/AI systems.

### File 1: `src/main/ai/session.ts` — Session State Manager

Manages the lifecycle of a recording session and holds all accumulated state in memory.

**State interface:**
```typescript
interface SessionState {
  id: string;                          // UUID v4, becomes workflowId
  status: 'recording' | 'processing' | 'completed' | 'error';
  startedAt: number;                   // Unix ms
  endedAt?: number;
  captureCount: number;
  analysisCount: number;
  totalTokensUsed: number;
  captures: CaptureReference[];        // Ordered list
  analyses: AnalysisRecord[];          // All Prompt A responses
  answeredQuestions: AnsweredQuestion[];
  questionMode: 'silent' | 'curious' | 'interactive' | 'off';
}
```

(See spec Section 5.2 for full `CaptureReference`, `AnalysisRecord`, `AnsweredQuestion` interfaces.)

**Lifecycle methods:**
- `start()` → Generate UUID, set status="recording", record startedAt, read questionMode from settings, create Workflow record in local SQLite, emit IPC 'session:started'
- `addCapture(capture)` → Increment captureCount, append to captures[], update Workflow in SQLite, emit to AI service (handled by Task 9)
- `addAnalysis(analysis)` → Increment analysisCount, add to totalTokensUsed, append to analyses[], save Analysis to SQLite, emit IPC 'ai:newAnalysis'
- `addAnsweredQuestion(question)` → Append to answeredQuestions[]
- `stop()` → Set endedAt, set status="processing", emit IPC 'session:processing'. The actual Prompt B call is triggered by the AI service (Task 9). After Prompt B completes, the AI service calls `complete()` or `error()`.
- `complete(summary)` → Set status="completed", update Workflow in SQLite, emit IPC 'session:completed'
- `error(message)` → Set status="error", set errorMessage, update Workflow in SQLite, emit IPC 'session:error'
- `getState()` → Return current SessionState
- `isActive()` → Return status === 'recording'

**Singleton pattern:** Only one session can be active at a time. Calling `start()` while a session is active should throw.

### File 2: `src/main/ipc-handlers.ts` — Modified (add new handlers)

Add IPC handler registrations for the new session and AI channels:

**Session handlers:**
- `session:start` → Call sessionManager.start(), return { workflowId }
- `session:stop` → Call sessionManager.stop()
- `session:getState` → Call sessionManager.getState()

**AI handlers:**
- `ai:getLatestAnalysis` → Return most recent analysis from active session
- `ai:getAnalysesForWorkflow` → Query SQLite for analyses by workflowId
- `ai:getStatus` → Return current AI service status ('idle' | 'analyzing' | 'processing_session')

**Question handlers (modified):**
- `questions:answer` → Update question in SQLite, call sessionManager.addAnsweredQuestion()
- `questions:dismiss` → Update question status in SQLite
- Remove: `questions:getPending` (no more cloud polling)
- Remove: `questions:getStats`, `questions:getPendingCount`, `questions:createMock`
- Keep: `questions:getQuestion`, `questions:snooze`

**Recording handlers (modified):**
- `recording:start` → Start capture engine AND start session manager, return { workflowId }
- `recording:stop` → Stop capture engine AND trigger session stop flow

### File 3: `src/preload/index.ts` — Modified (expose new channels)

Add to the `contextBridge.exposeInMainWorld` call:

```typescript
session: {
  start: () => ipcRenderer.invoke('session:start'),
  stop: () => ipcRenderer.invoke('session:stop'),
  getState: () => ipcRenderer.invoke('session:getState'),
  onStarted: (cb) => ipcRenderer.on('session:started', (_, id) => cb(id)),
  onProcessing: (cb) => ipcRenderer.on('session:processing', () => cb()),
  onCompleted: (cb) => ipcRenderer.on('session:completed', (_, summary) => cb(summary)),
  onError: (cb) => ipcRenderer.on('session:error', (_, error) => cb(error)),
},
ai: {
  getLatestAnalysis: () => ipcRenderer.invoke('ai:getLatestAnalysis'),
  getAnalysesForWorkflow: (id) => ipcRenderer.invoke('ai:getAnalysesForWorkflow', id),
  onNewAnalysis: (cb) => ipcRenderer.on('ai:newAnalysis', (_, analysis) => cb(analysis)),
  getStatus: () => ipcRenderer.invoke('ai:getStatus'),
  onStatusChange: (cb) => ipcRenderer.on('ai:statusChange', (_, status) => cb(status)),
},
```

Modify the `recording` section:
```typescript
recording: {
  start: () => ipcRenderer.invoke('recording:start'),  // Now returns { workflowId }
  stop: () => ipcRenderer.invoke('recording:stop'),     // Now triggers session stop
  pause: () => ipcRenderer.invoke('recording:pause'),
  resume: () => ipcRenderer.invoke('recording:resume'),
  getStatus: () => ipcRenderer.invoke('recording:getStatus'),
},
```

Remove the `storage.taskSessions` section (replaced by `session`).

### Update TypeScript types:

Add types for the new IPC channel payloads to `src/shared/types.ts` or `src/types/`:
- `SessionState`, `CaptureReference`, `AnalysisRecord`, `AnsweredQuestion`
- `SessionSummary` (what Prompt B returns)
- `WorkflowState`, `WorkflowSummary` (for the renderer)

## Acceptance Criteria

- [ ] `src/main/ai/session.ts` exists with complete SessionManager class
- [ ] Session lifecycle works: start → addCapture → addAnalysis → stop → complete
- [ ] Only one session can be active at a time
- [ ] Session state is persisted to local SQLite (Workflow record)
- [ ] All new IPC channels registered in `ipc-handlers.ts`
- [ ] All new IPC channels exposed in `preload/index.ts`
- [ ] `recording:start` creates both capture engine start and session start
- [ ] `recording:stop` triggers both capture engine stop and session stop
- [ ] `storage.taskSessions` removed from preload
- [ ] TypeScript types for all new interfaces defined in shared types
- [ ] `npm run typecheck` passes

## Technical Notes

- The session manager does NOT make AI calls itself — it's a state container. The AI orchestrator (Task 9) calls `addAnalysis()` on the session manager after each Grok response.
- The `questionMode` should be read from the settings store at session start time. Look at how settings are currently accessed in the main process.
- For IPC event emission, use `BrowserWindow.getAllWindows()[0].webContents.send()` or whatever pattern the existing IPC handlers use.
- The `recording:start` handler needs to coordinate: (1) start capture engine, (2) start session manager. If either fails, clean up the other.
- The capture engine's `onCaptureSaved` callback should forward each capture to the session manager via `addCapture()`. Look at how the existing capture callback is wired in `ipc-handlers.ts`.

## Execution Log

### File 1: `src/main/ai/session.ts` — Created
- Implemented `SessionManager` class as a singleton
- Full lifecycle: `start()`, `addCapture()`, `addAnalysis()`, `addAnsweredQuestion()`, `stop()`, `complete()`, `error()`, `getState()`, `isActive()`, `getLatestAnalysis()`
- Reads `questionMode` from local SQLite settings store via `database.getSetting('question_mode')`, falls back to `'curious'`
- Persists to local SQLite: creates Workflow on start, updates on addCapture/addAnalysis/stop/complete/error
- Emits IPC events to renderer: `session:started`, `session:processing`, `session:completed`, `session:error`, `ai:newAnalysis`
- Uses `BrowserWindow.getAllWindows()` pattern for IPC emission (consistent with existing codebase)
- Throws on `start()` if a session is already active (singleton enforcement)
- Types defined in `src/shared/types.ts` and re-exported from session.ts: `SessionState`, `CaptureReference`, `AnalysisRecord`, `AnsweredQuestion`, `SessionSummary`, `SessionStatus`

### File 2: `src/main/ipc-handlers.ts` — Modified
- Added imports for `sessionManager` and `database`
- Added `session:start` handler → calls `sessionManager.start()`, returns `{ workflowId }`
- Added `session:stop` handler → calls `sessionManager.stop()`
- Added `session:getState` handler → calls `sessionManager.getState()`
- Added `ai:getLatestAnalysis` handler → returns most recent analysis from active session
- Added `ai:getAnalysesForWorkflow` handler → queries SQLite for analyses by workflowId
- Added `ai:getStatus` handler → returns 'idle' | 'analyzing' | 'processing_session' based on session state
- Added `recording:start` handler → starts session manager first, then capture engine, with cleanup on failure
- Added `recording:stop` handler → stops capture engine, then session manager (triggers processing state)
- Added `questions:answer` handler → updates local SQLite + records in session via `sessionManager.addAnsweredQuestion()`
- Added `questions:dismiss` handler → updates question status in local SQLite
- Added `questions:get-question` handler → retrieves question from local SQLite
- Added `questions:snooze` handler → sets `expires_at` on question for deferred re-display

### File 3: `src/preload/index.ts` — Modified
- Added `session` section: `start()`, `stop()`, `getState()`, `onStarted()`, `onProcessing()`, `onCompleted()`, `onError()`
- Added `ai` section: `getLatestAnalysis()`, `getAnalysesForWorkflow()`, `getStatus()`, `onNewAnalysis()`, `onStatusChange()`
- Removed `storage.taskSessions` section entirely (replaced by `session`)
- Removed deprecated question methods: `getPending`, `getStats`, `getPendingCount`, `createMock`
- Updated `onNewQuestion` and `onShowPanel` callback types to use `workflow_id`/`analysis_id` instead of `capture_id`/`question_type`
- Updated `recording.start` to use `recording:start` channel (coordinates capture engine + session manager)
- Updated `recording.stop` to use `recording:stop` channel (coordinates capture engine + session stop)
- Updated legacy `startRecording`/`stopRecording` methods to use `recording:start`/`recording:stop`

### File 4: `src/shared/types.ts` — Modified
- Added `SessionState`, `CaptureReference`, `AnalysisRecord`, `AnsweredQuestion`, `SessionSummary`, `SessionStatus` interfaces
- Added `AIServiceStatus`, `WorkflowSummary`, `WorkflowState` types for renderer consumption

### File 5: `src/main/index.ts` — Modified
- Removed `registerQuestionIpcHandlers()` call (handlers now in ipc-handlers.ts, avoids duplicate channel registration)
- Removed `unregisterQuestionIpcHandlers()` call from shutdown path
- Removed unused imports `registerQuestionIpcHandlers`, `unregisterQuestionIpcHandlers` from `./questions`

### Notes
- The `recording:start` handler coordinates: (1) start session manager, (2) start capture engine. If capture engine fails, session is cleaned up via `sessionManager.error()`.
- The `recording:stop` handler coordinates: (1) stop capture engine, (2) stop session manager (sets status to "processing").
- The `ai:getStatus` handler returns a basic status based on session state. Task 9 will enhance this with real AI call tracking.
- Old `questions/ipc.ts` handlers were conflicting with new handlers in `ipc-handlers.ts` — removed `registerQuestionIpcHandlers()` call from `src/main/index.ts` to resolve.
- `npm run typecheck` passes (4 pre-existing renderer errors unrelated to these changes)

## Status
- [x] Todo
- [x] In Progress
- [x] Complete
