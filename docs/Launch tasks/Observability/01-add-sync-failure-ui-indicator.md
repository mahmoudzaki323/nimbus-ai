# Order: 1
# Depends on: None
# Parallel group: 01-add-crash-reporting, 01-add-structured-logging, 01-add-health-check-endpoint

## Implementation Status

**Status: Complete**

All steps implemented. Files created/modified:

| File | Change |
|------|--------|
| `src/renderer/stores/sync-store.ts` | **New** -- Zustand store with IPC hydration, real-time subscriptions, derived visual state selectors |
| `src/renderer/stores/index.ts` | Added sync-store exports |
| `src/renderer/components/layout/SyncStatusIndicator.tsx` | **New** -- Indicator with 5 visual states, popover details panel, toast notifications |
| `src/renderer/components/layout/AppSidebar.tsx` | Imported and placed `<SyncStatusIndicator />` in sidebar footer |
| `src/renderer/components/layout/index.ts` | Added SyncStatusIndicator export |
| `src/renderer/App.tsx` | Mounted `<Toaster />` for Sonner toast support |

**Design decisions:**
- Indicator is placed in the sidebar footer between the Settings nav item and RecordingStatus, ensuring visibility on all pages.
- Uses the existing `--status-recording` (green), `--status-syncing` (blue), `--status-paused` (yellow), and `--status-error` (red) CSS tokens for consistency with RecordingStatus.
- Cloud icon for synced state, spinning RefreshCw for syncing, CloudOff for offline, AlertTriangle for warning, AlertCircle for error -- all from Lucide React.
- Framer Motion `AnimatePresence` for smooth icon transitions between states, respecting `prefers-reduced-motion`.
- Toast deduplication via Sonner's `id` parameter and ref-based gates to prevent repeated notifications.
- Popover uses shadcn Popover component (Radix) with a clean details panel: status grid, error display, and retry button.

## Summary

Surface sync engine failures in the desktop UI so users know when their data is not being backed up to the cloud.

## Why This Matters

The sync engine runs silently in the background every 5 seconds. When it fails -- due to network issues, authentication errors, backend outages, or S3 upload failures -- the user has no indication that their captures and AI analyses are accumulating locally without being backed up. This creates two problems:

1. **Data loss risk**: If the user's machine crashes or they uninstall the app while sync is silently failing, all unsynced data is lost permanently.
2. **Silent degradation**: MCP agents querying the backend get stale data because new captures never reach the cloud, but neither the user nor the agent knows this is happening.

The sync IPC bridge already exposes rich status data (including error messages, failure counts, and timestamps). It just is not shown to the user.

## Current State

### What the sync engine already exposes

The preload bridge at `src/preload/index.ts` (lines 252-345) already provides:

- `sync.getStatus()` -- returns `isOnline`, `state`, `connectionType`, `pendingCount`, `syncingCount`, `failedCount`, `syncedCount`, `lastSyncTime`, `currentBatch`, `error`, `lastErrorAt`, `consecutiveFailureCount`.
- `sync.onStatusUpdate(callback)` -- real-time status stream via `sync:status-update` IPC channel.
- `sync.onError(callback)` -- error events with `message` and optional `captureIds`.
- `sync.onNetworkChange(callback)` -- online/offline transitions.
- `sync.forceSync()` -- manual retry trigger.

### What the UI does NOT show

- No sync status indicator anywhere in the sidebar, header, or status bar.
- No toast or notification when sync fails repeatedly.
- No way for the user to see how many captures are pending sync.
- No manual "retry sync" button accessible from the UI (only `forceSync` exists in the IPC layer).
- The renderer has no component that subscribes to `sync.onStatusUpdate`.

### Key files

| File | Relevance |
|------|-----------|
| `src/preload/index.ts` (lines 252-345) | Sync IPC channels (already implemented) |
| `src/preload/index.d.ts` | Type declarations for sync API |
| `src/renderer/stores/settings-store.ts` | Zustand store; could host sync status state |
| `src/renderer/components/layout/AppLayout.tsx` | Main layout; sidebar/status bar lives here |
| `src/main/sync/service.ts` | Sync engine emitting events |

## Steps

1. **Create a sync status Zustand store**
   Create `src/renderer/stores/sync-store.ts`:
   ```typescript
   interface SyncState {
     isOnline: boolean
     state: 'idle' | 'syncing' | 'paused' | 'error'
     pendingCount: number
     failedCount: number
     lastSyncTime: number | null
     lastError: string | null
     lastErrorAt: number | null
     consecutiveFailureCount: number
   }
   ```
   - On store init, call `window.api.sync.getStatus()` to hydrate initial state.
   - Subscribe to `window.api.sync.onStatusUpdate()` to keep state in sync.
   - Subscribe to `window.api.sync.onNetworkChange()` for online/offline.
   - Add a `forceSync` action that calls `window.api.sync.forceSync()`.

2. **Create a `SyncStatusIndicator` component**
   Create `src/renderer/components/layout/SyncStatusIndicator.tsx`:
   - **Normal state** (synced, online, no errors): Small green dot or cloud icon with checkmark. Tooltip: "All data synced. Last sync: X minutes ago."
   - **Syncing state**: Animated sync icon (spinning arrows). Tooltip: "Syncing X captures..."
   - **Offline state**: Gray cloud icon with slash. Tooltip: "Offline. X captures pending sync."
   - **Warning state** (1-2 consecutive failures): Yellow warning dot. Tooltip: "Sync having issues. X captures pending. Last error: [message]."
   - **Error state** (3+ consecutive failures): Red exclamation dot. Tooltip: "Sync failing. X captures not backed up. Click to retry." Clicking calls `forceSync()`.
   - **Pending count badge**: Show the number of unsynced captures as a small badge when > 0.
   - Use Framer Motion for smooth state transitions between icons.

3. **Add the indicator to the app layout**
   In `src/renderer/components/layout/AppLayout.tsx`:
   - Place `<SyncStatusIndicator />` in the sidebar footer or header area, near the user avatar or settings gear.
   - It should be visible on all pages, not just during recording.

4. **Add toast notifications for prolonged failures**
   Using the existing toast/notification system (or shadcn `Sonner`):
   - After 5 consecutive sync failures (approximately 25 seconds of continuous failure): show a toast notification: "Sync is having trouble. Your captures are saved locally but not backed up."
   - After 10 minutes of continuous sync failure: show a persistent (non-auto-dismiss) toast: "Sync has been failing for 10 minutes. X captures are not backed up. Check your internet connection."
   - Dismiss the persistent toast automatically when sync succeeds.
   - Do NOT show repeated toasts -- use the consecutive failure count to gate notifications (show once at threshold, not on every failure).

5. **Add a sync details popover (optional but recommended)**
   When the user clicks the sync indicator (in any state):
   - Show a small popover or panel with:
     - Current status (online/offline, syncing/idle/error)
     - Pending captures count
     - Failed captures count
     - Last successful sync time (relative: "2 minutes ago")
     - Last error message (if any)
     - "Retry Now" button (calls `forceSync()`)
   - This gives power users diagnostic info without cluttering the main UI.

## Verification

- [x] `SyncStatusIndicator` renders in the sidebar/header on all pages.
- [x] Green/checkmark icon when sync is up to date and online.
- [x] Animated icon during active sync.
- [x] Gray icon when offline, with pending count badge.
- [x] Yellow warning after 1-2 consecutive failures.
- [x] Red error after 3+ consecutive failures with click-to-retry.
- [x] Toast notification appears after 5 consecutive failures.
- [x] Persistent toast after 10 minutes of failure; auto-dismisses on success.
- [x] "Retry Now" button triggers a sync attempt and updates the indicator.
- [x] No visual clutter or toasts when sync is working normally.
- [ ] Test by disconnecting WiFi: indicator transitions to offline, then back to syncing when reconnected.

## Estimated Effort

4-6 hours (Zustand store: 1h, indicator component: 2h, toast logic: 1h, layout integration + polish: 1h, testing: 1h).
