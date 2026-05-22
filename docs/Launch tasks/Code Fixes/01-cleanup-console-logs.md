# Order: 1
# Depends on: None
# Parallel group: All other Order 1 code fixes
# Status: COMPLETE

## Summary
Remove debug console.log and unnecessary console.warn statements from renderer code and replace with a gated debug utility.

## Why This Matters
Debug logging in production renderer code clutters the DevTools console, makes it harder to spot real errors, and can leak internal state information. While console statements in the main process are acceptable (they go to the app's log file), renderer console output is visible to any user who opens DevTools and looks unprofessional.

## Current State
Console statements found across renderer code (5 files):

**`src/renderer/hooks/useGlassMode.ts`** (3 console.log):
- Line 31: `console.log('[GlassMode] Glass API not available')`
- Line 41: `console.log('[GlassMode] Glass mode enabled')`
- Line 46: `console.log('[GlassMode] Glass not supported, using fallback')`

**`src/renderer/components/layout/AppSidebar.tsx`** (1 console.warn):
- Line 64: `console.warn('[AppSidebar] Failed to read fullscreen state', error)`

**`src/renderer/components/layout/Titlebar.tsx`** (1 console.warn):
- Line 43: `console.warn('[Titlebar] Failed to read fullscreen state', error)`

**`src/renderer/stores/chat-store.ts`** (11 console.warn, 1 console.log):
- Lines 136, 150, 162, 169, 188, 202, 210, 229, 237: `console.warn(...)` — chat store state validation warnings
- Line 618: `console.warn('[ChatStore] No persisted state found, starting fresh')`
- Line 640: `console.log(...)` — state restoration logging

**`src/renderer/stores/settings-store.ts`** (1 console.log):
- Line 381: `console.log(...)` — settings initialization logging

Total: ~17 statements across 5 files.

Note: The original estimate of "22+ console.log across 10+ component files" was checked and found to be inaccurate. The actual count is lower and concentrated in hooks and stores rather than components. Files like `FloatingPanel.tsx`, `PermissionsStep.tsx`, `DashboardPage.tsx`, `TasksPage.tsx`, `CaptureCard.tsx`, `CaptureDetail.tsx`, and `DangerZone.tsx` do NOT contain console statements.

## Steps

1. **Create a debug logger utility** (`src/renderer/lib/debug.ts`):
   ```ts
   const isDev = process.env.NODE_ENV === 'development'

   export const debug = {
     log: (...args: unknown[]) => {
       if (isDev) console.log(...args)
     },
     warn: (...args: unknown[]) => {
       if (isDev) console.warn(...args)
     },
     error: (...args: unknown[]) => {
       // Always log errors, even in production
       console.error(...args)
     },
   }
   ```

2. **Process `src/renderer/hooks/useGlassMode.ts`**:
   - Replace all 3 `console.log` calls with `debug.log` — these are informational and not needed in production
   - Import `debug` from `@/renderer/lib/debug`

3. **Process `src/renderer/components/layout/AppSidebar.tsx` and `Titlebar.tsx`**:
   - The `console.warn` in catch blocks for fullscreen state are reasonable error handlers
   - Replace with `debug.warn` — fullscreen state read failure is not critical and should not alarm users who open DevTools

4. **Process `src/renderer/stores/chat-store.ts`**:
   - The numerous `console.warn` calls are for state validation during hydration (persisted state recovery)
   - Replace all `console.warn` calls with `debug.warn`
   - Replace the `console.log` on line 640 with `debug.log`
   - Keep any `console.error` calls as-is (there may not be any, but check)

5. **Process `src/renderer/stores/settings-store.ts`**:
   - Replace `console.log` on line 381 with `debug.log`

6. **Do NOT modify `src/renderer/components/ui/`** — these are auto-generated shadcn components and should not be edited per CLAUDE.md rules.

7. **Do NOT remove `console.error` calls in catch blocks** — these are legitimate error reporting and should remain.

8. **Verify no new console statements were introduced** after the cleanup:
   ```bash
   grep -rn "console\.\(log\|warn\|debug\)" src/renderer/ --include="*.ts" --include="*.tsx" | grep -v "node_modules" | grep -v "components/ui/"
   ```
   The only remaining hits should be `console.error` in catch blocks and the `debug.ts` utility itself.

## Verification
- `grep -rn "console.log\|console.warn\|console.debug" src/renderer/ --include="*.ts" --include="*.tsx" | grep -v node_modules | grep -v components/ui/ | grep -v lib/debug.ts` returns zero results
- `console.error` calls in catch blocks are preserved
- In development mode (`npm run dev:renderer`), debug messages still appear in DevTools
- In production build (`npm run build`), debug messages are suppressed
- TypeScript compilation passes (`npm run typecheck`)

## Estimated Effort
2-3 hours (Debug utility: 30 minutes; replace statements across 5 files: 1 hour; verification + testing: 30 minutes)
