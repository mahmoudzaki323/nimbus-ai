# CT: Verify on a Clean Mac

```
Order:       04
Depends on:  03-test-notarization
Parallel:    04-test-ci-release
```

**You must do this manually.** The ultimate test is downloading the DMG on a Mac that has never seen Nimbus and confirming Gatekeeper doesn't block it.

## Why This Matters

Your development Mac has the signing certificate in its Keychain and may have already approved the app. A clean Mac (or a different user account) simulates what real users will experience.

## Steps

### Option A: Different Mac

1. Copy the notarized DMG to a different Mac (AirDrop, USB drive, or upload to a server and download via browser)
2. **Important**: If transferring via AirDrop, macOS may not apply quarantine flags. For the most realistic test, upload the DMG to a web server or GitHub Release and download it via Safari/Chrome.
3. Open the DMG
4. Drag Nimbus to Applications
5. Double-click to launch

### Option B: Different User Account on Same Mac

1. Create a temporary user account on your Mac (System Settings > Users & Groups)
2. Log into that account
3. Download or copy the DMG
4. Open and install
5. Launch the app

### Option C: Reset Gatekeeper Assessment (same user)

```bash
sudo spctl --reset
xattr -cr /Applications/Nimbus.app
```

Then re-open the app.

## What to Check

| Check | Expected |
|-------|----------|
| DMG opens | No "damaged" or "can't be opened" warning |
| App launches | No "unidentified developer" dialog |
| Gatekeeper | May show "downloaded from internet" confirmation — this is normal |
| Screen Recording permission prompt | Should appear on first launch |
| Accessibility permission prompt | Should appear on first launch |
| App functions normally | Recording, sync, AI processing all work |

## Success Criteria

The app opens with at most a single "Nimbus was downloaded from the internet. Are you sure you want to open it?" dialog. **No Gatekeeper rejection, no "unidentified developer", no "damaged app" warning.**

## If It Fails

- **"App is damaged"**: Notarization may not have stapled correctly. Run `stapler validate` on the `.app` inside the DMG.
- **"Unidentified developer"**: Code signing failed. Check `codesign --verify` on the `.app`.
- **"Can't check if it contains malicious software"**: The Mac is offline and can't verify the notarization ticket. If the ticket was stapled (via `stapler validate`), it should still work offline — re-check stapling.
