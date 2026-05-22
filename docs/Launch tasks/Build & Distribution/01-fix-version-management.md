# COMPLETE
# Order: 1
# Depends on: None
# Parallel group: CT-01-setup-apple-developer-account, CT-01-app-icon-and-dmg-design

## Summary
Replace hardcoded version strings and build badges with dynamic values sourced from `package.json` at runtime.

## Why This Matters
The version "0.1.0" is hardcoded in two places. When the version is bumped in `package.json`, the UI will show stale information unless someone remembers to manually update the component. The "Development" build badge also never changes regardless of environment. This creates user confusion and makes it impossible to verify which version is actually running.

## Changes Made

### 1. AccountSettings now reads version dynamically via IPC
- **File**: `src/renderer/components/settings/AccountSettings.tsx`
- Added `useEffect` that calls `window.api.app.getVersion()` on mount
- Version state initialized to `'...'` while loading, falls back to `'unknown'` on error
- Replaced hardcoded `0.1.0` with `{appVersion}` state variable

### 2. Build-time environment variable for build type
- **File**: `electron.vite.config.ts`
- Added `__BUILD_ENV__` to the existing renderer `define` block: `JSON.stringify(process.env.NODE_ENV || 'development')`
- electron-vite automatically sets `NODE_ENV=production` during `electron-vite build`, so this resolves correctly in production builds

### 3. Type declaration for `__BUILD_ENV__`
- **File**: `src/renderer/env.d.ts` (new)
- Declares `const __BUILD_ENV__: string` so TypeScript recognizes the global

### 4. Dynamic build badge
- **File**: `src/renderer/components/settings/AccountSettings.tsx`
- Badge text is now `{__BUILD_ENV__ === 'production' ? 'Production' : 'Development'}`

### 5. No other hardcoded version references in source code
- Searched entire codebase for `0.1.0` — the only source-code occurrence was in `AccountSettings.tsx` (now fixed)
- `package.json` and `package-lock.json` remain the single source of truth
- `README.md` has a version badge (documentation only, not runtime)

## Files Changed
- `src/renderer/components/settings/AccountSettings.tsx` — dynamic version + build badge
- `electron.vite.config.ts` — added `__BUILD_ENV__` define
- `src/renderer/env.d.ts` — new type declaration file

## Verification
1. Run `npm run dev` -- Settings > About shows version from `package.json` and "Development" badge.
2. Bump version in `package.json`, run `npm run dev` -- UI reflects new version without other changes.
3. Run `npm run build` -- `__BUILD_ENV__` resolves to `"production"` in the built renderer bundle.

## Estimated Effort
30-45 minutes.
