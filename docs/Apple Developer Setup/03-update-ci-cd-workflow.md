# Update CI/CD Workflow

```
Order:       03
Depends on:  02-setup-notarization
Parallel:    03-test-notarization
```

**DONE.** Agent can do this. Enable code signing and notarization in the GitHub Actions release workflow.

## What Changes

### `.github/workflows/desktop-release.yml`

Uncomment the signing and notarization environment variables in the "Build and package" step:

**Current (commented out):**
```yaml
# Code signing (uncomment when Apple Developer account is available)
# CSC_LINK: ${{ secrets.CSC_LINK }}
# CSC_KEY_PASSWORD: ${{ secrets.CSC_KEY_PASSWORD }}
# Notarization (uncomment when Apple Developer account is available)
# APPLE_ID: ${{ secrets.APPLE_ID }}
# APPLE_APP_SPECIFIC_PASSWORD: ${{ secrets.APPLE_APP_SPECIFIC_PASSWORD }}
# APPLE_TEAM_ID: ${{ secrets.APPLE_TEAM_ID }}
```

**Updated (active):**
```yaml
# Code signing
CSC_LINK: ${{ secrets.CSC_LINK }}
CSC_KEY_PASSWORD: ${{ secrets.CSC_KEY_PASSWORD }}
# Notarization
APPLE_ID: ${{ secrets.APPLE_ID }}
APPLE_APP_SPECIFIC_PASSWORD: ${{ secrets.APPLE_APP_SPECIFIC_PASSWORD }}
APPLE_TEAM_ID: ${{ secrets.APPLE_TEAM_ID }}
```

### Update release notes

Remove the Gatekeeper workaround from the release body since the app will now be signed and notarized:

**Current:**
```
3. **Important — first launch only:** macOS will block the app because it isn't signed yet...
```

**Updated:**
```
3. Grant Screen Recording and Accessibility permissions when prompted
```

## How CI Signing Works

When electron-builder runs in GitHub Actions:
1. It reads `CSC_LINK` (base64 .p12) and `CSC_KEY_PASSWORD`
2. Decodes the certificate and imports it into a temporary keychain on the runner
3. Signs the app using that certificate
4. The `afterSign` hook runs the notarization script
5. The notarization script uses `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, and `APPLE_TEAM_ID` to submit to Apple
6. After Apple approves (usually 2-10 min), the ticket is stapled
7. The DMG and ZIP are created from the signed + notarized app

## Verification

Proceed to Order 04: [04-test-ci-release.md](04-test-ci-release.md).
