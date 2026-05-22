# Order: 5
# Depends on: ALL other tasks across ALL categories (Documentation, UX & Polish, Build & Distribution, Security, Legal & Compliance, Testing, Infrastructure, Code Fixes, Observability)
# Parallel group: None (this is the final gate)

## Summary
Comprehensive manual QA checklist that must pass before shipping. Covers every user-facing feature, integration, and stability scenario.

## Why This Matters
This is the last gate before the product reaches users. Every bug that slips through here becomes a first impression. A crash during first recording, a broken MCP integration, or a privacy filter bypass are not just bugs -- they are trust-breaking events that will define the product's reputation. This checklist ensures systematic coverage of all critical paths. No shortcut: every item must be manually verified by a human tester on a real macOS machine.

## Current State

**This checklist does not yet exist.** It is a new artifact that aggregates test scenarios across the entire product surface.

**Key test surfaces:**
- Desktop app (Electron): capture, AI, sync, privacy, settings, UI
- Cloud backend (AWS Lambda): API, auth, sync endpoints, MCP handlers
- MCP server (npm package): tool execution, error handling, Claude Desktop integration
- Database (SQLite local + PostgreSQL cloud): data integrity, sync consistency

**Test environment requirements:**
- macOS 13+ (Ventura or later), ideally also macOS 26 for Liquid Glass testing
- Both Apple Silicon and Intel Mac (if available)
- Active internet connection (for sync/cloud tests)
- Separate "offline" test (airplane mode or network disconnect)
- Claude Desktop installed (for MCP tests)
- A clean macOS user account or freshly installed app (for first-run tests)

## Steps

Execute every checkbox below. Mark each as passed or failed. Any failure blocks launch until resolved.

---

### Installation & Setup

- [ ] **Fresh install on clean macOS**: Download DMG, drag to Applications, app launches without errors
- [ ] **Gatekeeper/notarization**: App opens without "cannot be verified" warning (requires notarization task complete)
- [ ] **Onboarding flow completes**: All 6 steps (Welcome, Permissions, Account, Privacy, Privacy Questions, Ready) complete without errors
- [ ] **Screen Recording permission**: Prompt appears, links to correct System Settings pane, app detects grant
- [ ] **Accessibility permission**: Prompt appears, links to correct System Settings pane, app detects grant
- [ ] **Permission denial handling**: Denying Screen Recording shows error message and blocks Continue button
- [ ] **Account creation via email**: Email + password registration works, user is logged in after creation
- [ ] **Account creation via Google OAuth**: OAuth popup opens, authentication completes, user is logged in
- [ ] **Onboarding does not repeat**: After completion, restarting the app goes directly to Dashboard
- [ ] **App icon**: Correct Nimbus icon appears in Dock, Finder, and Activity Monitor (not default Electron icon)
- [ ] **Tray icon**: Menu bar tray icon appears on launch with correct icon

---

### Core Recording

- [ ] **Start recording from Dashboard**: Click Start button, floating panel appears, captures begin
- [ ] **Start recording from Cmd+Shift+R**: Global shortcut works from any app, recording starts
- [ ] **Start recording from tray icon**: Right-click tray -> Start Recording works
- [ ] **Captures are generated**: After starting recording, verify captures exist (check floating panel counter or local SQLite)
- [ ] **Periodic captures at configured interval**: Default 5s interval produces captures at ~5s intervals (verify timestamps)
- [ ] **Event-driven captures**: Click and keypress triggers generate additional captures (requires Accessibility permission)
- [ ] **App switch detection**: Switching between apps triggers a capture
- [ ] **AI analysis runs after 30s**: After 30 seconds of recording, the floating panel shows AI understanding text
- [ ] **AI analysis updates over time**: Subsequent AI calls refine the understanding (check floating panel text changes)
- [ ] **AI question generation**: If in "curious" mode, AI may ask a clarification question (visible in floating panel or Questions page)
- [ ] **Pause recording**: Pause button/action stops captures but does not end the session
- [ ] **Resume recording**: Resume after pause restarts captures in the same session
- [ ] **Stop recording**: Stop ends the session, Prompt B runs, tasks and platforms are extracted
- [ ] **Prompt B output**: After stopping, verify tasks appear (Dashboard or Workflows page shows extracted tasks)
- [ ] **Floating recorder panel**: Appears on start (bottom-right, 360x280px, always-on-top), shows timer and status, hides on stop
- [ ] **Tray icon state**: Tray icon reflects recording state (different icon or color when recording vs. idle)
- [ ] **Duplicate detection**: Capturing the same static screen produces only one capture (not duplicates every 5s)

---

### Privacy

- [ ] **Default blocked apps**: Password managers (1Password, Bitwarden, KeePassXC, etc.) are auto-blocked by bundle ID
- [ ] **Custom blocked app**: Add a custom app to the blocked list in Settings -> Privacy. Start recording. Open that app. Verify: no captures while that app is focused.
- [ ] **Remove blocked app**: Remove the custom app from blocked list. Verify: captures resume when that app is focused.
- [ ] **Default blocked URLs**: Banking, crypto, healthcare URL patterns are blocked by default
- [ ] **Custom blocked URL pattern**: Add a custom URL pattern (e.g., `*.example.com`). Navigate to a matching URL. Verify: capture is skipped.
- [ ] **Private browsing detection**: Open a private/incognito browser window. Verify: no captures while that window is focused.
- [ ] **Sensitive window titles**: Open a window with "password" or "login" in the title. Verify: it is logged but NOT blocked (captures still occur).
- [ ] **Privacy settings persist**: Restart the app. Verify: all blocked apps and blocked URLs lists are unchanged.

---

### Sync & Cloud

- [ ] **Captures sync to S3**: After stopping a recording, verify captures upload to S3 (check sync status in app or backend logs)
- [ ] **Workflow metadata syncs**: Workflow record appears in PostgreSQL after sync (verify via MCP search or Prisma Studio)
- [ ] **Analyses sync**: AI analysis records sync to PostgreSQL
- [ ] **Tasks and platforms sync**: Extracted tasks and platforms from Prompt B sync to PostgreSQL
- [ ] **Sync timing**: Sync runs within 5 seconds of going online (or after recording completes)
- [ ] **Batch upload**: A recording with >50 captures syncs in batches (verify no timeout or failure)
- [ ] **Offline resilience**: Disconnect from internet. Record a session. Reconnect. Verify: all captures and metadata sync after reconnection.
- [ ] **No data loss after offline period**: Compare local capture count with cloud capture count after sync completes
- [ ] **Sync retry on failure**: Simulate a backend 500 error (if possible). Verify: sync retries with exponential backoff.
- [ ] **Concurrent upload**: Verify sync handles 5 concurrent S3 uploads without errors (check for timeout issues)

---

### MCP & Search

- [ ] **Generate API key**: Settings -> Account -> MCP API Key -> Generate. Key is displayed. Copy works.
- [ ] **API key shown only once**: After navigating away and back, the key is hidden (only hash stored).
- [ ] **Revoke and regenerate**: Generate a new key. Verify: the old key no longer works (401 from MCP server).
- [ ] **Configure MCP in Claude Desktop**: Add config to `claude_desktop_config.json` with the generated key. Restart Claude Desktop. Verify: Nimbus tools appear.
- [ ] **nimbus_search_tasks**: Ask Claude "Search for my tasks about [topic]". Verify: results return with task names, descriptions, confidence scores.
- [ ] **nimbus_get_task**: Ask Claude to get details on a specific task by ID. Verify: full task details including platforms, subtasks returned.
- [ ] **nimbus_search_platforms**: Ask Claude "What platforms do I use?". Verify: platforms returned with knowledge summaries.
- [ ] **nimbus_get_platform**: Ask Claude to get platform details by ID. Verify: full platform info with linked tasks.
- [ ] **nimbus_search_workflows**: Ask Claude "Find my recent workflows". Verify: workflow list returned with status and task counts.
- [ ] **nimbus_get_workflow_steps**: Ask Claude for step-by-step details of a workflow. Verify: execution steps with descriptions returned.
- [ ] **nimbus_search_analyses**: Ask Claude to search analysis text. Verify: matching analyses returned with understanding and confidence.
- [ ] **nimbus_ask_user**: Ask Claude to ask the user a question. Verify: question appears in the Nimbus Questions page. Answer in the app. Verify: Claude can retrieve the answer via `nimbus_get_question_status`.
- [ ] **MCP error handling**: Use an invalid API key. Verify: clear error message (not a crash or hang).
- [ ] **MCP rate limiting**: Rapid sequential queries do not crash the server or backend.

---

### Chat

- [ ] **Send message**: Type a message in the chat input, send it. Verify: response appears.
- [ ] **Response with references**: If the response references workflows or tasks, verify clickable reference chips appear.
- [ ] **Chat history persistence**: Close and reopen the app. Verify: previous chat messages are still visible.
- [ ] **Multiple chat sessions**: Start a new chat session. Verify: previous session is accessible from the chat history panel.
- [ ] **Empty chat state**: New user with no chats sees a welcome/help message (not a blank page).
- [ ] **Long messages**: Send a very long message (500+ characters). Verify: UI handles it without layout breaking.

---

### Settings

- [ ] **Capture frequency slider**: Change from default 5s to 3s. Start recording. Verify: captures come in at ~3s intervals. Change to 10s. Verify: ~10s intervals.
- [ ] **Capture frequency persists**: Change frequency, restart app, verify the setting is preserved.
- [ ] **Event toggles**: Toggle off click capture. Start recording, click around. Verify: no click-triggered captures (only periodic).
- [ ] **Event toggles persist**: Restart app, verify toggles are in the same state.
- [ ] **Blocked apps list persists**: Add a blocked app. Restart. Verify: it is still in the list.
- [ ] **Blocked URLs list persists**: Add a blocked URL pattern. Restart. Verify: it is still in the list.
- [ ] **Data retention setting**: Change the retention period. Verify: the setting persists across restart. (Actual cleanup verification requires waiting or time manipulation.)
- [ ] **Question mode setting**: Change from "curious" to "silent". Start recording. Verify: no AI questions are generated. Change to "off". Verify: no AI processing at all during recording. Persists across restart.
- [ ] **API key generation**: Generate an API key. Verify: it displays in the UI. Verify: it works with the MCP server (cross-reference MCP tests).
- [ ] **Password change**: Change password via Settings -> Account -> Change Password. Log out. Log in with new password. Verify: success.
- [ ] **Password validation**: Try passwords < 8 chars. Verify: error message "New password must be at least 8 characters".
- [ ] **Password mismatch**: Enter different passwords in "New Password" and "Confirm Password". Verify: error message.

---

### Stability & Performance

- [ ] **1-hour recording session**: Start recording and leave running for 1 hour. Verify: no crash, no freeze, no UI unresponsiveness.
- [ ] **Memory bounded during recording**: Monitor memory in Activity Monitor during a 30-minute recording. Verify: memory does not grow unboundedly (should stabilize, not continuously increase).
- [ ] **CPU usage reasonable**: During recording, CPU usage for Nimbus processes stays under 30% average (spikes during AI calls are acceptable).
- [ ] **Recovery after force-quit**: Force-quit the app (kill process) during an active recording. Relaunch. Verify: app starts cleanly without corruption or crash loop.
- [ ] **Recovery after system sleep**: Put Mac to sleep during recording. Wake up. Verify: recording resumes or can be manually restarted without errors.
- [ ] **All keyboard shortcuts functional**: Test each shortcut: Cmd+K, Cmd+1, Cmd+2, Cmd+3, Cmd+4, Cmd+,, Cmd+Shift+R, Cmd+[, Cmd+]. All work from any page.
- [ ] **Command palette**: Cmd+K opens the palette. Typing filters commands. Selecting a command navigates or executes the action.
- [ ] **Sidebar navigation**: All sidebar items navigate to the correct page. Active page is highlighted.
- [ ] **Sidebar toggle**: If Cmd+B toggles sidebar, verify it works. If not, verify sidebar is always visible.
- [ ] **Account deletion**: Settings -> Account -> Delete Account. Verify: confirmation dialog appears. Confirm deletion. Verify: user is logged out, all local data is cleared, cloud data is removed (verify via backend/database).
- [ ] **Data retention cleanup**: If testable, verify that synced captures older than the retention period (default 30 days) are cleaned up during the 6-hour cleanup cycle.
- [ ] **Liquid Glass rendering** (macOS 26 only): If testing on macOS 26, verify translucent window effects render correctly on both the main window and floating panel. Text is readable. No visual glitches.
- [ ] **Vibrancy fallback** (pre-macOS 26): On older macOS, verify the vibrancy fallback (`'under-window'`) renders correctly. No transparent/broken windows.

---

### Cross-Cutting Concerns

- [ ] **No console errors**: Open DevTools during normal usage. Verify: no red errors in the console (warnings are acceptable but should be minimal).
- [ ] **No unhandled promise rejections**: Check for "Unhandled Promise Rejection" in console during all test scenarios above.
- [ ] **Correct app version**: Settings -> Account -> About shows the correct version number matching `package.json`.
- [ ] **All internal links work**: Support email link is clickable. Any in-app documentation links work.
- [ ] **Accessibility basics**: Tab navigation works through major UI elements. Screen reader announces page titles and button labels (basic a11y, not full audit).

---

## Verification
1. Every checkbox above is marked as passed.
2. Any failed items have a linked issue/bug report with reproduction steps.
3. All critical failures (crashes, data loss, privacy bypass, auth bypass) are resolved before launch.
4. Non-critical failures (cosmetic issues, minor UX problems) are documented and prioritized for post-launch.
5. The tester signs off: "QA checklist passed on [date] on macOS [version] with Nimbus [version]."

## Estimated Effort
8-12 hours (full manual QA pass across all scenarios; requires a dedicated tester with access to a clean macOS environment, Claude Desktop, and internet connectivity. Some scenarios like the 1-hour stability test run in real-time.)
