# Navigation & UI — Manual Tests

> When to use: After changes to `src/renderer/components/layout/`,
> `src/renderer/components/dashboard/`, `src/renderer/components/tasks/`,
> `src/renderer/components/chat/`, `src/renderer/pages/SettingsPage.tsx`,
> `src/renderer/components/settings/`, `src/renderer/components/onboarding/`,
> `src/renderer/hooks/`, `src/renderer/styles/`, `src/main/window-manager.ts`,
> `src/main/tray-manager.ts`, `src/main/tray-icons.ts`, `src/main/auto-updater.ts`,
> `src/main/liquid-glass.ts`, `src/main/app-menu.ts`, or `src/renderer/App.tsx`.

## Sidebar & Navigation

- [ ] **Click each sidebar item (Dashboard, Library, Chat, Questions, Settings)** — Verify navigation to the correct page and the active item is highlighted.
- [ ] **Use keyboard shortcuts (Cmd+1 for Dashboard, Cmd+2 for Library, Cmd+3 for Chat)** — Verify each shortcut navigates correctly.
- [ ] **Verify the sidebar recording status indicator** — Start a recording and verify it updates to show recording/paused state.
- [ ] **Verify the sync status indicator in the sidebar** — Check that it reflects the current sync state.

## Dashboard

- [ ] **View the Dashboard when not recording** — Verify the Record button is shown and stats cards display task/platform/question counts.
- [ ] **Click a stat card on the Dashboard** — Verify it navigates to the relevant page.
- [ ] **View the Dashboard during recording** — Verify it shows active recording controls (pause/stop) and live session info.

## Library (Tasks Page)

- [ ] **View the Library page** — Verify tasks are displayed with name, occurrence count, and platform tags.
- [ ] **Click on a task card** — Verify it opens the task detail view with executions, steps, and screenshots.
- [ ] **Search for a task by name** — Type in the search field and verify results filter correctly.
- [ ] **Use task filters (sort, platform filter)** — Verify filtering and sorting work.
- [ ] **View the Platforms tab** — Switch to the Platforms tab and verify platforms are listed with details and related tasks.
- [ ] **Click a screenshot in task detail** — Verify it opens in a lightbox. Press Escape to close.

## Chat

- [ ] **Open the Chat page and send a message** — Type a message and press Enter. Verify a response streams in.
- [ ] **Check chat history** — Open the history panel and verify past conversations are listed. Click one to restore it.
- [ ] **Verify reference cards in chat responses** — If the AI references a task or platform, verify clickable cards appear.

## Settings

- [ ] **Open Settings (Cmd+,)** — Verify the page opens with all tabs: General, Integrations, Capture, Privacy, Account.
- [ ] **Switch between all tabs** — Verify each tab loads its content without errors.

## Command Palette

- [ ] **Open command palette with Cmd+K** — Verify the palette opens with a search field.
- [ ] **Type a navigation command (e.g., "dashboard")** — Verify it appears in results and executing it navigates correctly.
- [ ] **Press Escape** — Verify the palette closes.

## System Tray

- [ ] **Verify the tray icon appears in the macOS menu bar** — It should show a state-appropriate icon.
- [ ] **Click the tray icon** — Verify the main window shows/focuses.
- [ ] **Right-click the tray icon** — Verify the context menu shows status, capture count, sync time, actions, and quit.
- [ ] **Click "Quit Nimbus" from the tray menu** — Verify the app quits cleanly.

## Window Behavior

- [ ] **Resize the main window** — Verify the layout responds correctly (no overflow or broken layout).
- [ ] **Enter fullscreen mode** — Verify the app works in fullscreen.
- [ ] **Verify Liquid Glass effect (macOS 26+)** — If supported, verify the translucent glass effect on the main window and floating panel.
- [ ] **Verify vibrancy fallback (older macOS)** — On unsupported versions, verify vibrancy or solid background.

## Onboarding

- [ ] **Launch the app with a fresh account** — Verify the 7-step onboarding dialog appears.
- [ ] **Step through all 7 onboarding steps** — Welcome, Permissions, Account, Blocked Apps, Questions & Capture, Data Disclosure, Ready. Verify each step renders and Next/Back buttons work.
- [ ] **Grant permissions during onboarding** — Verify the permission cards update to "granted".
- [ ] **Complete onboarding** — Click the final button and verify you are taken to the Dashboard.

## Auto-Updater

- [ ] **Verify update check on launch** — Check logs or the sidebar for an update check ~10 seconds after launch.
- [ ] **When an update is available** — Verify a notification/badge appears in the sidebar with the version and a "Download" button.
- [ ] **Download an update** — Click download and verify progress is shown. After completion, verify an "Install & Restart" button appears.
