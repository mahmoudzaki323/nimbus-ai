# COMPLETE
# Order: 3
# Depends on: 02-configure-electron-builder (need publish config in electron-builder.yml)
# Parallel group: 03-setup-notarization

## Summary
Install `electron-updater` and configure automatic update checking, download, and install so users receive new versions without manually downloading DMGs.

## Why This Matters
Without auto-update, every release requires users to manually visit a download page, download the new DMG, and drag-replace the app. Most users will stay on old versions indefinitely. Auto-update is table stakes for desktop app distribution and critical for shipping bug fixes and security patches to the installed base.

## Implementation

### What was done

1. **Installed `electron-updater`** as a production dependency (`^6.7.3` in `package.json`).

2. **Configured the publish provider** in `electron-builder.yml` with GitHub Releases:
   ```yaml
   publish:
     provider: github
     owner: nimbus-app
     repo: nimbus
     releaseType: release
   ```

3. **Created `src/main/auto-updater.ts`** — the auto-updater service:
   - Uses the project's `pino` logger (via `createLogger`) — NOT `electron-log`
   - `autoDownload = false` — user must confirm download via UI
   - `autoInstallOnAppQuit = true` — installs silently on next app quit
   - Checks for updates 10s after launch (non-blocking), then every 4 hours
   - Skipped entirely in dev mode (`app.isPackaged` guard)
   - Forwards all `electron-updater` events to renderer via IPC
   - Handles 3 IPC commands from renderer: `updater:check`, `updater:download`, `updater:install`
   - `shutdownAutoUpdater()` cleans up interval timers and IPC handlers

4. **Integrated into main process** (`src/main/index.ts`):
   - `initAutoUpdater(mainWindow)` called after main window creation
   - `shutdownAutoUpdater()` called during app cleanup/shutdown

5. **Exposed IPC channels in preload** (`src/preload/index.ts`):
   - `window.api.updater.check()` — manually trigger update check
   - `window.api.updater.download()` — start downloading update
   - `window.api.updater.install()` — quit and install
   - `window.api.updater.onChecking()` — listener for check-in-progress
   - `window.api.updater.onAvailable()` — listener for update available (version, release notes)
   - `window.api.updater.onNotAvailable()` — listener for no update
   - `window.api.updater.onProgress()` — listener for download progress (percent, speed, bytes)
   - `window.api.updater.onDownloaded()` — listener for download complete
   - `window.api.updater.onError()` — listener for errors
   - All listeners return cleanup functions (consistent with existing pattern)

6. **Added type declarations** (`src/preload/index.d.ts`):
   - `UpdaterAPI` interface with full type coverage
   - `UpdateProgress` and `UpdateAvailableInfo` exported types
   - `updater: UpdaterAPI` added to `NimbusAPI` interface

7. **Added update notification UI** in `AppLayout.tsx`:
   - Uses existing `sonner` toast system (consistent with retention notifications)
   - "Update available (vX.Y.Z)" toast with "Download" action button
   - Loading toast with download progress percentage
   - "Update ready" success toast with "Restart" action button
   - Error toast on failures
   - All toasts use stable IDs to prevent duplicates

8. **Dev mode handling**: `initAutoUpdater()` returns early when `app.isPackaged` is false, preventing crashes from missing `app-update.yml`.

### Files modified
- `package.json` — added `electron-updater` dependency
- `electron-builder.yml` — added `publish` section
- `src/main/auto-updater.ts` — **new** auto-updater service
- `src/main/index.ts` — import + init + cleanup
- `src/preload/index.ts` — `updater` IPC channels
- `src/preload/index.d.ts` — `UpdaterAPI` type declarations
- `src/renderer/components/layout/AppLayout.tsx` — update notification toasts

## Verification
1. `electron-updater` is in `dependencies` (not devDependencies) in `package.json`.
2. `electron-builder.yml` has a `publish` section with GitHub Releases provider.
3. `src/main/auto-updater.ts` exists with check, download, and install logic.
4. Running in dev mode does not crash (auto-updater is skipped).
5. After packaging (`npm run package:mac`), the app checks for updates on launch (visible in logs).
6. When an update is published to the configured provider, the app detects it and shows a notification.
7. The download + restart flow works end-to-end (best tested with a local update server or a GitHub prerelease).
8. TypeScript typecheck passes with no new errors.

## Estimated Effort
3-4 hours (including IPC wiring, UI component, and testing).
