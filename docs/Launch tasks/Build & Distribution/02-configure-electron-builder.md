# COMPLETE
# Order: 2
# Depends on: CT-01-app-icon-and-dmg-design (need .icns icon file)
# Parallel group: 02-setup-code-signing

## Summary
Create the `electron-builder.yml` configuration file that defines app identity, macOS build targets, DMG installer layout, and directory mappings.

## Status: COMPLETE

Configuration is in place and producing working unsigned builds for early testing. Code signing and notarization are deferred until after initial user testing (requires $99/year Apple Developer Program enrollment).

## What Was Done

1. **Created `electron-builder.yml` at project root** with:
   - `identity: null` — explicitly skips code signing (no Apple Developer account)
   - arm64-only targets (Apple Silicon) for both DMG and zip
   - `asarUnpack` for all native modules (`better-sqlite3`, `sharp`, `@img/*`, `uiohook-napi`, `active-win`, `electron-liquid-glass`)
   - `extendInfo` for macOS permission prompts (`NSScreenCaptureUsageDescription`, `NSAppleEventsUsageDescription`)
   - DMG layout with drag-to-Applications

2. **Removed the `build` section from `package.json`** — it conflicted with the yml file (had `hardenedRuntime: true` and no arch config, causing x64 builds on arm64 machines).

3. **Verified build outputs:**
   - `dist/Nimbus-0.1.0-mac-arm64.dmg` (215MB) — DMG with Nimbus.app + Applications symlink
   - `dist/Nimbus-0.1.0-arm64-mac.zip` (208MB) — zip for direct distribution
   - Binary confirmed as `Mach-O 64-bit executable arm64`

## Build Command

```bash
CSC_IDENTITY_AUTO_DISCOVERY=false npm run package:mac
```

## Current Configuration

```yaml
appId: com.nimbus.app
productName: Nimbus
copyright: Copyright (c) 2025 Nimbus

directories:
  output: dist
  buildResources: resources

files:
  - out/**/*
  - package.json
  - "!node_modules/**/*.{md,txt,map}"
  - "!node_modules/**/{test,tests,__tests__}/**"
  - "!**/*.ts"
  - "!**/*.tsx"
  - "!src/**"

asar: true
asarUnpack:
  - "node_modules/better-sqlite3/**"
  - "node_modules/sharp/**"
  - "node_modules/@img/**"
  - "node_modules/uiohook-napi/**"
  - "node_modules/active-win/**"
  - "node_modules/@zakim24/electron-liquid-glass/**"

mac:
  category: public.app-category.productivity
  icon: resources/icons/icon.icns
  identity: null
  target:
    - target: dmg
      arch:
        - arm64
    - target: zip
      arch:
        - arm64
  extendInfo:
    NSScreenCaptureUsageDescription: "Nimbus needs screen recording access to capture your workflows."
    NSAppleEventsUsageDescription: "Nimbus needs accessibility access to track app context."

dmg:
  artifactName: "${productName}-${version}-mac-arm64.${ext}"
  title: "${productName} ${version}"
  iconSize: 80
  iconTextSize: 12
  contents:
    - x: 130
      y: 220
    - x: 410
      y: 220
      type: link
      path: /Applications

extraMetadata:
  main: out/main/index.cjs
```

## For Testers

Unsigned apps trigger a Gatekeeper warning on first launch. Testers should:
1. Open Finder, navigate to Applications
2. Right-click Nimbus.app → Open
3. Click "Open" in the dialog

## Upgrade Path (When Ready to Sign)

When there's enough conviction to invest in the Apple Developer Program ($99/year):
1. Complete `CT-01-setup-apple-developer-account`
2. Complete `02-setup-code-signing`
3. Complete `03-setup-notarization`
4. In `electron-builder.yml`: set `identity` to the signing identity string, add `hardenedRuntime: true`, add `entitlements` and `entitlementsInherit` paths
