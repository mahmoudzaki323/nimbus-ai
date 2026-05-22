# CT: Add GitHub Secrets
# COMPLETE

```
Order:       02
Depends on:  00-CT-record-team-id, 00-CT-create-app-specific-password, 01-CT-export-p12-for-ci
Parallel:    02-setup-notarization, 02-test-local-signing
```

**You must do this manually.** Add the Apple signing and notarization credentials as repository secrets in GitHub.

## Steps

1. Go to your GitHub repository: **github.com/mabouzeid04/nimbus**
2. Click **Settings** > **Secrets and variables** > **Actions**
3. Click **New repository secret** for each of the following:

| Secret Name | Value | Source |
|-------------|-------|--------|
| `CSC_LINK` | The base64-encoded .p12 certificate string | From Order 01 export |
| `CSC_KEY_PASSWORD` | The password you set when exporting the .p12 | From Order 01 export |
| `APPLE_ID` | Your Apple Developer account email | Your Apple ID email |
| `APPLE_APP_SPECIFIC_PASSWORD` | `xxxx-xxxx-xxxx-xxxx` | From Order 00 app password |
| `APPLE_TEAM_ID` | `ABC123XYZ0` (10 characters) | From Order 00 Team ID |

## Important Notes

- `CSC_LINK` will be a very long string (several thousand characters) — that's normal
- Make sure there are no trailing newlines or spaces when pasting
- Secrets are encrypted and never displayed after saving — if you need to update one, you replace it entirely
- These secrets are only available to workflows triggered by the repository (not forks)

## Verification

After adding all 5 secrets, the Settings > Secrets page should list:
- `CSC_LINK`
- `CSC_KEY_PASSWORD`
- `APPLE_ID`
- `APPLE_APP_SPECIFIC_PASSWORD`
- `APPLE_TEAM_ID`
