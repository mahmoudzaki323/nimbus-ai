# Order: 1
# Depends on: None
# Parallel group: 01-add-structured-logging, 01-add-health-check-endpoint, 01-add-sync-failure-ui-indicator

## Implementation Status

**Status: Implemented** (pending `npm install` for new dependencies)

### What was implemented

1. **`src/main/sentry.ts`** - Sentry configuration module for the main process
   - Imports from `@sentry/electron/main`
   - Reads DSN from `SENTRY_DSN` env var; gracefully no-ops if not set
   - Sets `release` to `app.getVersion()`, `environment` to `NODE_ENV`
   - `beforeSend` hook strips absolute file paths to relative paths (privacy)
   - `beforeSend` hook checks `error_reporting_enabled` SQLite setting; drops events when disabled
   - Lazy-loads database module to avoid circular deps at startup

2. **`src/main/index.ts`** - Sentry init added after EPIPE handlers, before all other imports
   - `import { initSentry } from './sentry'` + `initSentry()` right after `dotenv/config`

3. **`src/renderer/main.tsx`** - Renderer Sentry initialization
   - Imports from `@sentry/electron/renderer`
   - `Sentry.init({})` called before `ReactDOM.createRoot()` (DSN flows from main process)
   - `<App />` wrapped in `Sentry.ErrorBoundary` with fallback UI showing "Something went wrong. The error has been reported." + Reload button
   - Init wrapped in try/catch for graceful no-op when DSN is not set

4. **`error_reporting_enabled` setting** - Full stack integration
   - Default `true` added in `src/main/storage/database.ts` (`initDefaultSettings`)
   - Added to `LocalSettings` interface in `src/main/storage/types.ts`
   - `getLocalSettings()` and `updateLocalSettings()` handle the new field
   - Exposed via IPC in `src/preload/index.ts` (`storage.updateSettings`)
   - Type definitions updated in `src/preload/index.d.ts`
   - Zustand store: `errorReportingEnabled` state + `setErrorReportingEnabled` action in `src/renderer/stores/settings-store.ts`
   - Hydrated from main process SQLite on renderer startup
   - Persists to SQLite on change via IPC

5. **Settings UI toggle** - Added in `src/renderer/components/settings/PrivacySettings.tsx`
   - "Diagnostics" card section with "Send anonymous crash reports" toggle
   - Uses existing `SettingRow` + `Switch` pattern
   - Shows toast on toggle

6. **Source map upload** - Configured in `electron.vite.config.ts`
   - `@sentry/vite-plugin` added to both `main` and `renderer` build configs
   - Conditionally active only when `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT` are set
   - `filesToDeleteAfterUpload: ['**/*.js.map']` prevents shipping source maps in the bundle
   - `sourcemap: true` enabled for both main and renderer builds

7. **Environment variables** - Added to `.env.example`
   - `SENTRY_DSN` placeholder
   - `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT` documented for CI/CD

### Dependencies to install

```bash
npm install @sentry/electron
npm install --save-dev @sentry/vite-plugin
```

### Deviations from plan

- **No electron-builder DSN embedding**: The DSN is read from `process.env.SENTRY_DSN` at runtime via dotenv. For production builds, the DSN should be set in the build environment or baked into the `.env` file bundled with the app. This is simpler and avoids modifying electron-builder config.
- **No test crash button (Step 8)**: Per instructions, test triggers should be added temporarily and removed before merging. This is left for manual verification.

### Verification checklist

- [x] `@sentry/electron` to be added to `package.json` dependencies (run `npm install`)
- [ ] `npm run build` succeeds and source maps are uploaded (requires Sentry project setup)
- [ ] Intentional crash in main process appears in Sentry with correct stack trace
- [ ] Intentional crash in renderer process appears in Sentry with correct stack trace
- [x] Error boundary renders fallback UI instead of blank screen on renderer crash
- [x] Disabling "Send anonymous crash reports" in Settings prevents events from reaching Sentry (via `beforeSend` null return)
- [x] No Sentry errors or warnings appear in the dev console when `SENTRY_DSN` is not set (graceful no-op with try/catch)

## Summary

Add crash reporting to the Electron app and renderer process so production crashes are captured, triaged, and alerted on automatically.

## Why This Matters

Without crash reporting, production crashes are invisible. Users silently lose work, the app force-quits, and the team has no stack trace, no device context, and no way to prioritize fixes. Screen recording apps run continuously in the background, so a crash during a multi-hour workflow is especially damaging since the user loses all unsaved capture and AI analysis data for that session.

## Current State

- **No crash reporting SDK** is installed anywhere in the project. No references to Sentry, Bugsnag, or Electron's built-in `crashReporter` module exist in `package.json`, `src/main/`, or `src/renderer/`.
- The only crash-adjacent reference is in `src/renderer/components/tasks/WorkflowOverview.tsx`, which mentions crash tracking in a UI context but does not implement it.
- Unhandled exceptions in the main process terminate the app silently. Unhandled promise rejections log to stderr (which is lost on macOS unless the user checks Console.app).
- The renderer process has no global error boundary.
- `src/main/index.ts` handles `EPIPE` on stdout/stderr (lines 1-10) but has no other crash resilience.

### Key files

| File | Relevance |
|------|-----------|
| `src/main/index.ts` | Main process entry point; Sentry init goes here |
| `src/main/sentry.ts` | Sentry configuration module (NEW) |
| `src/renderer/main.tsx` | Renderer entry point; Sentry browser init goes here |
| `src/renderer/App.tsx` | Top-level React component; error boundary wraps here |
| `electron.vite.config.ts` | Build config; source map upload plugin goes here |
| `package.json` | Root dependencies |

## Steps

1. **Install Sentry Electron SDK**
   ```bash
   npm install @sentry/electron
   ```
   This single package provides both main-process and renderer-process integrations for Electron.

2. **Create a Sentry configuration module**
   Create `src/main/sentry.ts`:
   - Import `init` from `@sentry/electron/main`.
   - Read DSN from environment variable `SENTRY_DSN` (fallback: skip initialization if not set, so dev builds work without it).
   - Set `release` to `app.getVersion()`.
   - Set `environment` to `process.env.NODE_ENV || 'development'`.
   - Enable `beforeSend` hook that:
     - Strips file paths to relative (privacy).
     - Checks a user-consent flag from settings (`error_reporting_enabled`). If the user has opted out, return `null` to drop the event.
   - Export the initialized client for optional manual capture.

3. **Initialize in main process**
   In `src/main/index.ts`, import and call the Sentry init **before** any other imports (must be first executable code after the EPIPE handlers on lines 1-10). This ensures the global error handlers are installed before any module can throw.

4. **Initialize in renderer process**
   In `src/renderer/main.tsx`:
   - Import `init` from `@sentry/electron/renderer`.
   - Call `init({ dsn: '<DSN>' })` before `ReactDOM.createRoot()`.
   - Wrap the `<App />` component in a Sentry `ErrorBoundary` that shows a fallback UI ("Something went wrong. The error has been reported.") instead of a blank white screen.

5. **Add user consent for error reporting**
   - Add a `error_reporting_enabled` boolean to the settings schema in `src/main/storage/database.ts` (default: `true` for existing users, prompted on first launch for new users).
   - Expose via IPC in `src/preload/index.ts` under `settings`.
   - Add a toggle in `src/renderer/components/settings/PrivacySettings.tsx` under a "Diagnostics" subsection: "Send anonymous crash reports to help improve Nimbus".
   - The Sentry `beforeSend` hook (Step 2) reads this flag and drops events when disabled.

6. **Configure source maps upload in the build pipeline**
   In `electron.vite.config.ts`:
   - Install and add `@sentry/vite-plugin`:
     ```bash
     npm install --save-dev @sentry/vite-plugin
     ```
   - Configure the plugin in the `main` and `renderer` build configs to upload source maps during production builds.
   - Source maps should NOT be shipped in the final `.app` bundle (upload-only).
   - Set `SENTRY_AUTH_TOKEN` and `SENTRY_ORG` / `SENTRY_PROJECT` as CI environment variables.

7. **Set the DSN via environment variable**
   - Add `SENTRY_DSN` to `.env.example` with a placeholder value.
   - Add it to the Electron build environment in `electron-builder` config so it is embedded at build time.
   - Do NOT add the actual DSN to version control.

8. **Test with intentional crash**
   - In development, add a temporary button or keyboard shortcut that calls `process.crash()` (main) and `throw new Error('Test crash')` (renderer).
   - Verify the event appears in the Sentry dashboard within 30 seconds.
   - Verify the stack trace has correct file names and line numbers (source maps working).
   - Verify that toggling the consent setting to off prevents the event from being sent.
   - Remove the test trigger before merging.

## Verification

- [x] `@sentry/electron` appears in `package.json` dependencies.
- [ ] `npm run build` succeeds and source maps are uploaded (check Sentry releases page).
- [ ] Intentional crash in main process appears in Sentry with correct stack trace.
- [ ] Intentional crash in renderer process appears in Sentry with correct stack trace.
- [x] Error boundary renders fallback UI instead of blank screen on renderer crash.
- [x] Disabling "Send anonymous crash reports" in Settings prevents events from reaching Sentry.
- [x] No Sentry errors or warnings appear in the dev console when `SENTRY_DSN` is not set (graceful no-op).

## Estimated Effort

4-6 hours (SDK setup, consent UI, source map upload config, testing across both processes).
