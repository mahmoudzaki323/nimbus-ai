# Configure Code Signing in electron-builder
# COMPLETE

```
Order:       01
Depends on:  00-CT-create-developer-id-certificate (need identity string)
Parallel:    01-CT-export-p12-for-ci
```

Agent can do this. Update the build configuration to sign the app with your Developer ID certificate.

## What Was Changed

### `electron-builder.yml` — updated the `mac` section:

```yaml
mac:
  category: public.app-category.productivity
  icon: resources/icons/icon.icns
  identity: "MAHMOUD YASSER,MAHMOUD ABOUZEID (SMN297J43D)"
  hardenedRuntime: true
  entitlements: resources/entitlements.mac.plist
  entitlementsInherit: resources/entitlements.mac.plist
  target:
    ...
```

### Changes explained

| Field | Value | Why |
|-------|-------|-----|
| `identity` | `MAHMOUD YASSER,MAHMOUD ABOUZEID (SMN297J43D)` | Tells electron-builder which certificate to sign with (omit `Developer ID Application:` prefix — electron-builder selects the appropriate cert type automatically) |
| `hardenedRuntime` | `true` | Required for notarization — enforces runtime protections |
| `entitlements` | `resources/entitlements.mac.plist` | Entitlements for the main app process |
| `entitlementsInherit` | `resources/entitlements.mac.plist` | Entitlements inherited by child processes (Electron Helper) |

### Entitlements file

The existing `resources/entitlements.mac.plist` already had the correct entitlements — no changes needed:
- `com.apple.security.cs.allow-jit` — required for V8 JIT
- `com.apple.security.cs.allow-unsigned-executable-memory` — required for Electron
- `com.apple.security.cs.disable-library-validation` — required for native modules (better-sqlite3, sharp, etc.)
- `com.apple.security.network.client/server` — required for API calls and sync
- `com.apple.security.app-sandbox: false` — not sandboxed (required for screen capture, accessibility)

## Next Steps

Proceed to Order 02: [02-test-local-signing.md](02-test-local-signing.md).
