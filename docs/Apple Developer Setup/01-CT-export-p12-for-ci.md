# CT: Export .p12 Certificate for CI/CD
# COMPLETE

```
Order:       01
Depends on:  00-CT-create-developer-id-certificate
Parallel:    01-configure-code-signing
```

**You must do this manually.** GitHub Actions can't access your local Keychain, so you need to export the signing certificate as a `.p12` file and encode it as base64 for use as a GitHub Secret.

## Prerequisites

- Order 00 certificate task completed (Developer ID Application certificate installed in Keychain)

## Steps

### 1. Export from Keychain Access

1. Open **Keychain Access**
2. Go to **My Certificates** in the sidebar
3. Find **Developer ID Application: Your Name (TEAM_ID)**
4. Right-click (or Control-click) the certificate
5. Select **Export "Developer ID Application: ..."**
6. Choose format: **Personal Information Exchange (.p12)**
7. Save it somewhere (e.g., `~/Desktop/nimbus-signing.p12`)
8. Set a **strong password** when prompted — you'll need this password as a GitHub Secret
9. Enter your Mac login password to authorize the export

### 2. Convert to Base64

Run in Terminal:

```bash
base64 -i ~/Desktop/nimbus-signing.p12 | pbcopy
```

This copies the base64-encoded certificate to your clipboard. It will be a long string of characters.

Alternatively, to save to a file first:

```bash
base64 -i ~/Desktop/nimbus-signing.p12 -o ~/Desktop/nimbus-signing-base64.txt
```

### 3. Clean Up

After you've added the secrets to GitHub (Order 02):

```bash
# Delete the .p12 file and base64 text — don't leave signing certs on disk
rm ~/Desktop/nimbus-signing.p12
rm ~/Desktop/nimbus-signing-base64.txt  # if you saved to file
```

## Output

| Item | Where to store it |
|------|-------------------|
| Base64-encoded .p12 string | GitHub Secret `CSC_LINK` (Order 02) |
| .p12 export password | GitHub Secret `CSC_KEY_PASSWORD` (Order 02) |

## Security Notes

- Never commit the .p12 file or its base64 to the repository
- Never share the export password in plaintext
- If the certificate is compromised, revoke it immediately in the Apple Developer portal and generate a new one
