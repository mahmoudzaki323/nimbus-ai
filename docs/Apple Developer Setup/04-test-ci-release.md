# Test CI/CD Release Pipeline

```
Order:       04
Depends on:  03-update-ci-cd-workflow, 02-CT-add-github-secrets
Parallel:    04-CT-verify-on-clean-mac
```

Verify the full GitHub Actions pipeline produces a signed and notarized build.

## Steps

### 1. Create a test release

```bash
npm version prerelease --preid=rc
git push && git push --tags
```

This creates a tag like `v0.2.1-rc.0` which triggers the desktop release workflow.

### 2. Monitor the workflow

1. Go to **GitHub > Actions** tab
2. Find the "Desktop Release" workflow run triggered by your tag
3. Watch the "Build and package" step — it should:
   - Build the app
   - Sign it (you'll see codesign output in logs)
   - Notarize it (you'll see "Notarizing..." and "Notarization complete")
   - Create DMG and ZIP

Expected duration: 10-20 minutes (includes ~5 min for notarization).

### 3. Download and verify the artifacts

1. Go to the draft release on GitHub (Releases page)
2. Download the DMG
3. Follow the steps in [04-CT-verify-on-clean-mac.md](04-CT-verify-on-clean-mac.md)

### 4. Verify from terminal

```bash
hdiutil attach ~/Downloads/Nimbus-*-mac-arm64.dmg
codesign --verify --deep --strict --verbose=2 /Volumes/Nimbus*/Nimbus.app
spctl --assess --type execute --verbose /Volumes/Nimbus*/Nimbus.app
stapler validate /Volumes/Nimbus*/Nimbus.app
hdiutil detach /Volumes/Nimbus*
```

All three checks should pass.

### 5. Clean up the test release

- Delete the draft release on GitHub
- Delete the test tag:
  ```bash
  git tag -d v0.2.1-rc.0
  git push origin :refs/tags/v0.2.1-rc.0
  ```
- Revert the version bump in `package.json` if needed

## Common CI Issues

| Problem | Cause | Fix |
|---------|-------|-----|
| "No identity found" | `CSC_LINK` secret missing or malformed | Re-export the .p12 and re-encode as base64 |
| "Unable to unlock keychain" | `CSC_KEY_PASSWORD` wrong | Re-add the secret with the correct password |
| Notarization timeout | Apple service slow / runner timeout | Increase workflow timeout or retry |
| "Invalid credentials" for notarization | `APPLE_APP_SPECIFIC_PASSWORD` expired | Generate a new one and update the secret |

## Once Everything Passes

You're ready for production releases:

```bash
npm run release          # patch (0.2.1 → 0.2.2)
npm run release:minor    # minor (0.2.2 → 0.3.0)
npm run release:major    # major (0.3.0 → 1.0.0)
```

Each push triggers: build → sign → notarize → draft release → you publish.
