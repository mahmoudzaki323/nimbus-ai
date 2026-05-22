/**
 * AI Key Manager
 *
 * Manages AI API key lifecycle and proxy mode.
 *
 * **Proxy mode (default, secure — C-7):**
 * - Desktop app sends AI requests to POST /ai/proxy on the backend
 * - Backend holds the API key and forwards to xAI/Gemini
 * - API key never reaches the desktop client
 *
 * **Direct mode (legacy/fallback):**
 * - Fetches the key from the backend via GET /config/ai-key
 * - Caches the key in memory and persists to disk using Electron's safeStorage
 * - Falls back to env vars (GROK_API_KEY / GEMINI_API_KEY)
 *
 * Proxy mode is used when the backend supports POST /ai/proxy.
 * Direct mode is the fallback for older backends or when env vars are set.
 */

import { safeStorage, BrowserWindow } from 'electron'
import { getSyncApiClient } from './api-client'
import { getActiveProvider } from '../ai/ai-client'
import { setQuotaExceeded } from '../quota-cache'

/**
 * Custom error thrown when the user's monthly AI quota is exceeded.
 */
export class QuotaExceededError extends Error {
  public periodEnd: string
  constructor(periodEnd: string) {
    super('Monthly AI usage limit reached')
    this.name = 'QuotaExceededError'
    this.periodEnd = periodEnd
  }
}

// ============================================================================
// Constants
// ============================================================================

/** Auto-refresh interval: 24 hours */
const REFRESH_INTERVAL_MS = 24 * 60 * 60 * 1000

/** Storage key for the encrypted AI key */
const STORAGE_KEY_AI_KEY = 'ai.grokKey'
const STORAGE_KEY_AI_KEY_EXPIRES = 'ai.grokKeyExpiresAt'

// ============================================================================
// Lazy store loader (same pattern as token-storage.ts)
// ============================================================================

let storeInstance: any = null

async function getStore() {
  if (!storeInstance) {
    const Store = (await import('electron-store')).default
    storeInstance = new Store({
      name: 'nimbus-ai-keys',
      encryptionKey: 'nimbus-ai-keys-v1'
    })
  }
  return storeInstance
}

function encryptValue(value: string): string {
  if (safeStorage.isEncryptionAvailable()) {
    const encrypted = safeStorage.encryptString(value)
    return encrypted.toString('base64')
  }
  throw new Error(
    'Cannot securely store AI key: OS keychain (safeStorage) is not available. ' +
    'Key will remain in memory only for this session.'
  )
}

function decryptValue(encryptedValue: string): string {
  if (safeStorage.isEncryptionAvailable()) {
    try {
      const encrypted = Buffer.from(encryptedValue, 'base64')
      return safeStorage.decryptString(encrypted)
    } catch {
      // safeStorage decryption failed — value may have been stored as plain base64
      // before the C-4 fix. Fall through to plain base64 decode for backward compat.
      return Buffer.from(encryptedValue, 'base64').toString('utf-8')
    }
  }
  // safeStorage not available — try plain base64 (legacy fallback for reading old values)
  return Buffer.from(encryptedValue, 'base64').toString('utf-8')
}

// ============================================================================
// AiKeyManager Class
// ============================================================================

export class AiKeyManager {
  private key: string | null = null
  private expiresAt: Date | null = null
  private refreshTimer: ReturnType<typeof setInterval> | null = null

  /** Cached direct key for Prompt B (memory only, not persisted to disk). */
  private directKey: string | null = null
  private directKeyExpiresAt: Date | null = null

  /** Whether to use the backend proxy (POST /ai/proxy) instead of distributing the raw key. */
  private _useProxy = true

  /**
   * Whether proxy mode is active.
   * When true, the desktop app sends AI requests through the backend proxy
   * and the raw API key is never exposed to the client.
   */
  get useProxy(): boolean {
    return this._useProxy
  }

  /**
   * Enable or disable proxy mode.
   * Proxy mode is the default and recommended mode (C-7 security fix).
   * Direct mode is only used as a fallback when env vars are set or
   * the backend doesn't support the proxy endpoint.
   */
  setProxyMode(enabled: boolean): void {
    this._useProxy = enabled
    console.log(`[AiKeyManager] Proxy mode ${enabled ? 'enabled' : 'disabled'}`)
  }

  /**
   * Get the SyncApiClient for proxy requests.
   * Returns the singleton SyncApiClient that the proxy client will use
   * to send AI requests through POST /ai/proxy.
   */
  getProxyApiClient(): ReturnType<typeof getSyncApiClient> {
    return getSyncApiClient()
  }

  /**
   * Fetch a Gemini API key for direct calls (bypasses API Gateway 29s timeout).
   * Used for Prompt B which is text-only and can take 30-90s.
   *
   * Returns the raw key string or null if unavailable.
   * Cached in memory only (not persisted to disk).
   */
  async getDirectKey(): Promise<string | null> {
    // Return cached key if still valid
    if (this.directKey && this.directKeyExpiresAt && this.directKeyExpiresAt > new Date()) {
      return this.directKey
    }

    try {
      const apiClient = getSyncApiClient()
      const response = await apiClient.getAiKey()

      if (response.success && response.data?.key && response.data.expiresAt) {
        this.directKey = response.data.key
        this.directKeyExpiresAt = new Date(response.data.expiresAt)
        console.log('[AiKeyManager] Direct key fetched for Prompt B, expires at:', this.directKeyExpiresAt.toISOString())
        return this.directKey
      }

      return null
    } catch (error) {
      console.warn('[AiKeyManager] Failed to fetch direct AI key:', error instanceof Error ? error.message : error)
      return null
    }
  }

  /**
   * Get the current AI key, fetching from disk cache or backend if needed.
   *
   * In proxy mode, this returns a placeholder string since the actual key
   * is never needed on the client side (it lives on the backend).
   */
  async getKey(): Promise<string> {
    // In proxy mode, the client never needs the raw key.
    // Return a sentinel value — the AIProxyClient will use
    // the SyncApiClient to route through POST /ai/proxy instead.
    if (this._useProxy) {
      return 'proxy-mode'
    }

    // Gemini uses env var directly — skip disk cache (which may hold a Grok key)
    if (getActiveProvider() === 'gemini') {
      if (this.key && this.expiresAt && this.expiresAt > new Date()) {
        return this.key
      }
      return this.refreshKey()
    }

    // Check in-memory cache
    if (this.key && this.expiresAt && this.expiresAt > new Date()) {
      return this.key
    }

    // Try loading from disk
    const stored = await this.loadFromDisk()
    if (stored) {
      this.key = stored.key
      this.expiresAt = stored.expiresAt
      if (this.expiresAt > new Date()) {
        return this.key
      }
    }

    // Fetch from backend
    return this.refreshKey()
  }

  /**
   * Force refresh the key from the backend.
   *
   * In proxy mode, this is a no-op (returns the sentinel).
   * In direct mode:
   *   For Gemini: uses GEMINI_API_KEY env var directly (no backend).
   *   For Grok: fetches from backend, falls back to GROK_API_KEY env var.
   */
  async refreshKey(): Promise<string> {
    // In proxy mode, no key is needed on the client
    if (this._useProxy) {
      return 'proxy-mode'
    }

    // Gemini uses env var directly — no backend key fetching
    if (getActiveProvider() === 'gemini') {
      return this.fallbackToEnvKey()
    }

    try {
      const apiClient = getSyncApiClient()
      const response = await apiClient.getAiKey()

      if (response.success && response.data) {
        // Check if quota is exceeded — backend returns key: null in this case
        if (response.data.quotaExceeded) {
          const periodEnd = response.data.periodEnd || new Date().toISOString()
          console.warn('[AiKeyManager] Monthly AI usage quota exceeded, period ends:', periodEnd)

          // Update quota cache so next recording start is blocked instantly
          setQuotaExceeded(true, periodEnd)

          // Notify renderer windows
          for (const win of BrowserWindow.getAllWindows()) {
            win.webContents.send('usage:quota-exceeded', { periodEnd })
          }

          throw new QuotaExceededError(periodEnd)
        }

        if (!response.data.key || !response.data.expiresAt) {
          return this.fallbackToEnvKey('Backend returned no key')
        }

        this.key = response.data.key
        this.expiresAt = new Date(response.data.expiresAt)

        // Persist to disk
        await this.saveToDisk(this.key, this.expiresAt)

        console.log('[AiKeyManager] Key refreshed from backend, expires at:', this.expiresAt.toISOString())
        return this.key
      }

      // Backend returned an error — try env fallback
      return this.fallbackToEnvKey(response.error)
    } catch (error) {
      // Re-throw QuotaExceededError — don't fall back to env key
      if (error instanceof QuotaExceededError) {
        throw error
      }
      // Network/SSL error — try env fallback
      const message = error instanceof Error ? error.message : 'Unknown error'
      return this.fallbackToEnvKey(message)
    }
  }

  /**
   * Fall back to the API key environment variable for the active provider.
   * Checks GEMINI_API_KEY for Gemini, GROK_API_KEY for Grok.
   */
  private fallbackToEnvKey(backendError?: string): string {
    const provider = getActiveProvider()

    // For Gemini, always use the env var (no backend key fetching)
    if (provider === 'gemini') {
      const geminiKey = process.env.GEMINI_API_KEY
      if (geminiKey) {
        console.log('[AiKeyManager] Using GEMINI_API_KEY from env')
        this.key = geminiKey
        this.expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000)
        return this.key
      }
      throw new Error('GEMINI_API_KEY not set in environment. Get one at https://aistudio.google.com/apikey')
    }

    const envKey = process.env.GROK_API_KEY
    if (envKey) {
      console.warn(
        `[AiKeyManager] Backend unavailable (${backendError}), using GROK_API_KEY from env`
      )
      this.key = envKey
      // Set a 24h expiry for the env key so it gets re-checked later
      this.expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000)
      return this.key
    }

    throw new Error(`Failed to fetch AI key: ${backendError || 'Unknown error'}`)
  }

  /**
   * Start auto-refresh timer (every 24 hours).
   */
  startAutoRefresh(): void {
    if (this.refreshTimer) {
      return
    }

    this.refreshTimer = setInterval(async () => {
      try {
        await this.refreshKey()
      } catch (error) {
        console.error('[AiKeyManager] Auto-refresh failed:', error)
      }
    }, REFRESH_INTERVAL_MS)

    console.log('[AiKeyManager] Auto-refresh started (every 24h)')
  }

  /**
   * Stop the auto-refresh timer.
   */
  stopAutoRefresh(): void {
    if (this.refreshTimer) {
      clearInterval(this.refreshTimer)
      this.refreshTimer = null
      console.log('[AiKeyManager] Auto-refresh stopped')
    }
  }

  /**
   * Clear the cached key from memory and disk.
   */
  async clearKey(): Promise<void> {
    this.key = null
    this.expiresAt = null
    const store = await getStore()
    store.delete(STORAGE_KEY_AI_KEY)
    store.delete(STORAGE_KEY_AI_KEY_EXPIRES)
  }

  // --------------------------------------------------------------------------
  // Disk persistence
  // --------------------------------------------------------------------------

  private async saveToDisk(key: string, expiresAt: Date): Promise<void> {
    try {
      const store = await getStore()
      store.set(STORAGE_KEY_AI_KEY, encryptValue(key))
      store.set(STORAGE_KEY_AI_KEY_EXPIRES, expiresAt.toISOString())
    } catch (error) {
      console.warn(
        '[AiKeyManager] Key not persisted to disk — safeStorage unavailable.',
        'Key will remain in memory only for this session.',
        error instanceof Error ? error.message : error
      )
    }
  }

  private async loadFromDisk(): Promise<{ key: string; expiresAt: Date } | null> {
    try {
      const store = await getStore()
      const encryptedKey = store.get(STORAGE_KEY_AI_KEY) as string | undefined
      const expiresAtStr = store.get(STORAGE_KEY_AI_KEY_EXPIRES) as string | undefined

      if (!encryptedKey || !expiresAtStr) {
        return null
      }

      const key = decryptValue(encryptedKey)
      const expiresAt = new Date(expiresAtStr)

      return { key, expiresAt }
    } catch (error) {
      console.error('[AiKeyManager] Failed to load key from disk:', error)
      return null
    }
  }
}

// ============================================================================
// Singleton Instance
// ============================================================================

let aiKeyManagerInstance: AiKeyManager | null = null

export function getAiKeyManager(): AiKeyManager {
  if (!aiKeyManagerInstance) {
    aiKeyManagerInstance = new AiKeyManager()
  }
  return aiKeyManagerInstance
}
