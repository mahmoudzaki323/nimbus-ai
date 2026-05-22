# Order: 1
# Depends on: None
# Parallel group: All other Order 1 code fixes
# Status: COMPLETED

## Summary
Replace hardcoded MOCK_SCREENS in CaptureSettings with real Electron display data via IPC.

## Why This Matters
The screen selection dropdown in Settings currently shows fake data ("Built-in Display", "External Monitor") regardless of the user's actual setup. Users with multiple monitors cannot select which screen to record. Users with a single display see a confusing dropdown with two non-existent options. This is a visible, user-facing lie in the settings UI.

## Implementation (Completed)

### Files Changed

1. **`src/main/ipc-handlers.ts`** — Added `screens:get-all` IPC handler using Electron `screen.getAllDisplays()`. Added `display-added` and `display-removed` event listeners that emit `screens:changed` to all renderer windows.

2. **`src/preload/index.ts`** — Added `screens` namespace with `getAll()` and `onChanged()` methods.

3. **`src/preload/index.d.ts`** — Added `ScreenInfo` type and `ScreensAPI` interface. Added `screens` to `NimbusAPI`.

4. **`src/renderer/components/settings/CaptureSettings.tsx`** — Removed `MOCK_SCREENS` entirely. Component now fetches real displays on mount via `window.api.screens.getAll()`, listens for `screens:changed` events to auto-refresh, validates stored `selectedScreen` against real display IDs (resets to primary if stale), hides the screen selection card when only one display is connected, and pushes `selectedDisplayId` to the capture engine via `updateConfig`.

5. **`src/main/capture/types.ts`** — Added `selectedDisplayId: number | null` to `CaptureConfig` and `DEFAULT_CAPTURE_CONFIG`.

6. **`src/main/capture/engine.ts`** — `performCapture()` now passes `config.selectedDisplayId` to `captureScreen()`, which already supported an optional `displayId` parameter.

### Design Decisions

- **Screen selection card hidden with single monitor**: Rather than showing a disabled dropdown with one option, the card is hidden entirely. This reduces visual noise for the majority of users who have one display.
- **"Primary Display" as default**: When no specific screen is selected (`selectedScreen === null`), the capture engine falls back to the primary display (existing behavior in `captureScreen()`).
- **Display ID as number**: Electron display IDs are numbers internally. The settings store keeps them as strings (matching the dropdown value), and they are converted to numbers when pushed to the capture engine config.
- **`captureScreen()` already supported multi-display**: The function accepted an optional `displayId` parameter and had display-matching logic — it was just never called with one.

## Verification
- Open Settings > Capture tab with a single monitor: screen selection card is hidden
- Open Settings > Capture tab with multiple monitors: dropdown lists all real displays with names, resolutions, and primary indicator
- Selecting a different display persists the choice across settings page navigation
- The selected display ID is pushed to the capture engine config (verify via `capture:get-config` IPC)
- Disconnect an external monitor: the dropdown updates automatically via `screens:changed` event; stale selection resets to primary
