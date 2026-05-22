# Order: 1
# Depends on: None
# Parallel group: 01-fix-cors-configuration, 01-remove-hardcoded-fallback-urls, 01-add-api-key-expiration, 01-add-audit-logging
# Status: COMPLETE

## Summary
When Electron's `safeStorage` API is unavailable, auth tokens (Supabase JWTs and refresh tokens) fall back to Base64 encoding, which is not encryption.

## Why This Matters
- **Base64 is reversible in milliseconds.** It is an encoding, not encryption. Anyone with file system access to the user's machine can decode the stored session and obtain the JWT access token and refresh token.
- **The refresh token is long-lived.** Even if the access token expires in 1 hour, the refresh token can generate new access tokens indefinitely until revoked. A stolen refresh token means persistent account compromise.
- **The electron-store `encryptionKey` provides weak protection.** The store is initialized with `encryptionKey: 'nimbus-auth-v1'` (line 25 of `token-storage.ts`), which is a hardcoded string shipped in the app binary. This uses `aes-256-cbc` under the hood, but since the key is in the source code, anyone who reads the binary can decrypt the store file. It is security through obscurity, not actual encryption.
- **`safeStorage` unavailability is rare but real.** It can happen on Linux without a keyring (e.g., headless environments, some minimal desktop environments), or if the app is run before `app.isReady()` resolves.

## Current State

**File: `src/main/auth/token-storage.ts`**

The `encryptValue` function (lines 41-48):
```typescript
function encryptValue(value: string): string {
  if (safeStorage.isEncryptionAvailable()) {
    const encrypted = safeStorage.encryptString(value)
    return encrypted.toString('base64')
  }
  // Fallback: store without OS-level encryption (still encrypted by electron-store)
  return Buffer.from(value).toString('base64')
}
```

The `decryptValue` function (lines 53-60):
```typescript
function decryptValue(encryptedValue: string): string {
  if (safeStorage.isEncryptionAvailable()) {
    const encrypted = Buffer.from(encryptedValue, 'base64')
    return safeStorage.decryptString(encrypted)
  }
  // Fallback: decode without OS-level decryption
  return Buffer.from(encryptedValue, 'base64').toString('utf-8')
}
```

The electron-store initialization (lines 22-28):
```typescript
storeInstance = new Store({
  name: 'nimbus-auth',
  encryptionKey: 'nimbus-auth-v1' // Basic encryption for the store file
})
```

**Storage location on macOS:** `~/Library/Application Support/nimbus/nimbus-auth.json`

## Steps

1. **Add a module-level flag to track whether safe storage is available.**

   In `src/main/auth/token-storage.ts`, add at the top:
   ```typescript
   let safeStorageWarningLogged = false
   ```

2. **Modify `encryptValue` to warn and refuse insecure storage (strict mode).**

   Replace the current `encryptValue` function:
   ```typescript
   function encryptValue(value: string): string {
     if (safeStorage.isEncryptionAvailable()) {
       const encrypted = safeStorage.encryptString(value)
       return encrypted.toString('base64')
     }

     // safeStorage is NOT available -- log a warning
     if (!safeStorageWarningLogged) {
       console.error(
         '[TokenStorage] WARNING: Electron safeStorage is not available. ' +
         'Tokens will be stored with weak encryption only (hardcoded key). ' +
         'This is insecure on shared or compromised systems. ' +
         'On Linux, install a keyring (gnome-keyring, kwallet, etc.).'
       )
       safeStorageWarningLogged = true
     }

     // Still use electron-store's built-in encryption (aes-256-cbc with hardcoded key)
     // but mark the value so we know it's not safeStorage-protected
     return `UNSAFE:${Buffer.from(value).toString('base64')}`
   }
   ```

3. **Update `decryptValue` to handle the `UNSAFE:` prefix.**

   ```typescript
   function decryptValue(encryptedValue: string): string {
     if (encryptedValue.startsWith('UNSAFE:')) {
       // Value was stored without safeStorage -- decode the base64 portion
       return Buffer.from(encryptedValue.slice(7), 'base64').toString('utf-8')
     }

     if (safeStorage.isEncryptionAvailable()) {
       const encrypted = Buffer.from(encryptedValue, 'base64')
       return safeStorage.decryptString(encrypted)
     }

     // safeStorage was available when stored but not now -- try base64 decode as last resort
     return Buffer.from(encryptedValue, 'base64').toString('utf-8')
   }
   ```

4. **Expose a function to check token storage security status.**

   Add to `src/main/auth/token-storage.ts`:
   ```typescript
   /**
    * Returns whether tokens are protected by OS-level encryption (safeStorage).
    * If false, tokens are stored with weak encryption only.
    */
   export function isTokenStorageSecure(): boolean {
     return safeStorage.isEncryptionAvailable()
   }
   ```

5. **Add an IPC handler to expose this status to the renderer.**

   In `src/main/ipc-handlers.ts`:
   ```typescript
   ipcMain.handle('auth:is-storage-secure', () => {
     return isTokenStorageSecure()
   })
   ```

   Update `src/preload/index.ts` and `src/preload/index.d.ts` accordingly.

6. **Display a warning banner in the renderer when storage is insecure.**

   In the Settings page or a global notification area, check `window.electron.auth.isStorageSecure()` and show:
   > "Your authentication tokens are stored with reduced security. Install a system keyring for full protection."

   This is most relevant on Linux. On macOS, `safeStorage` uses Keychain and is always available after `app.isReady()`.

7. **Rotate the electron-store encryption key.**

   The hardcoded `'nimbus-auth-v1'` key is shipped in the app binary. While this is standard practice for electron-store (it prevents casual file reads), it should NOT be considered "encrypted" in any security documentation. Update the comment:
   ```typescript
   storeInstance = new Store({
     name: 'nimbus-auth',
     encryptionKey: 'nimbus-auth-v1' // Obfuscation only -- not a security boundary
   })
   ```

8. **(Optional, stricter) Refuse to store tokens entirely if safeStorage is unavailable.**

   If the security posture requires it, `storeSession` can throw instead of falling back:
   ```typescript
   export async function storeSession(session: Session): Promise<void> {
     if (!safeStorage.isEncryptionAvailable()) {
       throw new Error(
         'Cannot store authentication tokens securely. ' +
         'Electron safeStorage is not available on this system.'
       )
     }
     const store = await getStore()
     const sessionJson = JSON.stringify(session)
     store.set(STORAGE_KEYS.SESSION, encryptValue(sessionJson))
   }
   ```
   This forces the user to set up a keyring on Linux. The trade-off is that the app will not work on systems without a keyring.

## Verification

1. **macOS (normal case):** Start the app, sign in, confirm tokens are stored and retrievable. `isEncryptionAvailable()` should return `true`. Inspect `~/Library/Application Support/nimbus/nimbus-auth.json` -- the session value should be a long base64 blob (safeStorage output), not a recognizable JWT.

2. **Simulated unavailability test:** Temporarily mock `safeStorage.isEncryptionAvailable` to return `false` in a test build. Confirm:
   - A warning is logged to the console.
   - The `UNSAFE:` prefix is present in the stored value (or the strict mode throws an error).
   - The renderer shows a security warning banner.

3. **Existing sessions migration:** If a user has tokens stored with the old Base64 fallback format (no `UNSAFE:` prefix, and safeStorage now available), confirm `decryptValue` can still read them. The current code path handles this because it tries `safeStorage.decryptString` first and falls through.

## Estimated Effort
2-3 hours (token storage changes + IPC + renderer warning banner)
