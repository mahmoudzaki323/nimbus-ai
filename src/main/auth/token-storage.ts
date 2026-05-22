/**
 * Token Storage Module
 * Securely stores Supabase sessions using Electron's safeStorage API
 */

import { safeStorage } from 'electron'
import type { Session } from '@supabase/supabase-js'
import type { AuthTokens } from '../../shared/types/auth'

// Storage keys
const STORAGE_KEYS = {
  SESSION: 'auth.session',
  USER_EMAIL: 'auth.userEmail'
} as const

// Prefix for values stored without OS-level encryption
const UNSAFE_PREFIX = 'UNSAFE:'

// Lazy-loaded store instance
let storeInstance: any = null

// Get or initialize electron-store (lazy loaded to handle ESM)
async function getStore() {
  if (!storeInstance) {
    const Store = (await import('electron-store')).default
    storeInstance = new Store({
      name: 'nimbus-auth',
      encryptionKey: 'nimbus-auth-v1' // Obfuscation only -- not a security boundary
    })
  }
  return storeInstance
}

/**
 * Check if safeStorage is available (requires app to be ready)
 */
export function isEncryptionAvailable(): boolean {
  return safeStorage.isEncryptionAvailable()
}

/**
 * Check whether token storage is using OS-level encryption (Keychain/DPAPI).
 * Returns false on systems without safeStorage (e.g. Linux without a keyring).
 */
export function isTokenStorageSecure(): boolean {
  return safeStorage.isEncryptionAvailable()
}

/**
 * Check if Electron's safeStorage API is available for secure credential storage.
 */
export function isSafeStorageAvailable(): boolean {
  return safeStorage.isEncryptionAvailable()
}

/**
 * Encrypt a string value using safeStorage.
 * Throws if safeStorage is unavailable — callers must catch and handle gracefully.
 */
function encryptValue(value: string): string {
  if (safeStorage.isEncryptionAvailable()) {
    const encrypted = safeStorage.encryptString(value)
    return encrypted.toString('base64')
  }
  throw new Error(
    'Cannot securely store credentials: OS keychain (safeStorage) is not available. ' +
    'Re-authentication will be required each session.'
  )
}

/**
 * Decrypt a string value using safeStorage
 */
function decryptValue(encryptedValue: string): string {
  // Handle values stored without OS-level encryption
  if (encryptedValue.startsWith(UNSAFE_PREFIX)) {
    return Buffer.from(encryptedValue.slice(UNSAFE_PREFIX.length), 'base64').toString('utf-8')
  }

  if (safeStorage.isEncryptionAvailable()) {
    try {
      const encrypted = Buffer.from(encryptedValue, 'base64')
      return safeStorage.decryptString(encrypted)
    } catch {
      // safeStorage was available when stored but decryption failed —
      // try plain base64 as a last resort (covers edge cases like
      // migrating from a system where safeStorage was previously unavailable)
      try {
        return Buffer.from(encryptedValue, 'base64').toString('utf-8')
      } catch {
        throw new Error('Failed to decrypt stored value')
      }
    }
  }

  // safeStorage not available — assume plain base64 (legacy fallback)
  return Buffer.from(encryptedValue, 'base64').toString('utf-8')
}

/**
 * Store Supabase session securely.
 * If safeStorage is unavailable, the session is NOT persisted to disk —
 * the user will need to re-authenticate each session.
 */
export async function storeSession(session: Session): Promise<void> {
  try {
    const store = await getStore()
    const sessionJson = JSON.stringify(session)
    store.set(STORAGE_KEYS.SESSION, encryptValue(sessionJson))
  } catch (error) {
    console.warn(
      '[TokenStorage] Session not persisted — safeStorage unavailable.',
      'User will need to re-authenticate next session.',
      error instanceof Error ? error.message : error
    )
  }
}

/**
 * Retrieve stored Supabase session
 */
export async function getStoredSession(): Promise<Session | null> {
  const store = await getStore()
  const encrypted = store.get(STORAGE_KEYS.SESSION) as string | undefined
  if (!encrypted) return null

  try {
    const sessionJson = decryptValue(encrypted)
    return JSON.parse(sessionJson) as Session
  } catch {
    await clearSession()
    return null
  }
}

/**
 * Get tokens in legacy format (for API compatibility)
 */
export async function getTokens(): Promise<AuthTokens | null> {
  const session = await getStoredSession()
  if (!session) return null

  return {
    accessToken: session.access_token,
    idToken: session.access_token, // Supabase uses single JWT
    refreshToken: session.refresh_token,
    expiresAt: session.expires_at ? session.expires_at * 1000 : Date.now() + 3600000
  }
}

/**
 * Store tokens (legacy interface - converts to session format)
 */
export async function storeTokens(tokens: AuthTokens): Promise<void> {
  // Convert to session format for storage
  const session: Session = {
    access_token: tokens.accessToken,
    refresh_token: tokens.refreshToken,
    expires_at: Math.floor(tokens.expiresAt / 1000),
    expires_in: Math.floor((tokens.expiresAt - Date.now()) / 1000),
    token_type: 'bearer',
    user: {
      id: '',
      app_metadata: {},
      user_metadata: {},
      aud: 'authenticated',
      created_at: ''
    }
  }
  await storeSession(session)
}

/**
 * Get the access token only
 */
export async function getAccessToken(): Promise<string | null> {
  const session = await getStoredSession()
  return session?.access_token || null
}

/**
 * Get the refresh token only
 */
export async function getRefreshToken(): Promise<string | null> {
  const session = await getStoredSession()
  return session?.refresh_token || null
}

/**
 * Check if tokens are expired
 */
export async function areTokensExpired(): Promise<boolean> {
  const session = await getStoredSession()
  if (!session?.expires_at) return true

  // Add 5 minute buffer before expiration
  const bufferMs = 5 * 60 * 1000
  return Date.now() >= session.expires_at * 1000 - bufferMs
}

/**
 * Get token expiration time
 */
export async function getTokenExpiresAt(): Promise<number | null> {
  const session = await getStoredSession()
  return session?.expires_at ? session.expires_at * 1000 : null
}

/**
 * Store user email for display purposes.
 * Silently skips persistence if safeStorage is unavailable.
 */
export async function storeUserEmail(email: string): Promise<void> {
  try {
    const store = await getStore()
    store.set(STORAGE_KEYS.USER_EMAIL, encryptValue(email))
  } catch (error) {
    console.warn(
      '[TokenStorage] Email not persisted — safeStorage unavailable.',
      error instanceof Error ? error.message : error
    )
  }
}

/**
 * Get stored user email
 */
export async function getUserEmail(): Promise<string | null> {
  const store = await getStore()
  const email = store.get(STORAGE_KEYS.USER_EMAIL) as string | undefined
  if (!email) return null

  try {
    return decryptValue(email)
  } catch {
    return null
  }
}

/**
 * Clear stored session and user data
 */
export async function clearSession(): Promise<void> {
  const store = await getStore()
  store.delete(STORAGE_KEYS.SESSION)
  store.delete(STORAGE_KEYS.USER_EMAIL)
}

/**
 * Clear all stored tokens (alias for clearSession)
 */
export const clearTokens = clearSession

/**
 * Check if user has stored credentials
 */
export async function hasStoredCredentials(): Promise<boolean> {
  return !!(await getRefreshToken())
}

/**
 * Check if user is currently authenticated (has valid, non-expired tokens)
 */
export async function isAuthenticated(): Promise<boolean> {
  const accessToken = await getAccessToken()
  if (!accessToken) return false

  // Check if tokens are expired
  if (await areTokensExpired()) {
    return false
  }

  return true
}
