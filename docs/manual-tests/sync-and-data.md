# Sync & Data — Manual Tests

> When to use: After changes to `src/main/sync/`, `src/main/storage/`,
> `src/renderer/components/layout/SyncStatusIndicator.tsx`,
> `src/renderer/stores/sync-store.ts`, `src/renderer/stores/captures-store.ts`,
> or `backend/src/handlers/captures/`.

## Cloud Sync

- [ ] **Record a short session and stop** — Verify captures begin syncing automatically (sync status indicator in sidebar turns blue/animated). Wait for sync to complete and verify the indicator turns green.
- [ ] **Check synced data** — After sync completes, verify the workflow and captures appear in the Library.
- [ ] **Click the sync status indicator in the sidebar** — Verify it shows sync details: pending count, failed count, last sync time.
- [ ] **Force retry when there are failed captures** — Click retry and verify sync retries the failed items.

## Offline Behavior

- [ ] **Disable Wi-Fi before starting a recording** — Record a session, stop it. Verify captures are saved locally and the sync indicator shows "offline".
- [ ] **Re-enable Wi-Fi** — Verify sync automatically resumes and the pending captures begin uploading.
- [ ] **Disable Wi-Fi during active sync** — Verify sync pauses gracefully without errors or data loss. The indicator should switch to offline state.

## Storage & Retention

- [ ] **Open Settings > Privacy and change the data retention period** — Verify the new value is saved.
- [ ] **Check storage metrics** — Verify storage usage stats are displayed and reflect actual data.

## Data Deletion

- [ ] **Delete a single workflow from the Library** — Click delete, confirm. Verify it disappears from both the Library and the cloud.
