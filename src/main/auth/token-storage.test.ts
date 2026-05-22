import { beforeEach, describe, expect, it, vi } from 'vitest'

// Mock electron safeStorage
const mockIsEncryptionAvailable = vi.fn()
const mockEncryptString = vi.fn()
const mockDecryptString = vi.fn()

vi.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: () => mockIsEncryptionAvailable(),
    encryptString: (value: string) => mockEncryptString(value),
    decryptString: (buffer: Buffer) => mockDecryptString(buffer)
  }
}))

// In-memory store mock
const storeData = new Map<string, unknown>()
const mockStore = {
  get: vi.fn((key: string) => storeData.get(key)),
  set: vi.fn((key: string, value: unknown) => storeData.set(key, value)),
  delete: vi.fn((key: string) => storeData.delete(key))
}

vi.mock('electron-store', () => ({
  default: class {
    get = mockStore.get
    set = mockStore.set
    delete = mockStore.delete
  }
}))

import type { Session } from '@supabase/supabase-js'
import {
  storeSession,
  getStoredSession,
  clearSession,
  getTokens,
  storeTokens,
  getAccessToken,
  getRefreshToken,
  areTokensExpired,
  getTokenExpiresAt,
  storeUserEmail,
  getUserEmail,
  clearTokens,
  hasStoredCredentials,
  isAuthenticated,
  isEncryptionAvailable,
  isTokenStorageSecure,
  isSafeStorageAvailable
} from './token-storage'

function makeSession(overrides: Partial<Session> = {}): Session {
  return {
    access_token: 'test-access-token',
    refresh_token: 'test-refresh-token',
    expires_at: Math.floor(Date.now() / 1000) + 3600, // 1 hour from now
    expires_in: 3600,
    token_type: 'bearer',
    user: {
      id: 'user-123',
      app_metadata: {},
      user_metadata: {},
      aud: 'authenticated',
      created_at: '2024-01-01T00:00:00Z'
    },
    ...overrides
  }
}

describe('token-storage', () => {
  beforeEach(() => {
    storeData.clear()
    mockStore.get.mockClear()
    mockStore.set.mockClear()
    mockStore.delete.mockClear()
    mockIsEncryptionAvailable.mockReturnValue(true)
    mockEncryptString.mockImplementation((value: string) => Buffer.from(`enc:${value}`))
    mockDecryptString.mockImplementation((buffer: Buffer) => {
      const str = buffer.toString()
      if (str.startsWith('enc:')) return str.slice(4)
      throw new Error('Decryption failed')
    })
  })

  // ---- Encryption helpers ----

  describe('isEncryptionAvailable', () => {
    it('returns true when safeStorage is available', () => {
      mockIsEncryptionAvailable.mockReturnValue(true)
      expect(isEncryptionAvailable()).toBe(true)
    })

    it('returns false when safeStorage is unavailable', () => {
      mockIsEncryptionAvailable.mockReturnValue(false)
      expect(isEncryptionAvailable()).toBe(false)
    })
  })

  describe('isTokenStorageSecure', () => {
    it('delegates to safeStorage.isEncryptionAvailable', () => {
      mockIsEncryptionAvailable.mockReturnValue(true)
      expect(isTokenStorageSecure()).toBe(true)

      mockIsEncryptionAvailable.mockReturnValue(false)
      expect(isTokenStorageSecure()).toBe(false)
    })
  })

  describe('isSafeStorageAvailable', () => {
    it('delegates to safeStorage.isEncryptionAvailable', () => {
      mockIsEncryptionAvailable.mockReturnValue(true)
      expect(isSafeStorageAvailable()).toBe(true)
    })
  })

  // ---- Session storage ----

  describe('storeSession', () => {
    it('encrypts and persists session to store', async () => {
      const session = makeSession()
      await storeSession(session)

      expect(mockStore.set).toHaveBeenCalledTimes(1)
      const [key, value] = mockStore.set.mock.calls[0]
      expect(key).toBe('auth.session')
      // Value should be base64 of the encrypted buffer
      expect(typeof value).toBe('string')
      expect(mockEncryptString).toHaveBeenCalledWith(JSON.stringify(session))
    })

    it('silently skips persistence when safeStorage is unavailable', async () => {
      mockIsEncryptionAvailable.mockReturnValue(false)
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

      await storeSession(makeSession())

      expect(mockStore.set).not.toHaveBeenCalled()
      warnSpy.mockRestore()
    })
  })

  describe('getStoredSession', () => {
    it('returns null when no session is stored', async () => {
      const result = await getStoredSession()
      expect(result).toBeNull()
    })

    it('decrypts and returns stored session', async () => {
      const session = makeSession()
      // Simulate a stored encrypted value
      await storeSession(session)

      const result = await getStoredSession()
      expect(result).toEqual(session)
    })

    it('clears session and returns null on corrupted data', async () => {
      storeData.set('auth.session', 'corrupted-not-base64-!@#')
      mockDecryptString.mockImplementation(() => {
        throw new Error('Decryption failed')
      })
      // Also make the base64 fallback produce invalid JSON
      const originalFrom = Buffer.from
      vi.spyOn(Buffer, 'from').mockImplementation((...args: unknown[]) => {
        // If called with the corrupted value for decryption fallback, return non-JSON
        if (args[0] === 'corrupted-not-base64-!@#' && args[1] === 'base64') {
          return originalFrom('not-json', 'utf-8') as any
        }
        return (originalFrom as any)(...args)
      })

      const result = await getStoredSession()
      expect(result).toBeNull()
      expect(mockStore.delete).toHaveBeenCalledWith('auth.session')

      vi.restoreAllMocks()
      // Restore encryption mock after restoreAllMocks
      mockIsEncryptionAvailable.mockReturnValue(true)
    })
  })

  describe('clearSession', () => {
    it('deletes session and email keys from store', async () => {
      storeData.set('auth.session', 'something')
      storeData.set('auth.userEmail', 'something')

      await clearSession()

      expect(mockStore.delete).toHaveBeenCalledWith('auth.session')
      expect(mockStore.delete).toHaveBeenCalledWith('auth.userEmail')
    })
  })

  describe('clearTokens', () => {
    it('is an alias for clearSession', () => {
      expect(clearTokens).toBe(clearSession)
    })
  })

  // ---- Token accessors ----

  describe('getTokens', () => {
    it('returns null when no session stored', async () => {
      expect(await getTokens()).toBeNull()
    })

    it('converts session to AuthTokens format', async () => {
      const session = makeSession({ expires_at: 1700000000 })
      await storeSession(session)

      const tokens = await getTokens()
      expect(tokens).toEqual({
        accessToken: 'test-access-token',
        idToken: 'test-access-token',
        refreshToken: 'test-refresh-token',
        expiresAt: 1700000000 * 1000
      })
    })
  })

  describe('storeTokens', () => {
    it('converts AuthTokens to session format and stores', async () => {
      const expiresAt = Date.now() + 3600000
      await storeTokens({
        accessToken: 'at',
        idToken: 'it',
        refreshToken: 'rt',
        expiresAt
      })

      expect(mockStore.set).toHaveBeenCalled()
      // Verify session was stored — retrieve it
      const session = await getStoredSession()
      expect(session?.access_token).toBe('at')
      expect(session?.refresh_token).toBe('rt')
      expect(session?.token_type).toBe('bearer')
    })
  })

  describe('getAccessToken', () => {
    it('returns null when no session', async () => {
      expect(await getAccessToken()).toBeNull()
    })

    it('returns the access_token from stored session', async () => {
      await storeSession(makeSession({ access_token: 'my-access' }))
      expect(await getAccessToken()).toBe('my-access')
    })
  })

  describe('getRefreshToken', () => {
    it('returns null when no session', async () => {
      expect(await getRefreshToken()).toBeNull()
    })

    it('returns the refresh_token from stored session', async () => {
      await storeSession(makeSession({ refresh_token: 'my-refresh' }))
      expect(await getRefreshToken()).toBe('my-refresh')
    })
  })

  // ---- Expiration checks ----

  describe('areTokensExpired', () => {
    it('returns true when no session stored', async () => {
      expect(await areTokensExpired()).toBe(true)
    })

    it('returns false when session expires well in the future', async () => {
      const futureExpiry = Math.floor(Date.now() / 1000) + 7200 // 2 hours from now
      await storeSession(makeSession({ expires_at: futureExpiry }))
      expect(await areTokensExpired()).toBe(false)
    })

    it('returns true when session is within 5min buffer of expiry', async () => {
      const nearExpiry = Math.floor(Date.now() / 1000) + 200 // 3.3 min from now, inside 5min buffer
      await storeSession(makeSession({ expires_at: nearExpiry }))
      expect(await areTokensExpired()).toBe(true)
    })

    it('returns true when session is already expired', async () => {
      const pastExpiry = Math.floor(Date.now() / 1000) - 100
      await storeSession(makeSession({ expires_at: pastExpiry }))
      expect(await areTokensExpired()).toBe(true)
    })
  })

  describe('getTokenExpiresAt', () => {
    it('returns null when no session', async () => {
      expect(await getTokenExpiresAt()).toBeNull()
    })

    it('returns expiry in milliseconds', async () => {
      await storeSession(makeSession({ expires_at: 1700000000 }))
      expect(await getTokenExpiresAt()).toBe(1700000000 * 1000)
    })
  })

  // ---- User email ----

  describe('storeUserEmail', () => {
    it('encrypts and stores email', async () => {
      await storeUserEmail('user@example.com')

      expect(mockStore.set).toHaveBeenCalledTimes(1)
      expect(mockStore.set.mock.calls[0][0]).toBe('auth.userEmail')
      expect(mockEncryptString).toHaveBeenCalledWith('user@example.com')
    })

    it('silently skips when safeStorage unavailable', async () => {
      mockIsEncryptionAvailable.mockReturnValue(false)
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

      await storeUserEmail('user@example.com')

      expect(mockStore.set).not.toHaveBeenCalled()
      warnSpy.mockRestore()
    })
  })

  describe('getUserEmail', () => {
    it('returns null when no email stored', async () => {
      expect(await getUserEmail()).toBeNull()
    })

    it('decrypts and returns stored email', async () => {
      await storeUserEmail('user@example.com')
      expect(await getUserEmail()).toBe('user@example.com')
    })

    it('returns null on decryption failure', async () => {
      storeData.set('auth.userEmail', 'garbage')
      // Make safeStorage decryption throw
      mockDecryptString.mockImplementation(() => {
        throw new Error('Decryption failed')
      })
      // Also make base64 fallback throw by temporarily breaking Buffer.from
      const originalFrom = Buffer.from
      vi.spyOn(Buffer, 'from').mockImplementation((...args: unknown[]) => {
        if (args[0] === 'garbage' && args[1] === 'base64') {
          throw new Error('Bad base64')
        }
        return (originalFrom as any)(...args)
      })

      expect(await getUserEmail()).toBeNull()

      vi.restoreAllMocks()
      // Restore encryption mock after restoreAllMocks
      mockIsEncryptionAvailable.mockReturnValue(true)
      mockEncryptString.mockImplementation((value: string) => Buffer.from(`enc:${value}`))
      mockDecryptString.mockImplementation((buffer: Buffer) => {
        const str = buffer.toString()
        if (str.startsWith('enc:')) return str.slice(4)
        throw new Error('Decryption failed')
      })
    })
  })

  // ---- Credential checks ----

  describe('hasStoredCredentials', () => {
    it('returns false when no session', async () => {
      expect(await hasStoredCredentials()).toBe(false)
    })

    it('returns true when refresh token exists', async () => {
      await storeSession(makeSession())
      expect(await hasStoredCredentials()).toBe(true)
    })
  })

  describe('isAuthenticated', () => {
    it('returns false when no session', async () => {
      expect(await isAuthenticated()).toBe(false)
    })

    it('returns true when tokens are valid and not expired', async () => {
      const futureExpiry = Math.floor(Date.now() / 1000) + 7200
      await storeSession(makeSession({ expires_at: futureExpiry }))
      expect(await isAuthenticated()).toBe(true)
    })

    it('returns false when tokens are expired', async () => {
      const pastExpiry = Math.floor(Date.now() / 1000) - 100
      await storeSession(makeSession({ expires_at: pastExpiry }))
      expect(await isAuthenticated()).toBe(false)
    })
  })

  // ---- UNSAFE prefix fallback ----

  describe('UNSAFE: prefix decryption fallback', () => {
    it('decrypts values with UNSAFE: prefix using plain base64', async () => {
      const email = 'test@example.com'
      const unsafeValue = 'UNSAFE:' + Buffer.from(email, 'utf-8').toString('base64')
      storeData.set('auth.userEmail', unsafeValue)

      const result = await getUserEmail()
      expect(result).toBe(email)
    })
  })
})
