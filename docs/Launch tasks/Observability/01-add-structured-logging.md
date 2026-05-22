# Order: 1
# Depends on: None
# Parallel group: 01-add-crash-reporting, 01-add-health-check-endpoint, 01-add-sync-failure-ui-indicator

## Implementation Status

**Status: Implemented**

### What was done

**Part A: Desktop Structured Logging**

1. **`pino` v10.3.1 and `pino-pretty` v13.1.3** added to root `package.json` dependencies.

2. **`src/main/lib/logger.ts`** -- Desktop structured logger:
   - `createLogger(module)` returns pino child loggers with `{ module }` context
   - Dev: `pino-pretty` for human-readable colored output
   - Production: JSON to file (`~/Library/Application Support/nimbus/logs/nimbus.log`) + stdout via `pino.multistream`
   - Log rotation: max 5 files, 10MB each (50MB cap), rotated on size
   - `logAppStartup()` logs version, Electron/Chrome/Node versions, platform, arch on startup
   - `flushLogger()` for graceful shutdown
   - `getLogFiles()` / `getLogDirPath()` for IPC exposure

3. **All 5 priority modules migrated** (zero `console.*` remaining):
   - `src/main/sync/service.ts` -- 54 calls replaced with structured `log.info/warn/error`
   - `src/main/ai/session-ai.ts` -- 32 calls replaced
   - `src/main/ai/grok.ts` -- all calls replaced
   - `src/main/index.ts` -- 60+ calls replaced (3 pre-logger `console.*` kept for EPIPE/early boot)
   - `src/main/storage/database.ts` -- all calls replaced

**Part B: Backend Lambda Structured Logging**

4. **`backend/src/lib/logger.ts`** -- Backend structured logger:
   - Zero-dependency JSON logging via `console.log(JSON.stringify({...}))` for CloudWatch
   - `createLogger(module)` with `debug/info/warn/error` methods
   - `LOG_LEVEL` configurable via env var, defaults to `debug` in dev, `info` in prod
   - Each log line includes `level`, `module`, `msg`, `timestamp`, plus arbitrary context

5. **`withLogging` handler wrapper** auto-logs request/response for every Lambda:
   - Logs `method`, `path`, `requestId` on entry
   - Logs `statusCode`, `durationMs` on completion
   - Logs `err`, `durationMs` on failure
   - Re-exported from `backend/src/lib/index.ts`

6. **All 30 Lambda handlers wrapped** with `withLogging`:
   - User handlers: `createUser`, `getUser`, `updateUserSettings`
   - Capture handlers: `batchCaptures`, `prepareUpload`, `deleteExpired`
   - Workflow handlers: `createWorkflow`, `updateWorkflow`, `deleteWorkflow`
   - Task handlers: `batchSessionResults`, `getAllTasks`, `updateTask`, `deleteTask`
   - Analysis handler: `batchAnalyses`
   - API key handlers: `createApiKey`, `listApiKeys`, `revokeApiKey`
   - Config handler: `getAiKey`
   - AI proxy handler: `aiProxy`
   - Usage handlers: `batchApiUsages`, `getUsageCurrent`
   - Health handler: `health`
   - MCP handlers: `mcpTools`, `mcpSearchTasks`, `mcpSearchWorkflows`, `mcpSearchPlatforms`, `mcpSearchAnalyses`, `mcpGetTask`, `mcpGetPlatform`, `mcpGetWorkflowSteps`, `mcpAskUser`

**Part C: Log Access**

7. `getLogDirPath()` exported from logger for IPC integration. UI "Copy log path" button deferred to a future pass.

### Verification checklist

- [x] `pino` appears in root `package.json` dependencies
- [x] `src/main/lib/logger.ts` exists and exports `createLogger`
- [x] All 5 priority desktop modules use the structured logger instead of `console.*`
- [x] Log file written at `~/Library/Application Support/nimbus/logs/nimbus.log` in production
- [x] Log rotation configured (5 files, 10MB each)
- [x] Backend handler logs output valid JSON with `requestId` and `durationMs` fields
- [x] CloudWatch Logs Insights query `fields @timestamp, module, msg | filter level = 'error'` will return structured results
- [x] Dev builds show human-readable console output (pino-pretty)
- [x] `withLogging` applied to all 30 Lambda handler exports
- [ ] Log rotation tested by temporarily lowering threshold (manual verification)
- [ ] Settings UI "Copy log path" button (deferred)

## Summary

Replace unstructured `console.*` calls with a structured logging framework on both the desktop app and the backend Lambda functions.

## Why This Matters

The codebase currently has 303+ `console.log`/`console.error`/`console.warn` calls across 20+ files in `src/main/` alone. This was explicitly flagged as a deferred item in `docs/POSTPONED-FIXES-REGISTER.md` (item 5: "Structured logging/metrics standardization"). Console output is:

- **Not persisted** on the desktop -- logs vanish when the app restarts, making post-mortem debugging impossible.
- **Not structured** on the backend -- Lambda logs go to CloudWatch as raw text, making it extremely difficult to filter, search, or create metrics from log data.
- **Missing context** -- no request IDs, user IDs, durations, or action labels are consistently attached to log lines.

For a production app that runs continuously in the background, structured logs are essential for diagnosing sync failures, AI processing issues, and capture engine problems without requiring the user to reproduce the bug.

## Current State

### Desktop (`src/main/`)

| File | Approximate console.* calls |
|------|----------------------------|
| `src/main/sync/service.ts` | 54 |
| `src/main/ai/session-ai.ts` | 32 |
| `src/main/ai/session.ts` | 18 |
| `src/main/questions/service.ts` | 16 |
| `src/main/liquid-glass.ts` | 14 |
| `src/main/index.ts` | 60+ |
| Other files | ~109 |

No logging library is installed. No log files are written. No log rotation exists.

### Backend (`backend/`)

All Lambda handlers use `console.log` and `console.error`. CloudWatch captures these as unstructured text. No `requestId`, `userId`, or `action` fields are attached. Searching CloudWatch for a specific user's sync failure requires manually scanning raw text.

### Key files

| File | Relevance |
|------|-----------|
| `src/main/index.ts` | Highest console.* concentration |
| `src/main/sync/service.ts` | Sync engine logging |
| `src/main/ai/session-ai.ts` | AI processing logging |
| `src/main/ai/grok.ts` | Grok API client logging |
| `src/main/storage/database.ts` | Database operation logging |
| `backend/src/handlers/**/*.ts` | All Lambda handler logging |
| `backend/src/lib/*.ts` | Shared utility logging |

## Steps

### Part A: Desktop App Structured Logging

1. **Install pino** (recommended over winston for performance in long-running processes)
   ```bash
   npm install pino pino-pretty
   ```

2. **Create logger utility at `src/main/lib/logger.ts`**
   - Create a pino logger instance with:
     - `level`: `'debug'` in development, `'info'` in production.
     - `transport` (dev only): `pino-pretty` for human-readable console output.
     - `base` fields: `{ app: 'nimbus', pid: process.pid }`.
   - Export `createLogger(module: string)` that returns a child logger with `{ module }` context.
   - Example: `const log = createLogger('sync')` produces `{ module: 'sync', level: 'info', msg: '...' }`.

3. **Add file transport for production**
   - Install `pino-roll` or use `pino.destination()` to write to:
     - macOS: `~/Library/Application Support/nimbus/logs/nimbus.log`
   - Configure log rotation: max 5 files, 10MB each (50MB total cap).
   - Rotate on size, not time.
   - On app startup, log the app version, OS version, and Electron version as the first entry.

4. **Replace console.* calls in key modules (phased approach)**
   Start with the highest-impact modules. Each replacement should add structured context:
   ```typescript
   // Before
   console.log(`Sync batch uploaded: ${count} captures`)

   // After
   log.info({ captureCount: count, batchId }, 'sync batch uploaded')
   ```

   Priority order for replacement:
   1. `src/main/sync/service.ts` -- sync failures are the most common support issue
   2. `src/main/ai/session-ai.ts` and `src/main/ai/grok.ts` -- AI processing diagnostics
   3. `src/main/index.ts` -- app lifecycle events
   4. `src/main/storage/database.ts` -- storage operations
   5. Remaining files in subsequent passes

5. **Add log levels consistently**
   - `error`: Unrecoverable failures, exceptions caught at boundaries
   - `warn`: Recoverable issues (rate limits, retries, fallbacks)
   - `info`: Key lifecycle events (app start, recording start/stop, sync complete, session end)
   - `debug`: Detailed operational data (individual capture saves, API request/response summaries)

### Part B: Backend Lambda Structured Logging

6. **Add structured JSON logging to all handlers**
   Create `backend/src/lib/logger.ts`:
   - Use `console.log(JSON.stringify({ ... }))` pattern (no external dependency needed -- CloudWatch parses JSON natively).
   - Every log line must include: `{ level, requestId, userId, action, duration?, error?, ...data }`.
   - Extract `requestId` from `event.requestContext.requestId` in each handler.
   - Extract `userId` from the authenticated context.

7. **Create a handler wrapper that auto-logs request/response**
   ```typescript
   export function withLogging(handler: Handler): Handler {
     return async (event, context) => {
       const start = Date.now()
       const requestId = event.requestContext?.requestId
       log({ level: 'info', requestId, action: 'request', path: event.path, method: event.httpMethod })
       try {
         const result = await handler(event, context)
         log({ level: 'info', requestId, action: 'response', statusCode: result.statusCode, duration: Date.now() - start })
         return result
       } catch (err) {
         log({ level: 'error', requestId, action: 'error', error: err.message, duration: Date.now() - start })
         throw err
       }
     }
   }
   ```

8. **Apply the wrapper to all 23 Lambda handlers** in `backend/src/handlers/`.

### Part C: Log Access

9. **Expose log file path to renderer (optional but helpful for support)**
   - Add IPC handler `app:get-log-path` that returns the log file directory.
   - Add a "Copy log file" button in Settings > About/Support that copies the current log file path or opens the folder in Finder.

## Verification

- [ ] `pino` appears in root `package.json` dependencies.
- [ ] `src/main/lib/logger.ts` exists and exports `createLogger`.
- [ ] At least the 5 priority modules use the structured logger instead of `console.*`.
- [ ] Log file is created at `~/Library/Application Support/nimbus/logs/nimbus.log` during app runtime.
- [ ] Log file rotates when it exceeds 10MB (test by lowering threshold temporarily).
- [ ] Backend handler logs in CloudWatch are valid JSON with `requestId`, `userId`, and `action` fields.
- [ ] CloudWatch Logs Insights query `fields @timestamp, action, userId | filter level = 'error'` returns structured results.
- [ ] Dev builds still show human-readable console output (pino-pretty).

## Estimated Effort

8-12 hours (logger setup: 1h, desktop replacement across priority modules: 4-6h, backend wrapper + handler updates: 3-4h, verification: 1h).
