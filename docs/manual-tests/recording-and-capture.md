# Recording & Capture — Manual Tests

> When to use: After changes to `src/main/capture/`, `src/main/recording-control.ts`,
> `src/main/floating-window.ts`, `src/main/power-monitor.ts`,
> `src/renderer/components/floating/`, `src/renderer/components/dashboard/DashboardPage.tsx`,
> or `src/renderer/components/layout/RecordingStatus.tsx`.

## Recording Lifecycle

- [ ] **Click the Record button on the Dashboard** — Recording starts, the floating panel appears in the top-right corner, and the Dashboard shows Pause/Stop controls.
- [ ] **Click Pause on the floating panel** — Captures stop, the floating panel shows a paused indicator, and the tray icon changes to the paused state.
- [ ] **Click Resume on the floating panel** — Captures resume and the floating panel returns to the recording state.
- [ ] **Click Stop on the floating panel** — Recording ends, the floating panel hides, and the Dashboard returns to the idle state.
- [ ] **Start/stop recording from the tray menu** — Right-click the tray icon and use Pause/Resume/End Task. Verify the floating panel and Dashboard reflect the change.
- [ ] **Start a recording without entering a name** — Verify a default timestamped name is assigned (e.g., "Workflow Mar 1, 3:45 PM") and appears in the Library after stopping.

## Floating Panel

- [ ] **Observe the floating panel during recording** — It appears as a compact pill (~180x44px) in the top-right, always on top of other windows.
- [ ] **Switch to a different macOS Space/desktop while recording** — The floating panel remains visible.
- [ ] **Trigger a question (set question mode to "interactive", record for 30+ seconds)** — The floating panel expands (~520x520px) showing the question card.
- [ ] **Answer or dismiss the question in the floating panel** — The panel shrinks back to compact mode.

## Capture Engine

- [ ] **Open Settings > Capture and adjust the capture frequency slider** — Change from default 3s to another value. Start recording and verify captures arrive at roughly the new interval.
- [ ] **Toggle "Capture on click" off in Settings > Capture** — Start recording, click around in apps, and verify no click-triggered captures appear (only periodic ones).
- [ ] **Toggle "Capture on keypress" off** — Start recording, type in a text editor, and verify no keypress-triggered captures appear.
- [ ] **Toggle "Capture on app switch" off** — Start recording, switch between apps, and verify no app-switch-triggered captures appear.
- [ ] **Leave the computer idle for 2+ minutes during recording** — Verify captures pause automatically. Move the mouse and verify captures resume.

## Privacy Filter

- [ ] **Open a password manager (e.g., 1Password) during recording** — Verify no captures are taken while it is the active window.
- [ ] **Add an app to the blocked list in Settings > Privacy** — Start recording, switch to that app, and verify captures are blocked.
- [ ] **Add a URL pattern to the blocked list in Settings > Privacy** — Start recording, visit a URL matching the pattern, and verify captures are blocked.
- [ ] **Visit a banking website (e.g., chase.com) during recording** — Verify the default blocked URL patterns catch it and no capture is saved.
- [ ] **Open a browser in private/incognito mode during recording** — Verify captures are blocked while the private window is focused.
- [ ] **Open a window with a sensitive title (containing "password" or "login")** — Verify it is blocked by the sensitive window title filter.
- [ ] **Remove an app from the blocked list** — Start recording, switch to that app, and verify captures are now taken.

## Power Management

- [ ] **Close the laptop lid (sleep) during recording** — Reopen and verify recording auto-resumes without crashing.
- [ ] **Lock the screen (Ctrl+Cmd+Q) during recording** — Unlock and verify recording resumes.
