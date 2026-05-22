# Privacy Features Status

## Overview

Nimbus has a privacy system that blocks screen captures of sensitive content. The core filtering engine works, and all user customization features are now fully functional — changes made in Settings are synced to the capture engine via IPC and persisted in SQLite.

---

## How It Works

The privacy check needs to know two things before deciding whether to allow a capture: what app is in the foreground, and what URL is in the browser (if it's a browser). Neither of these requires a screenshot — they come from the OS.

### Getting the active app

Nimbus uses the `active-win` npm package, which calls macOS accessibility APIs to return the frontmost application's **bundle ID** (e.g. `com.1password.1password`), **name**, **window title**, and **process ID**. This requires the Screen Recording and Accessibility permissions the app asks for on first launch. If those permissions aren't granted or the API fails, it falls back to running an AppleScript that asks System Events for the frontmost process name and bundle ID (no window title in that case).

The active window is polled every 500ms during recording to detect app switches.

### Getting the browser URL

If the active app is a known browser (Safari, Chrome, Firefox, Edge, Brave, Arc, Opera — matched by bundle ID), Nimbus runs a browser-specific AppleScript to extract the URL of the active tab. For example, Safari's script is:

```applescript
tell application "Safari"
  set currentTab to current tab of window 1
  set tabUrl to URL of currentTab
  set isPrivate to private browsing of window 1
  return tabUrl & "|PRIVATE|" & isPrivate
end tell
```

Chrome/Brave/Edge use a similar script via their app names. Safari returns the private browsing flag directly. For Chrome-family browsers, a separate AppleScript checks `mode of window 1` for `"incognito"`. Firefox URL tracking is not implemented (returns empty).

URL results are cached for 500ms to avoid hammering AppleScript. The URL is polled every 1s with a 2s timeout per script execution.

### The privacy check itself

Once the engine has the active app info and the URL (if applicable), it passes them to `checkPrivacy()` which runs these checks in order, short-circuiting on the first block:

1. **Password manager detection** — Does the app's bundle ID contain any of these substrings (case-insensitive): `1password`, `lastpass`, `bitwarden`, `dashlane`, `keeper`, `keepass`, `enpass`, `roboform`, `nordpass`, `keychain`. This is a substring match, not an exact match, so `com.1password.1password` and `com.agilebits.onepassword7` would both match on `1password`.

2. **Default blocked apps** — Is the bundle ID in the hardcoded blocklist of 11 apps (the password managers above plus `com.apple.systempreferences`, `com.apple.Passwords`, etc.). This is an exact bundle ID match.

3. **User-blocked apps** — Is the bundle ID in the user's custom blocklist. Exact match. Persisted in SQLite (`user_blocked_apps` setting key) and synced from the renderer via IPC.

4. **Private browsing** — Is the `isPrivateBrowsing` flag true (from the AppleScript above), or does the URL match private browsing patterns (`about:privatebrowsing`, `chrome://newtab?incognito`, `edge://newtab?inprivate`).

5. **Default blocked URLs** — Does the URL or its domain match any of the hardcoded patterns like `*.bank.*`, `*.coinbase.com`, `*patient*portal*`. Patterns use wildcard matching where `*` becomes `.*` in regex, tested against both the full URL and the extracted domain.

6. **User-blocked URLs** — Same wildcard matching against user-added patterns. Persisted in SQLite (`user_blocked_urls` setting key) and synced from the renderer via IPC.

7. **Sensitive window title** — Does the window title match regex patterns like `/password/i`, `/2fa/i`, `/credit.*card/i`. If yes, it logs to console but does **not** block. This is intentional — too many false positives (e.g. a "Change Password" link on any settings page).

If any of checks 1-6 return blocked, the capture function returns immediately. No screenshot is taken. No image data exists. The block is counted in statistics and the UI is notified via IPC so it can show a privacy indicator.

### What "blocked" means concretely

The capture flow in `engine.ts` is: get active window → get URL → **run privacy check** → take screenshot → save to disk. The privacy check is at line 153, the screenshot is at line 172. When a check fails, the function `return`s at line 166 — execution never reaches the screenshot call. There is no image data to delete because it was never created.

---

## What Works

### Password Manager Blocking
Captures are automatically blocked when any of these apps are in the foreground: 1Password, LastPass, Bitwarden, Dashlane, Keeper, KeePass, Enpass, RoboForm, NordPass, and macOS Keychain/Passwords.

**Impact:** Users are protected from accidentally recording passwords and credentials.

### Sensitive URL Blocking
Captures are automatically blocked when the browser is on known sensitive sites:
- Banking (e.g. any URL containing "bank" or "banking")
- Crypto exchanges (Coinbase, Binance, Kraken)
- Healthcare portals (patient portals, MyHealth, Epic)
- Finance tools (Mint, Wealthfront, Betterment)

**Impact:** Financial and health data is never captured by default.

### Private Browsing Detection
Captures are blocked when the user is in a private/incognito window in Safari, Chrome, Brave, or Edge.

**Impact:** Content the user explicitly chose to browse privately is never recorded.

### Early Blocking
All privacy checks run before a screenshot is taken. Blocked content never touches disk or gets uploaded.

**Impact:** Sensitive data doesn't exist in local storage or the cloud, even temporarily.

---

## Previously Broken — Now Fixed

### Custom Blocked Apps — FIXED
Users can add apps to the blocklist in Settings. The renderer now calls IPC (`capture:add-blocked-app` / `capture:remove-blocked-app`) to sync changes to the main process in real time. Blocklists are persisted in SQLite (`user_blocked_apps` key) and restored on app startup via `loadBlocklistsFromStorage()`. The renderer hydrates its store from the main process on launch.

**Limitation:** The app picker only offers a hardcoded list of 11 common apps (see "User-blockable apps" below). Users cannot block arbitrary apps. See "Future: Custom App Selection" for proposed approaches.

### Custom Blocked URLs — FIXED
Same fix as blocked apps. The renderer calls IPC on add/remove, blocklists are persisted in SQLite (`user_blocked_urls` key), and the renderer hydrates from the main process on startup.

### Sensitive Content Detection Toggle — REMOVED
The non-functional toggle has been removed from the Settings UI and the Zustand store. The underlying detection logic in `privacy-filter.ts` still runs and logs sensitive window titles, but there is no misleading UI toggle. This feature is tracked in `docs/development-roadmap.md` for future implementation with a smarter approach (whitelist/exception mechanism to reduce false positives).

### Data Retention Setting — FIXED
The renderer's `retentionDays` setting is now synced to SQLite's `cleanup_after_days` via the `storage:set-retention-days` IPC channel. The retention value is hydrated from SQLite on startup. Pre-deletion notifications warn users 10 days before captures expire (throttled to once per 24 hours). Users can "Renew" captures to extend retention via a `retention_renewed_at` column. The cleanup job now also calls `DELETE /captures/expired` on the backend to remove cloud data (PostgreSQL + S3) before deleting locally — if the backend call fails, local deletion is skipped and retried next cycle.

---

## Architecture (How It's Wired)

The app has two separate processes:

1. **Main process** — runs the capture engine and privacy filter (Node.js)
2. **Renderer process** — runs the Settings UI (React)

Both sides are connected via IPC. When the user changes a privacy setting in the renderer:
1. The Zustand store is updated (for UI state)
2. An IPC call syncs the change to the main process (for enforcement)
3. The main process persists the change in SQLite (for restart survival)

On app startup, the renderer hydrates its store from the main process (SQLite → IPC → Zustand), ensuring the UI always reflects what the engine is actually enforcing.

---

## Risk Summary

| Issue | Status | Resolution |
|-------|--------|------------|
| Custom blocked apps | **Fixed** | IPC sync + SQLite persistence + startup hydration |
| Custom blocked URLs | **Fixed** | IPC sync + SQLite persistence + startup hydration |
| Sensitive content toggle | **Removed** | Toggle removed from UI; tracked in roadmap for future smart implementation |
| Data retention | **Fixed** | Setting synced to SQLite, pre-deletion notifications, cloud-side deletion |
| Default protections | **Working** | All users benefit from built-in blocklists |

All previously broken privacy features are now functional. See [IMPLEMENTATION-SPEC.md](IMPLEMENTATION-SPEC.md) for full technical details.

---

## Blocked Apps Reference

### Always blocked (hardcoded defaults)

These apps are blocked automatically. Users cannot unblock them.

| App | Bundle ID | Why |
|-----|-----------|-----|
| 1Password | `com.1password.1password` | Password manager |
| 1Password (older) | `com.agilebits.onepassword7` | Password manager |
| 1Password Browser Extension | `com.1password.browser-extension` | Password manager |
| LastPass | `com.lastpass.lastpass` / `com.lastpass.LastPass` | Password manager |
| Bitwarden | `com.bitwarden.desktop` | Password manager |
| Dashlane | `com.dashlane.dashlane` | Password manager |
| Keychain Access | `com.apple.keychainaccess` | System credential store |
| KeePassX | `com.keepassx.keepassx` | Password manager |
| KeePassXC | `org.keepassxc.keepassxc` | Password manager |
| Enpass | `com.enpass.enpass` | Password manager |
| System Preferences | `com.apple.systempreferences` | May show Security pane |
| Passwords (macOS) | `com.apple.Passwords` | System password manager |

In addition, **substring detection** catches any app whose bundle ID contains: `1password`, `lastpass`, `bitwarden`, `dashlane`, `keeper`, `keepass`, `enpass`, `roboform`, `nordpass`, or `keychain` — covering variants not in the exact list above.

### User-blockable apps (picker list)

These are the apps available in the Settings → Blocked Apps → "Add App" dialog. This is a hardcoded list in `src/renderer/components/settings/BlockedAppsList.tsx`:

| App | Bundle ID |
|-----|-----------|
| Safari | `com.apple.Safari` |
| Google Chrome | `com.google.Chrome` |
| Firefox | `org.mozilla.firefox` |
| Microsoft Edge | `com.microsoft.edgemac` |
| Notes | `com.apple.Notes` |
| Mail | `com.apple.mail` |
| Slack | `com.tinyspeck.slackmacgap` |
| Microsoft Teams | `com.microsoft.teams` |
| Zoom | `us.zoom.xos` |
| Terminal | `com.apple.Terminal` |
| iTerm2 | `com.googlecode.iterm2` |

### Blocked URL patterns (hardcoded defaults)

| Category | Patterns |
|----------|----------|
| Banking | `*.bank.*`, `*.banking.*`, `*online*banking*` |
| Crypto | `*.coinbase.com`, `*.binance.com`, `*.kraken.com` |
| Healthcare | `*.myhealth.*`, `*patient*portal*`, `*.epic.com` |
| Finance | `*.mint.com`, `*.personalcapital.com`, `*.wealthfront.com`, `*.betterment.com` |

Users can add custom URL patterns via Settings using the same wildcard syntax.

---

## Future: Custom App Selection

Currently users can only block apps from a hardcoded list of 11 common apps. This is a significant limitation — a user who wants to block a medical app, HR tool, or niche productivity app has no way to do so.

### Approaches

#### 1. Recently captured apps (recommended first step)

The capture engine already records the bundle ID and app name for every capture in the local SQLite `captures` table. The picker could query for distinct `(bundle_id, app_name)` pairs from recent captures and offer them as choices.

**Pros:** Zero new dependencies, data already exists, shows only apps the user actually uses (relevant list).
**Cons:** Only shows apps that have been recorded at least once — can't proactively block an app before it's ever captured.

**Implementation:** New IPC channel `capture:get-recent-apps` → query `SELECT DISTINCT app_bundle_id, app_name FROM captures ORDER BY timestamp DESC` → deduplicate → return to renderer as picker options.

#### 2. List running applications

Use macOS APIs to get currently running apps. Electron can access this via `SystemPreferences` or by shelling out to `osascript`:

```applescript
tell application "System Events"
  set appList to every application process whose background only is false
  repeat with proc in appList
    set appName to name of proc
    set appId to bundle identifier of proc
  end repeat
end tell
```

**Pros:** Shows apps the user has open right now — intuitive "block what I see" mental model.
**Cons:** Only shows currently running apps, not all installed apps. Requires accessibility permission (already granted).

#### 3. Scan /Applications folder

Read `.app` bundles from `/Applications` and `~/Applications`, extract bundle IDs from each app's `Info.plist`.

**Pros:** Complete list of all installed apps.
**Cons:** Slow scan (hundreds of apps), noisy list (includes system utilities users won't care about), requires parsing plists.

#### 4. Manual bundle ID entry

Add a text input to the dialog where users can type an app name or bundle ID directly.

**Pros:** Covers every possible app, simple to implement.
**Cons:** Users don't know bundle IDs. Would need a "how to find bundle ID" helper or auto-detect from app name.

#### 5. "Block this app" during recording

Add a button to the floating recorder panel that blocks whatever app is currently in the foreground. The engine already knows the active app's bundle ID and name.

**Pros:** Most intuitive UX — user sees something sensitive, clicks "block this", done. No searching or picking needed.
**Cons:** Only works during an active recording session. Requires UI addition to the floating panel.

### Recommended approach

Combine **option 1 (recently captured apps)** and **option 5 ("block this app" button)** for the best coverage:
- Option 1 lets users retroactively block apps they've already recorded
- Option 5 lets users block apps in real time during recording
- Together they cover "I recorded something I shouldn't have" and "I'm about to record something I shouldn't"
- Keep the hardcoded common apps list as a fallback for first-time users with no capture history
