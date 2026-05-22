# DEFERRED — not needed for initial unsigned distribution
# Order: 1
# Depends on: None
# Parallel group: 01-fix-version-management, CT-01-app-icon-and-dmg-design

## Summary
Enroll in the Apple Developer Program and set up signing credentials required for code signing, notarization, and distribution.

## Status: DEFERRED

Unsigned builds are working for early testing (see `02-configure-electron-builder.md`). Testers bypass Gatekeeper via right-click → Open. This task should be completed when there's enough user conviction to justify the $99/year Apple Developer Program fee.

## Current State
- No Apple Developer enrollment exists for the project.
- No signing certificates or provisioning profiles are configured.
- `electron-builder.yml` exists with `identity: null` (unsigned builds).
- Unsigned DMG and zip builds are working and verified.

## Steps

1. **Enroll in the Apple Developer Program**
   - Go to https://developer.apple.com/programs/enroll/
   - Sign in with an Apple ID (or create one).
   - Choose "Individual" or "Organization" enrollment. Organization requires a D-U-N-S number.
   - Pay the $99/year fee.
   - Wait for Apple to verify identity (can take 24-48 hours for organizations).

2. **Create a Developer ID Application certificate**
   - Open Keychain Access on your Mac.
   - Go to Keychain Access > Certificate Assistant > Request a Certificate From a Certificate Authority.
   - Enter your email, select "Saved to disk", and generate a CSR file.
   - Go to https://developer.apple.com/account/resources/certificates/list
   - Click the "+" button, select "Developer ID Application" (this is the certificate type for apps distributed outside the Mac App Store).
   - Upload the CSR file and download the resulting `.cer` certificate.
   - Double-click the `.cer` file to install it in your Keychain.

3. **Verify the certificate is installed**
   - Open Keychain Access, go to "My Certificates" category.
   - You should see "Developer ID Application: Your Name (TEAM_ID)".
   - Note the full signing identity string, e.g., `Developer ID Application: Nimbus Inc (ABC123XYZ)`. This string will be needed for `electron-builder.yml` configuration later.

4. **Export the certificate as a .p12 file (for CI/CD later)**
   - In Keychain Access, right-click the "Developer ID Application" certificate.
   - Select "Export" and save as `.p12` format.
   - Set a strong password. Store the `.p12` file and password securely (you will need these as GitHub Secrets for CI/CD).

5. **Create an App-Specific Password (for notarization)**
   - Go to https://appleid.apple.com/account/manage
   - Under "Sign-In and Security", select "App-Specific Passwords".
   - Generate one and label it "Nimbus Notarization".
   - Save this password securely -- it will be used in the notarization setup task.

6. **Record all credentials in a secure location**
   - Apple Team ID (visible at https://developer.apple.com/account under Membership)
   - Signing identity string (from step 3)
   - .p12 file path and password (from step 4)
   - Apple ID email and app-specific password (from step 5)

## Verification
- Run `security find-identity -v -p codesigning` in Terminal. The output should include your "Developer ID Application" certificate.
- Confirm Team ID is visible at https://developer.apple.com/account under Membership Details.

## Estimated Effort
1-2 hours for individual enrollment (immediate approval). 1-5 business days for organization enrollment (requires D-U-N-S verification).
