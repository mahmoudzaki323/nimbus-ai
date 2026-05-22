# Order: 3
# Depends on: 02-integration-tests
# Parallel group: None (sole Order 3 testing task)
# Status: COMPLETED

## Summary
Create an automated smoke test suite that verifies the Electron app launches, core features work end-to-end, and critical user paths complete without errors.

## Implementation

### What was built

**Playwright Electron smoke test suite** with 21 tests across 5 test files, running in ~17 seconds:

| Test file | Tests | Status |
|-----------|-------|--------|
| `app-launch.test.ts` | 6 | All pass |
| `clean-exit.test.ts` | 1 | Passes |
| `navigation.test.ts` | 7 | 1 pass, 6 skip (auth-gated) |
| `recording.test.ts` | 4 | 3 pass, 1 skip (auth-gated) |
| `settings.test.ts` | 3 | 3 skip (auth-gated) |

Auth-gated tests are properly skipped with descriptive messages when no credentials are stored (the default in CI/test mode). They run fully when credentials exist.

### Files created/modified

**New files:**
- `playwright.config.ts` — Playwright config (60s timeout, 1 retry, serial execution)
- `tests/smoke/helpers/electron-app.ts` — Electron launch helper with test isolation
- `tests/smoke/app-launch.test.ts` — Window creation, visibility, title, dimensions, renderer errors, crash stability
- `tests/smoke/navigation.test.ts` — Auth page rendering, sidebar nav, page-level errors
- `tests/smoke/recording.test.ts` — IPC status queries, main-process start/stop recording
- `tests/smoke/settings.test.ts` — Settings page load, toggles, persistence across nav
- `tests/smoke/clean-exit.test.ts` — Graceful shutdown verification

**Modified files:**
- `package.json` — Added `@playwright/test` devDependency and `test:smoke` script
- `src/main/index.ts` — Added `isTestMode` flag; conditionally skips DevTools, analytics, auto-login, sync, AI orchestrator, tray, power monitor, global shortcuts
- `src/main/sentry.ts` — Lazy-loads Sentry SDK to prevent module-level crashes in test mode

### Test mode (`NIMBUS_TEST_MODE=true`)

When `NIMBUS_TEST_MODE=true` is set, the main process:
- Uses a temporary user-data directory (isolated SQLite per run)
- Skips auto-login, sync service start, AI orchestrator initialization
- Suppresses DevTools auto-open
- Skips tray creation, power monitor, global shortcuts
- Disables analytics and auto-updater
- Lazy-loads Sentry to avoid module-level electron.app access

### How to run

```bash
# Build first (smoke tests run against the built app)
npm run build

# Run all smoke tests
npm run test:smoke

# Run a specific test file
unset ELECTRON_RUN_AS_NODE && npx playwright test --config playwright.config.ts tests/smoke/app-launch.test.ts
```

**Note:** `ELECTRON_RUN_AS_NODE` must be unset for Electron to boot as a real main process (the npm script handles this automatically).

## Verification
- `npm run test:smoke` passes: 11 passed, 10 skipped, 0 failed in ~17s
- App launches in test mode with isolated temp database (no user data touched)
- Recording IPC start/stop cycle completes via main process
- Clean exit returns exit code 0
- Tests complete well under the 2-minute target
