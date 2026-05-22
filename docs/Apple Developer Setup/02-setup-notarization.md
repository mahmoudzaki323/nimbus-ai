# ~~Install & Configure Notarization~~ **DONE**

```
Order:       02
Depends on:  01-configure-code-signing
Parallel:    02-test-local-signing, 02-CT-add-github-secrets
```

Agent can do this. Set up Apple notarization so the signed app is submitted to Apple for malware scanning and receives a stapled ticket, allowing it to pass Gatekeeper without warnings.

## What Changed

### 1. Installed `@electron/notarize`

```bash
npm install --save-dev @electron/notarize
```

### 2. Created `scripts/notarize.js`

```js
const { notarize } = require('@electron/notarize');
const path = require('path');

exports.default = async function notarizing(context) {
  const { electronPlatformName, appOutDir } = context;

  if (electronPlatformName !== 'darwin') {
    return;
  }

  if (process.env.SKIP_NOTARIZATION === 'true') {
    console.log('Skipping notarization: SKIP_NOTARIZATION=true');
    return;
  }

  if (!process.env.APPLE_ID || !process.env.APPLE_APP_SPECIFIC_PASSWORD) {
    console.warn('Skipping notarization: APPLE_ID or APPLE_APP_SPECIFIC_PASSWORD not set');
    return;
  }

  const appName = context.packager.appInfo.productFilename;
  const appPath = path.join(appOutDir, `${appName}.app`);

  console.log(`Notarizing ${appPath}...`);

  await notarize({
    appPath,
    appleId: process.env.APPLE_ID,
    appleIdPassword: process.env.APPLE_APP_SPECIFIC_PASSWORD,
    teamId: process.env.APPLE_TEAM_ID,
  });

  console.log('Notarization complete');
};
```

### 3. Added `afterSign` hook to `electron-builder.yml`

Added at the **top level** (not nested under `mac`):

```yaml
afterSign: scripts/notarize.js
```

### 4. Local development shortcut

For local builds where you don't want to wait for notarization (2-10 min):

```bash
SKIP_NOTARIZATION=true npm run package:mac
```

If the notarization env vars aren't set, the script also skips gracefully.

## How It Works

electron-builder's build pipeline:
1. Compile app (electron-vite)
2. Package into `.app` bundle
3. **Sign** with `codesign` (using your Developer ID cert)
4. **afterSign hook runs** → uploads to Apple → waits for approval → staples ticket
5. Package into DMG/ZIP

The notarization step uploads your signed app to Apple's servers. Apple scans it for malware and, if it passes, issues a "ticket". The `@electron/notarize` package automatically staples this ticket to your `.app`, so even offline users can verify the app.

## Verification

Proceed to Order 03: [03-test-notarization.md](03-test-notarization.md).
