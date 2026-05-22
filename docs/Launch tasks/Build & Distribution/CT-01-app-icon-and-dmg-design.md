# COMPLETE
# Order: 1
# Depends on: None
# Parallel group: CT-01-setup-apple-developer-account, 01-fix-version-management

## Summary
Create the Nimbus app icon in all required sizes and formats, and optionally design a DMG installer background image.

## Why This Matters
The app currently has no icon. Without one, macOS will display the generic Electron icon in the Dock, Finder, Spotlight, and the DMG installer. This looks unprofessional and makes the app indistinguishable from other Electron apps. The icon is also a hard requirement for `electron-builder` macOS builds -- the `mac.icon` field in the builder config points to `resources/icons/icon.icns`, which does not exist yet.

## Current State
- `resources/icons/icon.icns` — macOS app icon (used by electron-builder)
- `resources/icons/icon.png` — 1024x1024 source PNG
- `resources/icons/nimbus-logo-black.svg` / `nimbus-logo-black-1024.png` — black logo mark
- `resources/icons/nimbus-logo-white.svg` / `nimbus-logo-white-1024.png` — white logo mark
- `electron-builder.yml` references `resources/icons/icon.icns` and produces working DMG builds.

## Steps

1. **Design the app icon**
   - Create or commission a 1024x1024 pixel app icon.
   - macOS icon guidelines: https://developer.apple.com/design/human-interface-guidelines/app-icons
   - The icon should work well at small sizes (16x16) and in both light and dark macOS menu bars.
   - Export the master design as a lossless PNG at 1024x1024.

2. **Generate all required icon sizes**
   - macOS requires the following sizes (all in PNG format):
     ```
     icon_16x16.png        (16x16)
     icon_16x16@2x.png     (32x32)
     icon_32x32.png        (32x32)
     icon_32x32@2x.png     (64x64)
     icon_128x128.png      (128x128)
     icon_128x128@2x.png   (256x256)
     icon_256x256.png      (256x256)
     icon_256x256@2x.png   (512x512)
     icon_512x512.png      (512x512)
     icon_512x512@2x.png   (1024x1024)
     ```

3. **Create the `.icns` file**
   - Option A (using macOS built-in tools):
     ```bash
     mkdir icon.iconset
     # Copy all sized PNGs into icon.iconset/ with the names above
     iconutil -c icns icon.iconset -o resources/icons/icon.icns
     ```
   - Option B (using an online converter):
     - Upload the 1024x1024 PNG to a tool like https://cloudconvert.com/png-to-icns
     - Download the resulting `.icns` file.
   - Option C (using `electron-icon-builder` npm package):
     ```bash
     npx electron-icon-builder --input=path/to/icon-1024.png --output=resources/icons/
     ```

4. **Place the icon file**
   - The final `.icns` file must be at: `resources/icons/icon.icns`
   - Keep the 1024x1024 source PNG as well: `resources/icons/icon.png` (useful for README, website, etc.)

5. **Create a DMG background image (optional but recommended)**
   - Standard DMG background size: 660x400 pixels (or 1320x800 for Retina).
   - Design a background that shows "Drag Nimbus to Applications" with an arrow.
   - Save as: `resources/dmg-background.png` and `resources/dmg-background@2x.png`.
   - Reference in electron-builder config:
     ```yaml
     dmg:
       background: resources/dmg-background.png
     ```

6. **Verify icon rendering**
   - Build the app with `CSC_IDENTITY_AUTO_DISCOVERY=false npm run package:mac` (after electron-builder is configured).
   - Check that the icon appears correctly in:
     - The `.app` bundle in Finder (Get Info window).
     - The Dock when the app is running.
     - The DMG installer window.
     - Spotlight search results.

## Verification
1. `resources/icons/icon.icns` exists and is a valid icns file.
2. `resources/icons/icon.png` exists at 1024x1024.
3. The icon looks correct at all sizes from 16x16 to 1024x1024 (no text that becomes unreadable at small sizes, good contrast).
4. After building the app, the icon renders correctly in Finder, Dock, and DMG.
5. (Optional) DMG background image exists at `resources/dmg-background.png` and renders correctly in the installer.

## Estimated Effort
2-4 hours for design, 30 minutes for icon generation and placement.
