# Order: 2
# Depends on: Knowledge of common issues from testing (Testing/01-* tasks), known failure modes from codebase review
# Parallel group: 02-mcp-setup-documentation, 02-user-setup-guide

## Summary
Create a troubleshooting guide covering the most common issues users will encounter, with step-by-step solutions for each.

## Why This Matters
No troubleshooting documentation exists. macOS screen capture apps have a notoriously high first-run failure rate due to permission requirements, Gatekeeper, and notarization. Without a troubleshooting guide, every user who hits a problem becomes a support ticket. A comprehensive troubleshooting doc can deflect the majority of support requests and reduce churn from users who give up at the first error.

## Current State

**No troubleshooting docs exist:**
- No `docs/TROUBLESHOOTING.md`
- No FAQ page
- No in-app help beyond the onboarding flow

**Known failure modes from codebase analysis:**

| Issue | Root Cause | Code Location |
|-------|-----------|---------------|
| App won't open (Gatekeeper) | Not notarized or user downloaded outside App Store | Build & Distribution tasks |
| Black screen capture | Screen Recording permission not granted | `src/main/capture/` |
| No captures on click/keypress | Accessibility permission not granted | `src/main/capture/` |
| AI analysis never runs | API key fetch failure, rate limit, or 3 consecutive failures (60s pause) | `src/main/ai/` |
| Sync not working | Offline, auth token expired, backend 5xx | `src/main/sync/` |
| MCP tools return no data | API key invalid/expired, no synced data, backend down | `packages/mcp-server/src/api-client.ts` |
| MCP server won't start | Node.js < 18, missing env var, bad config JSON | `packages/mcp-server/src/index.ts:660-672` |
| Password change fails | Supabase auth error | `src/renderer/components/settings/AccountSettings.tsx` |
| App crashes during recording | Memory leak, native module crash (better-sqlite3, sharp) | Various |

**Error handling patterns in codebase:**
- AI: 3 consecutive failures -> 60s pause, auth error -> refresh key, rate limit 429 -> backoff
- Sync: exponential backoff 1s-60s, max 5 retries, no retry on 401/400
- Privacy filter: layered checks, failures fail-open (capture proceeds)

## Steps

1. **Create `/Users/mahmoudabouzeid/Desktop/Nimbus/docs/TROUBLESHOOTING.md`** with the following issue-solution pairs:

2. **"App won't open" / Gatekeeper block:**
   - Symptom: macOS shows "Nimbus can't be opened because Apple cannot check it for malicious software" or "Nimbus is damaged and can't be opened."
   - Cause: App is not yet notarized, or was downloaded from an untrusted source.
   - Solution:
     1. Right-click (or Control-click) on Nimbus in Applications
     2. Select "Open" from the context menu
     3. Click "Open" in the confirmation dialog
     4. This only needs to be done once
   - Alternative: System Settings -> Privacy & Security -> scroll down to "Nimbus was blocked" -> click "Open Anyway"
   - Note: This issue will not occur once the app is properly notarized (see Build & Distribution tasks).

3. **"Recording shows black screen" / no screenshots captured:**
   - Symptom: Recording starts but all captures are black or empty.
   - Cause: Screen Recording permission not granted.
   - Solution:
     1. Open System Settings -> Privacy & Security -> Screen Recording
     2. Find Nimbus in the list and toggle it ON
     3. If Nimbus is not in the list, try starting a recording first (macOS adds the app on first capture attempt)
     4. Restart Nimbus after granting the permission
   - Note on macOS 14+: macOS may show a periodic "Nimbus is recording your screen" notification. This is expected behavior.

4. **"Nothing happens when I click Start Recording":**
   - Symptom: Click Start but no floating panel appears, no captures generated.
   - Cause: Accessibility permission not granted (needed for click/keypress detection).
   - Solution:
     1. Open System Settings -> Privacy & Security -> Accessibility
     2. Find Nimbus and toggle it ON
     3. Restart Nimbus
   - Additional check: Verify Screen Recording permission is also granted (both are required).

5. **"AI analysis not running" / no understanding in floating panel:**
   - Symptom: Recording works (captures appear) but the floating panel never shows AI analysis.
   - Possible causes:
     - First analysis does not run until 30 seconds after recording starts. Wait at least 30 seconds.
     - API key fetch failure: the app fetches an AI API key from the backend on startup (refreshed every 24 hours). If you are offline or the backend is unreachable, AI analysis will not work.
     - Rate limit: if Grok API returns 429, the app retries with backoff (1s, 2s, 4s). If 3 consecutive calls fail, AI pauses for 60 seconds.
   - Solution:
     1. Ensure you have internet connectivity
     2. Ensure you are logged in (Settings -> Account)
     3. Wait at least 30 seconds after starting a recording
     4. If the issue persists, restart the app to force an API key refresh
   - To verify: Check the app logs at `~/Library/Logs/nimbus/` (if logging is enabled).

6. **"Sync not working" / data not appearing in cloud:**
   - Symptom: Recordings exist locally but do not appear in MCP queries or on other devices.
   - Possible causes: offline, auth token expired, backend error.
   - Solution:
     1. Check internet connectivity
     2. Check login status in Settings -> Account (if logged out, log back in)
     3. The sync engine runs every 5 seconds when online. Wait a minute and check again.
     4. If you were offline during recording, data will sync automatically when connectivity returns.
   - Note: Sync uploads captures to S3 in batches of 50 with 5 concurrent uploads. Large sessions may take several minutes to fully sync.

7. **"MCP tools not returning data" in Claude Desktop:**
   - Symptom: Claude says it cannot find any tasks, workflows, or platforms.
   - Possible causes: invalid API key, no synced data, backend unreachable.
   - Solution:
     1. Verify you have at least one completed recording that has synced (check Nimbus app)
     2. Regenerate your API key: Settings -> Account -> MCP API Key -> Generate new key
     3. Update the key in `~/Library/Application Support/Claude/claude_desktop_config.json`
     4. Restart Claude Desktop (completely quit and reopen)
     5. Try a simple query: "Search for my tasks" to test connectivity

8. **"MCP server won't start" / Claude Desktop shows connection error:**
   - Symptom: Claude Desktop shows the Nimbus MCP server as disconnected or errored.
   - Solution:
     1. Verify Node.js is installed and version >= 18: `node --version`
     2. Verify the `NIMBUS_API_KEY` is set in the config file `env` block (not as a system env var)
     3. Verify the config JSON is valid (no trailing commas, proper quoting). Test: `cat ~/Library/Application\ Support/Claude/claude_desktop_config.json | python3 -m json.tool`
     4. If using a local build, verify the path to `dist/index.js` is absolute and correct
     5. Try running the server manually to see errors: `NIMBUS_API_KEY=your_key node /path/to/packages/mcp-server/dist/index.js`

9. **"App is using too much memory" during long recordings:**
   - Symptom: Activity Monitor shows Nimbus using >1GB of memory.
   - Cause: Long recording sessions accumulate screenshots in memory for AI processing.
   - Solution:
     1. For very long sessions (>1 hour), consider stopping and starting a new recording periodically
     2. The capture frequency setting (Settings -> General) affects memory usage. Increasing the interval from 5s to 10s halves the capture rate.
     3. Restart the app to reclaim memory

10. **"App won't start after a crash":**
    - Symptom: App crashes during recording and won't reopen cleanly.
    - Solution:
      1. Force-quit Nimbus from Activity Monitor if it is still running
      2. Reopen Nimbus -- it should recover automatically
      3. If the database is corrupted: the app stores data at `~/Library/Application Support/nimbus/nimbus.db`. In extreme cases, rename this file (to preserve it) and restart the app to create a fresh database. Synced data in the cloud is unaffected.

11. **Contact Support** section:
    - If none of the above solutions work, contact support@nimbusai.cloud
    - Include: macOS version, Nimbus version (Settings -> Account -> About), description of the issue, and steps to reproduce

## Verification
1. `/Users/mahmoudabouzeid/Desktop/Nimbus/docs/TROUBLESHOOTING.md` exists and renders correctly.
2. Each issue-solution pair is accurate based on the actual codebase behavior.
3. File paths and System Settings navigation instructions are correct for macOS 13+ (and macOS 26 where different).
4. Solutions are actionable -- each has numbered steps a user can follow.
5. Cross-linked from `docs/SETUP-GUIDE.md` and `docs/MCP-SETUP.md`.

## Estimated Effort
2-3 hours (requires validating each scenario against actual app behavior; some issues may only be discovered during QA).
