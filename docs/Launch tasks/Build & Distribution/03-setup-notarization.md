# DEFERRED — not needed for initial unsigned distribution
# Order: 3
# Depends on: 02-setup-code-signing (app must be signed before notarization), 02-configure-electron-builder (need afterSign hook in config)
# Parallel group: 03-setup-auto-update

## Summary
Configure Apple notarization so the signed app is submitted to Apple for malware scanning and stapled with a ticket, preventing "damaged app" Gatekeeper errors on macOS 10.15+.

## Status: DEFERRED

Notarization requires code signing, which requires an Apple Developer account ($99/year). All three are deferred until after initial user testing with unsigned builds. Testers bypass Gatekeeper via right-click → Open.

## Current State
- `@electron/notarize` is NOT installed (not in `package.json` dependencies or devDependencies).
- No `afterSign` hook script exists anywhere in the project.
- No `scripts/notarize.js` or similar file exists.
- No Apple ID, app-specific password, or API key environment variables are configured.
- `resources/entitlements.mac.plist` has `hardenedRuntime`-compatible entitlements (JIT, unsigned executable memory, library validation disable) -- these are required for notarization to succeed.

## Steps

1. **Install `@electron/notarize`**
   ```bash
   npm install --save-dev @electron/notarize
   ```

2. **Create the afterSign hook script**
   - Create `scripts/notarize.js` at the project root:

   ```js
   const { notarize } = require('@electron/notarize');
   const path = require('path');

   exports.default = async function notarizing(context) {
     const { electronPlatformName, appOutDir } = context;

     // Only notarize macOS builds
     if (electronPlatformName !== 'darwin') {
       console.log('Skipping notarization: not macOS');
       return;
     }

     // Skip notarization in development / when env var says so
     if (process.env.SKIP_NOTARIZATION === 'true') {
       console.log('Skipping notarization: SKIP_NOTARIZATION=true');
       return;
     }

     const appName = context.packager.appInfo.productFilename;
     const appPath = path.join(appOutDir, `${appName}.app`);

     console.log(`Notarizing ${appPath}...`);

     // Option A: Apple ID + App-Specific Password
     if (process.env.APPLE_ID && process.env.APPLE_APP_SPECIFIC_PASSWORD) {
       await notarize({
         appPath,
         appleId: process.env.APPLE_ID,
         appleIdPassword: process.env.APPLE_APP_SPECIFIC_PASSWORD,
         teamId: process.env.APPLE_TEAM_ID,
       });
       console.log('Notarization complete (Apple ID method)');
       return;
     }

     // Option B: App Store Connect API Key (preferred for CI/CD)
     if (process.env.APPLE_API_KEY_ID && process.env.APPLE_API_KEY_ISSUER) {
       await notarize({
         appPath,
         appleApiKey: process.env.APPLE_API_KEY_PATH || `~/.private_keys/AuthKey_${process.env.APPLE_API_KEY_ID}.p8`,
         appleApiKeyId: process.env.APPLE_API_KEY_ID,
         appleApiIssuer: process.env.APPLE_API_KEY_ISSUER,
       });
       console.log('Notarization complete (API Key method)');
       return;
     }

     console.warn('Skipping notarization: no Apple credentials found. Set APPLE_ID + APPLE_APP_SPECIFIC_PASSWORD or APPLE_API_KEY_ID + APPLE_API_KEY_ISSUER.');
   };
   ```

3. **Add the afterSign hook to electron-builder.yml**
   ```yaml
   afterSign: scripts/notarize.js
   ```
   This must be at the top level of the config, not nested under `mac`.

4. **Set up environment variables for local notarization**
   - Create or update `.env` (ensure this file is in `.gitignore`):
     ```
     APPLE_ID=your-apple-id@email.com
     APPLE_APP_SPECIFIC_PASSWORD=xxxx-xxxx-xxxx-xxxx
     APPLE_TEAM_ID=ABC123XYZ
     ```
   - The app-specific password was created during the Apple Developer Account setup task (CT-01).

5. **Test notarization locally**
   ```bash
   # Source env vars
   export APPLE_ID="your-apple-id@email.com"
   export APPLE_APP_SPECIFIC_PASSWORD="xxxx-xxxx-xxxx-xxxx"
   export APPLE_TEAM_ID="ABC123XYZ"

   npm run package:mac
   ```
   - The build will: compile (electron-vite) -> package (.app) -> sign (codesign) -> notarize (upload to Apple) -> staple (attach ticket).
   - Notarization typically takes 2-10 minutes. The script will wait for completion.

6. **Verify notarization and stapling**
   ```bash
   # Check staple
   stapler validate "dist/mac-universal/Nimbus.app"

   # Check notarization status via spctl
   spctl --assess --type execute --verbose "dist/mac-universal/Nimbus.app"
   ```
   - `stapler validate` should output: "The validate action worked!"
   - `spctl` should output: "accepted" with "source=Notarized Developer ID".

7. **Add SKIP_NOTARIZATION escape hatch**
   - For quick local builds during development, skip notarization:
     ```bash
     SKIP_NOTARIZATION=true npm run package:mac
     ```

8. **Document CI/CD environment variables**
   - For GitHub Actions (used in the CI/CD task later), these secrets are needed:
     ```
     APPLE_ID
     APPLE_APP_SPECIFIC_PASSWORD
     APPLE_TEAM_ID
     ```
   - Or for API Key method (more secure, no 2FA issues):
     ```
     APPLE_API_KEY_ID
     APPLE_API_KEY_ISSUER
     APPLE_API_KEY_PATH (or base64-encode the .p8 key and decode in CI)
     ```

## Verification
1. `@electron/notarize` is in `devDependencies` in `package.json`.
2. `scripts/notarize.js` exists and exports a default async function.
3. `electron-builder.yml` has `afterSign: scripts/notarize.js` at the top level.
4. `npm run package:mac` (with Apple credentials set) completes notarization without errors.
5. `stapler validate "dist/mac-universal/Nimbus.app"` succeeds.
6. The notarized DMG, when downloaded from the internet (e.g., via AirDrop or a web server), opens without any Gatekeeper "damaged app" warning on a clean Mac.
7. `SKIP_NOTARIZATION=true npm run package:mac` skips notarization without errors.

## Estimated Effort
1-2 hours (including waiting for Apple's notarization service response during testing).
