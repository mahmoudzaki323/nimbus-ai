# Liquid Glass Integration Guide

## Overview
This document details the integration of native macOS "Liquid Glass" (background blur/vibrancy) into the Nimbus Electron app. The goal is a production-ready implementation that uses native macOS APIs where supported (macOS 14+ "Sonoma" and newer) and gracefully falls back to standard vibrancy or solid backgrounds on other platforms.

## Core Architecture

### 1. Native Module (`electron-liquid-glass`)
We use a **forked version** of `electron-liquid-glass` located in the root directory under `electron-liquid-glass/`.
- **Reason for fork:** We needed specific modifications for Electron 28+ compatibility and TypeScript definitions.
- **Integration:** It is installed as a file dependency in `package.json`:
  ```json
  "electron-liquid-glass": "file:./electron-liquid-glass"
  ```
- **Building:** The module uses `prebuildify` to generate prebuilt binaries for `darwin-arm64` and `darwin-x64`.

### 2. Main Process Implementation
- **Module:** `src/main/liquid-glass.ts`
  - Encapsulates all glass logic.
  - **Critical:** Uses safe imports (`require`) inside `try/catch` blocks to prevent crashes on non-macOS platforms.
  - **API:** `initLiquidGlass()`, `isGlassSupported()`, `applyGlassEffect()`.
- **IPC Handlers:** `src/main/ipc-handlers.ts`
  - **Fix:** Uses **static imports** (`import ... from './liquid-glass'`) at the top level.
  - **Issue:** Dynamic `require()` calls fail in production builds due to Webpack bundling. Do NOT revert to dynamic requires for the `liquid-glass` module in IPC handlers.
- **Window Management:**
  - `window-manager.ts`: Applies effect to the main window.
  - `floating-window.ts`: Applies effect to the floating recording panel.
  - **Event:** Effect is applied on `did-finish-load` to ensure the renderer is ready.

### 3. Renderer Process (CSS & UI)
The system uses a class-based approach to toggle transparency.

- **Initialization:** `src/renderer/hooks/useGlassMode.ts`
  - Checks support via IPC (`glass:is-supported`).
  - Adds `.glass-mode` class to the `<html>` element if supported.
- **CSS Architecture:** `src/renderer/styles/globals.css`
  - Defines CSS variables for glass opacity/blur.
  - **Utility Classes:**
    - `.glass-bg`: Transparent in glass mode, solid `var(--background)` otherwise.
    - `.glass-card`: Semi-transparent for cards.
    - `.glass-sidebar`: Specific transparency for the sidebar.
  - **Fallback:** If `.glass-mode` is NOT present, these classes revert to solid colors defined in standard CSS variables (macOS < 14, Windows, Linux).

## Implementation Status (Handover Point)

### Completed ✅
1. **Infrastructure:** Native module built and integrated.
2. **IPC:** Handlers (`is-supported`, `get-platform-info`) are working and tested.
3. **CSS System:** Globals variables and utility classes are defined.
4. **Hook:** `useGlassMode` is running and correctly adding the class to `<html>`.

### Pending (Next Steps) 🚧
The infrastructure works (the window is technically transparent), but **UI components have solid backgrounds** that block the effect.
The next phase ("Phase 3") is to update individual React components to use the new glass utility classes.

**Components to Update:**
- **Sidebar:** `AppLayout.tsx`, `AppSidebar.tsx` -> Apply `.glass-sidebar`
- **Main Content:** `AppLayout.tsx` (SidebarInset) -> Apply `.glass-bg`
- **Dashboards:** `DashboardPage.tsx`, `TasksPage.tsx` -> Apply `.glass-bg`
- **Cards:** `ui/card.tsx` -> Apply `.glass-card`
- **Floating Panel:** `FloatingPanel.tsx` -> Ensure transparent background.
- **Auth Pages:** `LoginForm.tsx`, etc. -> Apply `.glass-bg`.

## Development Workflows

### Running with Glass
```bash
npm run dev
```
If on macOS, you should see `[GlassMode] Glass mode enabled` in the console.

### verifying Fallback
To verify what Windows users see without switching machines:
1. Go to `src/main/liquid-glass.ts`.
2. Force `isGlassSupported()` to return `false`.
3. Restart the app.
4. Verify the UI looks correct (solid, opaque backgrounds).

## Troubleshooting
- **"Module not found"**: Ensure `electron-rebuild` has been run (`npm run rebuild`).
- **White background**: The window background color must be `#00000000` (transparent) in `BrowserWindow` config.
- **IPC Error**: Check `ipc-handlers.ts`. Ensure `liquid-glass` is imported statically.
