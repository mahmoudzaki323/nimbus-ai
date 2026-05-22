# Test Local Notarized Build

```
Order:       03
Depends on:  02-setup-notarization, 02-test-local-signing
Parallel:    03-update-ci-cd-workflow
```

Verify that notarization works end-to-end on your machine.

## Steps

### 1. Set credentials

```bash
export APPLE_ID="your-apple-id@email.com"
export APPLE_APP_SPECIFIC_PASSWORD="xxxx-xxxx-xxxx-xxxx"
export APPLE_TEAM_ID="ABC123XYZ0"
```

### 2. Build with notarization

```bash
npm run package:mac
```

The build will:
1. Compile (electron-vite)
2. Package (.app)
3. Sign (codesign)
4. **Notarize** — uploads to Apple, waits for approval (2-10 min), staples ticket
5. Package into DMG/ZIP

You should see console output like:
```
Notarizing dist/mac-arm64/Nimbus.app...
Notarization complete
```

### 3. Verify stapling

```bash
stapler validate "dist/mac-arm64/Nimbus.app"
```

Expected:
```
Processing: /path/to/dist/mac-arm64/Nimbus.app
The validate action worked!
```

### 4. Verify with Gatekeeper

```bash
spctl --assess --type execute --verbose "dist/mac-arm64/Nimbus.app"
```

Expected:
```
dist/mac-arm64/Nimbus.app: accepted
source=Notarized Developer ID
```

The key is `source=Notarized Developer ID`.

### 5. Test the DMG

```bash
spctl --assess --type open --context context:primary-signature --verbose "dist/Nimbus-*-mac-arm64.dmg"
```

### 6. Verify SKIP_NOTARIZATION works

```bash
SKIP_NOTARIZATION=true npm run package:mac
```

Should complete quickly without contacting Apple's servers.

## Common Issues

| Problem | Cause | Fix |
|---------|-------|-----|
| `Unable to upload` | App not properly signed | Re-verify signing (Order 02 test) |
| `Package Invalid` | Entitlements issue or hardened runtime not enabled | Ensure `hardenedRuntime: true` in electron-builder.yml |
| `You must first sign the relevant contracts` | Developer agreement not accepted | Go to [developer.apple.com](https://developer.apple.com) and accept pending agreements |
| Timeout after 30+ min | Apple's service slow | Retry — usually takes 2-10 min but can be slow |
| `Invalid credentials` | Wrong app-specific password | Regenerate at [appleid.apple.com](https://appleid.apple.com) |

## Time Expectations

- First notarization: May take up to 15 minutes
- Subsequent builds: Usually 2-5 minutes (Apple caches similar binaries)
