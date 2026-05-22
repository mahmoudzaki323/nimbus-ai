# CT: Create Developer ID Application Certificate
# COMPLETE

```
Order:       00
Depends on:  None
Parallel:    00-CT-record-team-id, 00-CT-create-app-specific-password
```

**You must do this manually.** This certificate is what macOS uses to verify that Nimbus was built by you. Without it, Gatekeeper blocks the app.

## Prerequisites

- Apple Developer account (enrolled and active)
- A Mac with Keychain Access

## Steps

### 1. Generate a Certificate Signing Request (CSR)

1. Open **Keychain Access** (Applications > Utilities > Keychain Access)
2. Menu bar: **Keychain Access > Certificate Assistant > Request a Certificate From a Certificate Authority...**
3. Fill in:
   - **User Email Address**: Your Apple Developer account email
   - **Common Name**: Your name or company name
   - **Request is**: Select **Saved to disk**
4. Click **Continue** and save the `.certSigningRequest` file somewhere you can find it.

### 2. Create the Certificate in Apple Developer Portal

1. Go to [developer.apple.com/account/resources/certificates/list](https://developer.apple.com/account/resources/certificates/list)
2. Click the **+** button to create a new certificate
3. Under **Software**, select **Developer ID Application**
   - This is the correct type for apps distributed **outside** the Mac App Store
   - Do NOT choose "Mac App Distribution" or "Mac Installer Distribution" — those are for Mac App Store only
4. Click **Continue**
5. Upload the `.certSigningRequest` file you created in Step 1
6. Click **Continue**
7. **Download** the generated `.cer` file

### 3. Install the Certificate

1. Double-click the downloaded `.cer` file
2. Keychain Access will open and install it automatically
3. Verify installation:
   - Open Keychain Access
   - Select **My Certificates** in the sidebar (under Category)
   - You should see: **Developer ID Application: Your Name (XXXXXXXXXX)**
   - The 10-character code in parentheses is your Team ID

### 4. Verify from Terminal

```bash
security find-identity -v -p codesigning
```

You should see output like:
```
1) ABCDEF1234... "Developer ID Application: Your Name (TEAM_ID)"
     1 valid identities found
```

**Copy the full identity string in quotes** — you'll need it for Order 01 tasks.

## Output

| Item | Example |
|------|---------|
| Certificate installed in Keychain | "Developer ID Application: Mahmoud Abouzeid (ABC123XYZ)" |
| Identity string (copy this) | `Developer ID Application: Mahmoud Abouzeid (ABC123XYZ)` |
| Terminal verification passes | `security find-identity` shows 1 valid identity |

## Troubleshooting

- **"No certificates found"**: Make sure you selected "My Certificates" (not "Certificates") in the Keychain Access sidebar
- **Certificate shows as "not trusted"**: You may need to also install the Apple WWDR intermediate certificate. Download from [developer.apple.com/certificationauthority/AppleWWDRCA.cer](https://developer.apple.com/certificationauthority/AppleWWDRCA.cer) and double-click to install
- **Revoked certificate**: Each account type has a limited number of Developer ID Application certificates. If you've hit the limit, revoke an old one first
