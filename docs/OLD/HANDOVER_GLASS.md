# Liquid Glass Handover Prompt

**Date:** 2026-02-04
**Status:** Phase 3 (Component UI Updates) Pending

## Context for the Next Agent

### What is Nimbus?
Nimbus is a privacy-focused screen recording and productivity desktop app built with **Electron + React + TypeScript**. It features a modern, dark-mode UI with a "floating" recording widget and a main dashboard.

### The Mission: Liquid Glass
We are implementing a native macOS "frosted glass" effect (Liquid Glass) to give the app a premium, native feel. This replaces the standard solid dark background with a translucent, blurred material that shows the desktop/windows behind it.

### The Forked Library (`electron-liquid-glass`)
We are using a **custom local fork** of the `electron-liquid-glass` library, located in `./electron-liquid-glass`.
**Why?** The original npm package is unmaintained and does not support Electron 28+. We patched the C++ code to support Electron 40+ (using `napi_get_value_int64` instead of deprecated V8 APIs).
**Important:** Do NOT try to `npm install` the public package. We must use the local version defined in `package.json` as `"electron-liquid-glass": "file:./electron-liquid-glass"`.

---

The hard capability work is **DONE**.
- The native C++ module (`electron-liquid-glass`) is compiled and working.
- The IPC bridge is solid (we fixed a tricky Webpack dynamic require issue).
- The CSS foundation (`.glass-mode` class, utility classes) is in place.

**Your Goal:** Update the React components to actually *use* the new CSS classes so the glass effect is visible. Currently, the window is transparent, but the React components have solid backgrounds sitting on top of it.

## Resources
- **Reference Doc:** Read `docs/LIQUID-GLASS.md` FIRST. It details the fork architecture and build requirements.
- **System Overview:** `docs/SYSTEM-OVERVIEW.md` describes the broader app structure.
- **Current Task:** `docs/TASK_STATUS.md` (copy of the active task list).
- **Plan:** `docs/IMPLEMENTATION_PLAN.md` (copy of the architectural plan).

## Critical Files Map (The Glass Stack)

| Level | File | Role | Status |
|-------|------|------|--------|
| **Native** | `electron-liquid-glass/` | Forked C++ module | ✅ Built & working |
| **Main** | `src/main/liquid-glass.ts` | Logic wrapper, platform guards | ✅ Implementation complete |
| **Main** | `src/main/ipc-handlers.ts` | IPC bridge (Static imports critical!) | ✅ Fixed & working |
| **Preload** | `src/preload/index.ts` | Secure API exposure | ✅ Types added |
| **Renderer** | `src/renderer/hooks/useGlassMode.ts` | Application state & HTML class injection | ✅ Working |
| **CSS** | `src/renderer/styles/globals.css` | visual design & fallbacks | ✅ Defined, needs usage |
| **UI** | `src/renderer/components/**/*.tsx` | **The Implementation Gap** | 🚧 NEEDS UPDATE |

## Architecture Decisions & "Why"

1.  **Why a local fork?**
    - The original library didn't support Electron 28+. We patched it for Electron 40+ compatibility.
    - Located in `./electron-liquid-glass`.

2.  **Why static imports in IPC?**
    - **Gotcha:** We initially used dynamic `require()` in `ipc-handlers.ts`. It failed in the Webpack production build.
    - **Fix:** Switched to top-level `import { ... } from './liquid-glass'`. check `src/main/ipc-handlers.ts` to see this pattern.

3.  **Why CSS classes?**
    - We use `.glass-mode` on the `<html>` tag.
    - This allows automatic fallback. If the class isn't there, the standard CSS variables (`--background`) remain opaque.
    - We prefer this over React conditional rendering to avoid complex prop drilling.

## Instructions for Next Session
1. **Read `docs/LIQUID-GLASS.md`** & **`docs/Product_spec.md`** (Section 9 for UI specs).
2. **Start the app** (`npm run dev`) and observe/verify glass state.
3. **Execute "Phase 3: Component Updates"**:
   - Go through the list below and replace solid background classes (e.g., `bg-background`, `bg-card`) with glass utilities (`glass-bg`, `glass-card`).
   
   **Target Files:**
   - [ ] `src/renderer/components/layout/AppLayout.tsx` (Main container)
   - [ ] `src/renderer/components/layout/AppSidebar.tsx` (Navigation)
   - [ ] `src/renderer/components/layout/Titlebar.tsx` (Window drag area)
   - [ ] `src/renderer/components/ui/card.tsx` (Common card component)
   - [ ] `src/renderer/components/floating/FloatingPanel.tsx` (Recording widget)

4. **Verify**:
   - Test on macOS (glass visible).
   - Test fallback (force `isGlassSupported` to false in main process).

## Technical Gotchas (Do Not Ignore)
- **Webpack & IPC:** Do NOT change the static import of `liquid-glass` in `src/main/ipc-handlers.ts` back to a dynamic `require()`. It breaks the build.
- **Native Module:** If you see "module not found" errors, run `npm run rebuild`.
- **CSS Variables:** The glass opacity is controlled in `src/renderer/styles/globals.css`. Tweak `--glass-opacity` there if the text contrast is poor.
