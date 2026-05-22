# Test Local Signed Build
# COMPLETE

```
Order:       02
Depends on:  01-configure-code-signing
Parallel:    02-setup-notarization, 02-CT-add-github-secrets
```

Verify that code signing works correctly on your machine before setting up notarization.

## Results

All steps passed on Feb 18, 2026.

### 1. Build the app

```bash
SKIP_NOTARIZATION=true npm run package:mac
```

Build completed successfully. Output: `dist/mac-arm64/Nimbus.app` + DMG + ZIP.

**Fix applied during build**: electron-builder rejected the `identity` value with prefix `Developer ID Application:`. Removed the prefix in `electron-builder.yml` — electron-builder selects the appropriate certificate type automatically.

### 2. Verify the signature

```bash
codesign --verify --deep --strict --verbose=2 "dist/mac-arm64/Nimbus.app"
```

Result:
```
dist/mac-arm64/Nimbus.app: valid on disk
dist/mac-arm64/Nimbus.app: satisfies its Designated Requirement
```

All frameworks and helper apps (GPU, Renderer, Plugin) validated.

### 3. Check the signing authority

```bash
codesign -dv --verbose=4 "dist/mac-arm64/Nimbus.app"
```

Authority chain — all 3 levels present:
```
Authority=Developer ID Application: MAHMOUD YASSER,MAHMOUD ABOUZEID (SMN297J43D)
Authority=Developer ID Certification Authority
Authority=Apple Root CA
```

Additional details: `flags=0x10000(runtime)` confirms hardened runtime is enabled. `TeamIdentifier=SMN297J43D`.

### 4. Check entitlements

```bash
codesign -d --entitlements - "dist/mac-arm64/Nimbus.app"
```

All entitlements from `resources/entitlements.mac.plist` present:
- `com.apple.security.cs.allow-jit` = true
- `com.apple.security.cs.allow-unsigned-executable-memory` = true
- `com.apple.security.cs.disable-library-validation` = true
- `com.apple.security.network.client` = true
- `com.apple.security.network.server` = true
- `com.apple.security.files.user-selected.read-write` = true
- `com.apple.security.inherit` = true
- `com.apple.security.app-sandbox` = false

### 5. Quick Gatekeeper check

```bash
spctl --assess --type execute --verbose "dist/mac-arm64/Nimbus.app"
```

Result: `rejected / source=Unnotarized Developer ID` — expected since notarization was skipped.

### 6. Launch test

Manual step — open `dist/mac-arm64/Nimbus.app` and verify:
- No "unidentified developer" dialog (may still see a first-launch confirmation)
- App launches and functions normally
- Screen recording and accessibility permissions work

## Common Issues

| Problem | Cause | Fix |
|---------|-------|-----|
| `Please remove prefix "Developer ID Application:"` | electron-builder rejects the full cert name | Use only `"Name (TEAM_ID)"` in `identity` field |
| `errSecInternalComponent` | Keychain locked or cert inaccessible | `security unlock-keychain ~/Library/Keychains/login.keychain-db` |
| `The signature is invalid` | Entitlements mismatch or native module not unpacked | Check `asarUnpack` includes all native modules |
| `code object is not signed at all` | electron-builder didn't find the cert | Run `security find-identity -v -p codesigning` to confirm cert exists |
| Helper process crashes | Child entitlements too restrictive | Create a separate `entitlements.mac.inherit.plist` with only JIT + unsigned-memory + disable-library-validation + inherit |
