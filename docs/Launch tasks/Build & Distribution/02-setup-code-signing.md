# DEFERRED — not needed for initial unsigned distribution
# Order: 2
# Depends on: CT-01-setup-apple-developer-account (need signing certificate installed), 02-configure-electron-builder (need electron-builder.yml)
# Parallel group: Can run in parallel with other Order 2 tasks once its dependencies are met

## Summary
Configure macOS code signing so the built `.app` bundle is signed with a Developer ID Application certificate, preventing Gatekeeper rejection.

## Status: DEFERRED

`electron-builder.yml` is configured with `identity: null` for unsigned distribution. Code signing will be set up after Apple Developer Program enrollment (see `CT-01-setup-apple-developer-account.md`).

When ready, update `electron-builder.yml`:
- Set `identity` to the signing identity string (e.g., `"Developer ID Application: Nimbus Inc (ABC123XYZ)"`)
- Add `hardenedRuntime: true`
- Add `entitlements: resources/entitlements.mac.plist`
- Add `entitlementsInherit: resources/entitlements.mac.plist`

## Current State

**Unsigned builds configured:**
- `electron-builder.yml` exists with `identity: null` — signing is explicitly skipped.
- Builds are run with `CSC_IDENTITY_AUTO_DISCOVERY=false` as a safety net.
- `resources/entitlements.mac.plist` is present with correct entitlements for an Electron app (JIT, unsigned executable memory, library validation disable).

**electron-builder signing behavior:**
- By default, electron-builder on macOS will auto-detect signing certificates in the keychain (`CSC_IDENTITY_AUTO_DISCOVERY=true` is the default).
- For CI/CD, the certificate must be provided via environment variables.

## Steps

### Local Development Signing

1. **Verify the Developer ID Application certificate is in Keychain**
   - Run in Terminal:
     ```bash
     security find-identity -v -p codesigning
     ```
   - You should see a line like:
     ```
     1) ABC123... "Developer ID Application: Your Name (TEAM_ID)"
     ```
   - Note the full identity string in quotes.

2. **Add identity to electron-builder.yml**
   - In the `mac` section of `electron-builder.yml`, add:
     ```yaml
     mac:
       identity: "Developer ID Application: Your Name (TEAM_ID)"
     ```
   - Alternatively, leave `identity` out and let electron-builder auto-discover from keychain (works for local builds when only one Developer ID cert exists).

3. **Test local code signing**
   - Run:
     ```bash
     npm run package:mac
     ```
   - electron-builder should sign the app automatically.

4. **Verify the signature**
   - After build completes, verify:
     ```bash
     codesign --verify --deep --strict --verbose=2 "dist/mac-universal/Nimbus.app"
     ```
   - Should output: `valid on disk` and `satisfies its Designated Requirement`.
   - Also check:
     ```bash
     codesign -dv --verbose=4 "dist/mac-universal/Nimbus.app"
     ```
   - Should show your Developer ID in the `Authority` chain.

### CI/CD Signing (for GitHub Actions later)

5. **Export the certificate as base64 for CI/CD**
   - Export the `.p12` file from Keychain Access (if not done during account setup).
   - Convert to base64:
     ```bash
     base64 -i certificate.p12 -o certificate-base64.txt
     ```
   - The contents of `certificate-base64.txt` will be stored as `CSC_LINK` GitHub Secret.
   - The .p12 export password will be stored as `CSC_KEY_PASSWORD` GitHub Secret.

6. **Document required environment variables**
   - For local builds: No env vars needed if cert is in keychain.
   - For CI/CD builds, these environment variables must be set:
     ```
     CSC_LINK=<base64-encoded .p12 certificate>
     CSC_KEY_PASSWORD=<.p12 export password>
     ```
   - electron-builder reads these automatically -- no changes to `electron-builder.yml` needed.

7. **Handle entitlements for child processes**
   - The current `entitlements.mac.plist` is used for both the main app and inherited processes (via `entitlementsInherit` in electron-builder config).
   - If the app crashes after signing with errors about entitlements, create a separate `resources/entitlements.mac.inherit.plist` with only:
     ```xml
     <key>com.apple.security.cs.allow-jit</key>
     <true/>
     <key>com.apple.security.cs.allow-unsigned-executable-memory</key>
     <true/>
     <key>com.apple.security.cs.disable-library-validation</key>
     <true/>
     <key>com.apple.security.inherit</key>
     <true/>
     ```
   - Update `electron-builder.yml`:
     ```yaml
     entitlementsInherit: resources/entitlements.mac.inherit.plist
     ```

## Verification
1. `npm run package:mac` completes without signing errors.
2. `codesign --verify --deep --strict "dist/mac-universal/Nimbus.app"` outputs `valid on disk`.
3. `codesign -dv "dist/mac-universal/Nimbus.app"` shows the correct Developer ID in the Authority chain.
4. The signed app launches without Gatekeeper prompts on the build machine.
5. The signed app opens on a different Mac without "unidentified developer" warnings (though it may still show a first-launch confirmation dialog until notarization is set up).

## Estimated Effort
1 hour (assuming certificate is already installed from CT-01).
