# CT: Create an App-Specific Password
# COMPLETE

```
Order:       00
Depends on:  None
Parallel:    00-CT-create-developer-id-certificate, 00-CT-record-team-id
```

**You must do this manually.** Apple's notarization service requires an app-specific password (not your main Apple ID password). This is used during the build process to submit your app to Apple's servers for malware scanning.

## Steps

1. Go to [appleid.apple.com](https://appleid.apple.com)
2. Sign in with the Apple ID you used for the Developer account
3. Navigate to **Sign-In and Security** > **App-Specific Passwords**
4. Click **Generate an app-specific password** (or the **+** button)
5. Enter a label: `Nimbus Notarization`
6. Apple will show a password in the format: `xxxx-xxxx-xxxx-xxxx`
7. **Copy this password immediately** — you cannot view it again after closing the dialog

## Important Notes

- This is NOT your Apple ID login password
- If you lose it, you can revoke it and generate a new one
- You can have up to 25 app-specific passwords at a time
- If you have 2FA enabled (required for Developer accounts), this step is mandatory

## Output

- An app-specific password like `abcd-efgh-ijkl-mnop` saved securely

## Where This Gets Used

| Location | Variable |
|----------|----------|
| GitHub Secrets (Order 02) | `APPLE_APP_SPECIFIC_PASSWORD` |
| Local notarization testing (Order 03) | `APPLE_APP_SPECIFIC_PASSWORD` env var |
