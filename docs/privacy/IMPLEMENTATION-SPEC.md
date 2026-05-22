# Privacy Features Implementation Spec

Spec for fixing the broken privacy features documented in [STATUS.md](STATUS.md).

Three features to implement — **all completed**:
1. Custom blocklist sync (apps and URLs) — **DONE**
2. Data retention with notification-before-delete — **DONE**
3. Sensitive content toggle removal — **DONE**

---

## 1. Custom Blocklist Sync — DONE

### Problem

The Settings UI lets users add blocked apps and URLs. These are saved to the Zustand store (localStorage) but never sent to the main process. The capture engine only sees its hardcoded defaults.

### What exists

- **Main process IPC handlers** are already registered in `src/main/capture/ipc.ts:247-282`:
  - `capture:add-blocked-app` → calls `addBlockedApp()` on the in-memory privacy filter
  - `capture:remove-blocked-app` → calls `removeBlockedApp()`
  - `capture:add-blocked-url` → calls `addBlockedUrl()`
  - `capture:remove-blocked-url` → calls `removeBlockedUrl()`
  - `capture:get-blocked-apps` → returns combined default + user list
  - `capture:get-blocked-urls` → returns combined default + user list

- **Preload bridge** exposes these in `src/preload/index.ts`:
  - `window.api.captureEngine.addBlockedApp(bundleId)`
  - `window.api.captureEngine.removeBlockedApp(bundleId)`
  - `window.api.captureEngine.addBlockedUrl(pattern)`
  - `window.api.captureEngine.removeBlockedUrl(pattern)`

- **Privacy filter** (`src/main/capture/privacy-filter.ts`) stores `userBlockedApps` and `userBlockedUrls` in memory and checks them during `checkPrivacy()`.

- **SQLite settings table** (`src/main/storage/database.ts`) has `getSetting(key)` and `setSetting(key, value)` for persisting key-value pairs.

### What to build

#### A. Persist blocklists in SQLite

Store custom blocklists in the SQLite `settings` table so they survive app restarts. The main process owns this data — the renderer is just a view.

**In `src/main/capture/privacy-filter.ts`:**

Add two functions:
- `loadBlocklistsFromStorage()` — reads `user_blocked_apps` and `user_blocked_urls` from SQLite (`getSetting`), parses the JSON arrays, sets them on `config.userBlockedApps` and `config.userBlockedUrls`.
- `saveBlocklistsToStorage()` — writes the current `config.userBlockedApps` and `config.userBlockedUrls` back to SQLite as JSON arrays (`setSetting`).

Modify `addBlockedApp()`, `removeBlockedApp()`, `addBlockedUrl()`, `removeBlockedUrl()` to call `saveBlocklistsToStorage()` after mutating the in-memory list.

Call `loadBlocklistsFromStorage()` from `initFromCaptureConfig()` so blocklists are restored on app startup.

SQLite keys:
- `user_blocked_apps` → JSON string, e.g. `'["com.example.app","com.other.app"]'`
- `user_blocked_urls` → JSON string, e.g. `'["*.example.com","*secret*"]'`

#### B. Sync renderer settings to main process on change

The renderer's `BlockedAppsList` and `BlockedUrlsList` components currently only call Zustand store actions. They need to also call the IPC bridge so the main process knows.

**In `src/renderer/components/settings/BlockedAppsList.tsx`:**

When the user adds an app, after updating the Zustand store, also call:
```ts
window.api.captureEngine.addBlockedApp(bundleId)
```

When the user removes an app:
```ts
window.api.captureEngine.removeBlockedApp(bundleId)
```

**In `src/renderer/components/settings/BlockedUrlsList.tsx`:**

Same pattern — call `window.api.captureEngine.addBlockedUrl(pattern)` and `removeBlockedUrl(pattern)` alongside the Zustand mutations.

#### C. Hydrate renderer from main process on startup

On app launch, the renderer should fetch the actual blocklists from the main process rather than relying solely on localStorage. This ensures the UI matches what the engine is actually enforcing.

**In `src/renderer/stores/settings-store.ts`:**

Add a `hydrateBlocklists()` action that:
1. Calls `window.api.captureEngine.getBlockedApps()` and `window.api.captureEngine.getBlockedUrls()`
2. Filters out the default apps/URLs (the renderer only manages user-added ones)
3. Updates the Zustand store's `blockedApps` and `blockedUrls`

Call this from the settings page `useEffect` on mount, or from a top-level app initialization hook.

#### D. Change takes effect immediately

Because the IPC handlers already mutate the in-memory privacy filter directly, the change is active on the next capture cycle (within 1-10 seconds depending on periodic interval). No restart or session restart needed. If the engine is mid-capture when the IPC call arrives, the next capture will use the updated list.

### Files to modify

| File | Change |
|------|--------|
| `src/main/capture/privacy-filter.ts` | Add SQLite persistence, load on init |
| `src/main/capture/ipc.ts` | No changes needed (handlers already exist) |
| `src/renderer/components/settings/BlockedAppsList.tsx` | Add IPC calls on add/remove |
| `src/renderer/components/settings/BlockedUrlsList.tsx` | Add IPC calls on add/remove |
| `src/renderer/stores/settings-store.ts` | Add `hydrateBlocklists()` action |

---

## 2. Data Retention with Pre-Deletion Notification — DONE

### Problem

Users can set a retention period (30/90/180/365 days) in Settings. The local cleanup job exists (`cleanupOldCaptures` in `src/main/storage/metrics.ts`) and runs every 6 hours, but:
- It uses `cleanup_after_days` from the SQLite `settings` table (default 30), not the renderer's `retentionDays` setting.
- These two values are never synced.
- No cloud-side deletion exists.
- No notification before deletion.

### What exists

- **Local cleanup** (`src/main/storage/metrics.ts:141`): Deletes synced captures older than `cleanup_after_days` from SQLite and disk. Runs every 6 hours via `setInterval` in `src/main/storage/service.ts:116`. Gated on `auto_cleanup_enabled` (default `true`).
- **SQLite settings**: `cleanup_after_days` (default 30), `auto_cleanup_enabled` (default true).
- **Renderer setting**: `retentionDays` in Zustand store (default 90). Never written to SQLite.
- **Backend**: No retention/deletion endpoint exists.

### What to build

#### A. Sync retention setting to SQLite

When the user changes `retentionDays` in Settings, write it to SQLite's `cleanup_after_days` via a new IPC call.

**New IPC channel:** `storage:set-retention-days`
- Handler: calls `updateLocalSettings({ cleanup_after_days: days })`
- Preload: expose as `window.api.storage.setRetentionDays(days)`

**In `src/renderer/components/settings/PrivacySettings.tsx`:**
In `handleRetentionChange`, after updating the Zustand store, call:
```ts
window.api.storage.setRetentionDays(days)
```

#### B. Pre-deletion notification (10 days before)

When captures are approaching the retention cutoff, notify the user and give them a chance to "renew" (extend the retention).

**Notification check** — add to the 6-hour cleanup cycle in `src/main/storage/service.ts`:

1. Query SQLite for captures where `timestamp` is between `(now - retentionDays)` and `(now - retentionDays + 10 days)` — i.e. captures that will be deleted within the next 10 days.
2. If any exist, send an IPC event to the renderer: `retention:expiring-soon` with `{ count, oldestDate, newestDate }`.
3. The renderer shows a notification (toast or banner on the home/workflow page): "X captures from [date range] will be deleted in Y days. [Renew] [Dismiss]"
4. "Renew" extends the retention period for those specific captures. Implementation: add a `retention_renewed_at` column to the `captures` table. When renewed, set it to `Date.now()`. The cleanup job uses `MAX(timestamp, retention_renewed_at)` as the effective date for retention calculation.
5. "Dismiss" does nothing — captures will be deleted on schedule.

**Notification state:** Track in SQLite whether a notification has already been sent for a given batch (to avoid spamming every 6 hours). Use a setting key like `last_retention_notification_at`.

#### C. Cloud-side deletion

When the local cleanup job deletes captures, also delete them from the cloud.

**New backend endpoint:** `DELETE /api/v1/captures/expired`
- Accepts: `{ captureIds: string[] }` or `{ olderThan: ISO8601 timestamp }`
- Deletes from PostgreSQL `Capture` table + S3 screenshots
- Auth: requires valid user session token (same as sync)

**In the local cleanup flow** (`cleanupOldCaptures` in `src/main/storage/metrics.ts`):

1. Before deleting locally, collect the `id` and `s3_key` of captures about to be deleted.
2. Call the backend deletion endpoint with the capture IDs.
3. If the backend call succeeds, proceed with local deletion.
4. If the backend call fails (network error, 5xx), skip local deletion for those captures and retry next cycle. This prevents local deletion without cloud cleanup.

#### D. Hydrate retention setting on startup

Same pattern as blocklists — on app launch, read `cleanup_after_days` from SQLite via IPC and update the renderer's `retentionDays` store value.

### Files to modify

| File | Change |
|------|--------|
| `src/main/storage/ipc.ts` | Add `storage:set-retention-days` handler |
| `src/main/storage/service.ts` | Add expiring-soon check to cleanup cycle |
| `src/main/storage/metrics.ts` | Modify `cleanupOldCaptures` to collect IDs, call backend, respect `retention_renewed_at` |
| `src/main/storage/database.ts` | Add `retention_renewed_at` column to `captures`, add query for expiring captures |
| `src/preload/index.ts` | Expose `storage.setRetentionDays()` |
| `src/preload/index.d.ts` | Type the new preload method |
| `src/renderer/components/settings/PrivacySettings.tsx` | Call IPC on retention change |
| `src/renderer/stores/settings-store.ts` | Hydrate `retentionDays` from main process |
| `backend/src/handlers/captures/` | New `delete-expired.ts` handler |
| `backend/serverless.yml` | Route for the new endpoint |
| `prisma/schema.prisma` | No changes needed (captures already have timestamps) |

### New IPC channels

| Channel | Direction | Payload |
|---------|-----------|---------|
| `storage:set-retention-days` | Renderer → Main | `number` (days) |
| `retention:expiring-soon` | Main → Renderer | `{ count, oldestDate, newestDate }` |
| `retention:renew` | Renderer → Main | `{ captureIds: string[] }` or `{ olderThanMs: number }` |

---

## 3. Remove Sensitive Content Detection Toggle — DONE

### Problem

The "Sensitive content detection" toggle in Settings doesn't control anything. The window title detection in the privacy filter always runs and only logs — the toggle is ignored.

### What to do

Remove the toggle from the UI. Add it to the development roadmap as a future feature (with actual blocking behavior).

### Files to modify

| File | Change |
|------|--------|
| `src/renderer/components/settings/PrivacySettings.tsx` | Remove the sensitive content detection toggle and its Card |
| `src/renderer/stores/settings-store.ts` | Remove `sensitiveContentDetection` from state, action, and persist config. Keep the type export if other files reference it, otherwise remove. |
| `docs/development-roadmap.md` | Add "Sensitive content blocking" to the Later or Future section |

### Roadmap entry to add

```
### Sensitive content blocking

**What:** When enabled, block captures of windows whose titles suggest sensitive content
(passwords, 2FA codes, credit cards, SSNs). Currently the detection logic exists in
`src/main/capture/privacy-filter.ts` but only logs — it never blocks.

**Why it was removed from Settings:** Too many false positives. A "Change Password" link
on any settings page would trigger it. Needs a smarter approach — perhaps a whitelist of
known-safe title patterns, or a brief grace period where the user can dismiss the block.

**What to do:**
- Wire the toggle to the privacy filter via IPC
- Add a whitelist/exception mechanism to reduce false positives
- Consider "flag and review" instead of hard block
```

---

## Implementation Order

1. **Custom blocklist sync** — highest impact, most of the plumbing exists, straightforward
2. **Remove sensitive content toggle** — quick cleanup, removes a misleading UI element
3. **Data retention** — most complex, involves backend work, new IPC channels, and notification UI

---

## Testing

### Custom blocklists
- Add a blocked app in Settings → verify it appears in `checkPrivacy()` by recording with that app in foreground → capture should be skipped
- Remove a blocked app → verify captures resume for that app
- Restart the app → verify the blocklist persists (loaded from SQLite)
- Add a blocked URL pattern → browse to a matching URL while recording → capture should be skipped

### Data retention
- Set retention to 30 days → insert test captures with timestamps older than 20 days → verify notification fires
- Click "Renew" → verify captures survive past the original cutoff
- Click "Dismiss" → verify captures are deleted after the retention period
- Verify cloud deletion: check that S3 objects and PostgreSQL rows are removed

### Toggle removal
- Verify the toggle no longer appears in Settings
- Verify no runtime errors from missing state
- Verify the privacy filter still logs sensitive titles (behavior unchanged, just no UI toggle)
