import { beforeEach, describe, expect, it, vi } from 'vitest'

// ---- Mock Supabase client ----
const mockSignUp = vi.fn()
const mockSignInWithPassword = vi.fn()
const mockSignOut = vi.fn()
const mockGetUser = vi.fn()
const mockGetSession = vi.fn()
const mockSetSession = vi.fn()
const mockRefreshSession = vi.fn()
const mockVerifyOtp = vi.fn()
const mockResend = vi.fn()
const mockResetPasswordForEmail = vi.fn()
const mockUpdateUser = vi.fn()
const mockSignInWithOAuth = vi.fn()
const mockExchangeCodeForSession = vi.fn()
const mockReauthenticate = vi.fn()

const mockSupabaseAuth = {
  signUp: mockSignUp,
  signInWithPassword: mockSignInWithPassword,
  signOut: mockSignOut,
  getUser: mockGetUser,
  getSession: mockGetSession,
  setSession: mockSetSession,
  refreshSession: mockRefreshSession,
  verifyOtp: mockVerifyOtp,
  resend: mockResend,
  resetPasswordForEmail: mockResetPasswordForEmail,
  updateUser: mockUpdateUser,
  signInWithOAuth: mockSignInWithOAuth,
  exchangeCodeForSession: mockExchangeCodeForSession,
  reauthenticate: mockReauthenticate
}

const mockCreateClient = vi.fn(() => ({ auth: mockSupabaseAuth }))

vi.mock('@supabase/supabase-js', () => ({
  createClient: (...args: unknown[]) => mockCreateClient(...args)
}))

// ---- Mock auth config ----
vi.mock('../../shared/config/auth', () => ({
  authConfig: {
    supabaseUrl: 'https://test.supabase.co',
    supabaseAnonKey: 'test-anon-key',
    redirectUrl: 'nimbus://auth/callback'
  },
  AuthErrorCodes: {
    USER_NOT_FOUND: 'UserNotFoundException',
    USER_NOT_CONFIRMED: 'UserNotConfirmedException',
    NOT_AUTHORIZED: 'NotAuthorizedException',
    USERNAME_EXISTS: 'UsernameExistsException',
    INVALID_PASSWORD: 'InvalidPasswordException',
    INVALID_PARAMETER: 'InvalidParameterException',
    CODE_MISMATCH: 'CodeMismatchException',
    EXPIRED_CODE: 'ExpiredCodeException',
    LIMIT_EXCEEDED: 'LimitExceededException',
    TOO_MANY_REQUESTS: 'TooManyRequestsException',
    PASSWORD_RESET_REQUIRED: 'PasswordResetRequiredException',
    NETWORK_ERROR: 'NetworkError',
    UNKNOWN_ERROR: 'UnknownError',
    TOKEN_EXPIRED: 'TokenExpired',
    TOKEN_INVALID: 'TokenInvalid',
    NO_CURRENT_USER: 'NoCurrentUser'
  },
  getAuthErrorMessage: (code: string) => `Error: ${code}`
}))

// ---- Mock token-storage ----
const mockStoreSession = vi.fn()
const mockClearSession = vi.fn()
const mockGetStoredSession = vi.fn()
const mockStoreUserEmail = vi.fn()

vi.mock('./token-storage', () => ({
  storeSession: (...args: unknown[]) => mockStoreSession(...args),
  clearSession: (...args: unknown[]) => mockClearSession(...args),
  getStoredSession: (...args: unknown[]) => mockGetStoredSession(...args),
  storeUserEmail: (...args: unknown[]) => mockStoreUserEmail(...args)
}))

// ---- Mock Electron ----
const send = vi.fn()
let windows: Array<{ webContents: { send: typeof send } }> = []

vi.mock('electron', () => ({
  BrowserWindow: {
    getAllWindows: () => windows
  },
  net: {
    isOnline: () => true
  }
}))

// Import AFTER mocks are set up — resets the singleton between tests
let signUp: typeof import('./supabase-service').signUp
let signIn: typeof import('./supabase-service').signIn
let signOut: typeof import('./supabase-service').signOut
let getCurrentUser: typeof import('./supabase-service').getCurrentUser
let refreshToken: typeof import('./supabase-service').refreshToken
let confirmSignUp: typeof import('./supabase-service').confirmSignUp
let resendConfirmationCode: typeof import('./supabase-service').resendConfirmationCode
let forgotPassword: typeof import('./supabase-service').forgotPassword
let resetPassword: typeof import('./supabase-service').resetPassword
let requestPasswordChangeNonce: typeof import('./supabase-service').requestPasswordChangeNonce
let confirmPasswordChange: typeof import('./supabase-service').confirmPasswordChange
let completePasswordRecovery: typeof import('./supabase-service').completePasswordRecovery
let changeEmail: typeof import('./supabase-service').changeEmail
let signInWithGoogle: typeof import('./supabase-service').signInWithGoogle
let handleOAuthCallback: typeof import('./supabase-service').handleOAuthCallback
let handleAuthCallback: typeof import('./supabase-service').handleAuthCallback
let tryRestoreSession: typeof import('./supabase-service').tryRestoreSession

// Helper Supabase User object
function makeUser(overrides: Record<string, unknown> = {}) {
  return {
    id: 'user-123',
    email: 'test@example.com',
    email_confirmed_at: '2024-01-01T00:00:00Z',
    created_at: '2024-01-01T00:00:00Z',
    updated_at: '2024-01-02T00:00:00Z',
    app_metadata: { provider: 'email', providers: ['email'] },
    user_metadata: {},
    aud: 'authenticated',
    ...overrides
  }
}

function makeSupabaseSession(overrides: Record<string, unknown> = {}) {
  return {
    access_token: 'test-access-token',
    refresh_token: 'test-refresh-token',
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    expires_in: 3600,
    token_type: 'bearer',
    user: makeUser(),
    ...overrides
  }
}

describe('supabase-service', () => {
  beforeEach(async () => {
    vi.resetModules()
    // Re-import to reset the singleton supabase client
    const mod = await import('./supabase-service')
    signUp = mod.signUp
    signIn = mod.signIn
    signOut = mod.signOut
    getCurrentUser = mod.getCurrentUser
    refreshToken = mod.refreshToken
    confirmSignUp = mod.confirmSignUp
    resendConfirmationCode = mod.resendConfirmationCode
    forgotPassword = mod.forgotPassword
    resetPassword = mod.resetPassword
    requestPasswordChangeNonce = mod.requestPasswordChangeNonce
    confirmPasswordChange = mod.confirmPasswordChange
    completePasswordRecovery = mod.completePasswordRecovery
    changeEmail = mod.changeEmail
    signInWithGoogle = mod.signInWithGoogle
    handleOAuthCallback = mod.handleOAuthCallback
    handleAuthCallback = mod.handleAuthCallback
    tryRestoreSession = mod.tryRestoreSession

    // Reset all mocks
    send.mockReset()
    mockStoreSession.mockReset()
    mockClearSession.mockReset()
    mockGetStoredSession.mockReset()
    mockStoreUserEmail.mockReset()

    mockSignUp.mockReset()
    mockSignInWithPassword.mockReset()
    mockSignOut.mockReset()
    mockGetUser.mockReset()
    mockGetSession.mockReset()
    mockSetSession.mockReset()
    mockRefreshSession.mockReset()
    mockVerifyOtp.mockReset()
    mockResend.mockReset()
    mockResetPasswordForEmail.mockReset()
    mockUpdateUser.mockReset()
    mockSignInWithOAuth.mockReset()
    mockExchangeCodeForSession.mockReset()
    mockReauthenticate.mockReset()
    mockCreateClient.mockClear()

    windows = [{ webContents: { send } }]
  })

  // ============ signUp ============

  describe('signUp', () => {
    it('returns user and delivery details on success', async () => {
      mockSignUp.mockResolvedValue({
        data: {
          user: {
            id: 'new-user',
            email_confirmed_at: null
          }
        },
        error: null
      })

      const result = await signUp({ email: 'new@example.com', password: 'Pass123!' })

      expect(result.user.id).toBe('new-user')
      expect(result.user.email).toBe('new@example.com')
      expect(result.user.emailVerified).toBe(false)
      expect(result.userConfirmed).toBe(false)
      expect(result.codeDeliveryDetails?.destination).toBe('new@example.com')
      expect(result.codeDeliveryDetails?.medium).toBe('EMAIL')
    })

    it('throws on Supabase error', async () => {
      mockSignUp.mockResolvedValue({
        data: { user: null },
        error: { message: 'User already registered', status: 400 }
      })

      await expect(signUp({ email: 'dup@example.com', password: 'Pass123!' })).rejects.toMatchObject({
        code: 'UsernameExistsException'
      })
    })

    it('throws when no user returned', async () => {
      mockSignUp.mockResolvedValue({ data: { user: null }, error: null })

      await expect(signUp({ email: 'x@y.com', password: 'P' })).rejects.toMatchObject({
        code: 'UnknownError'
      })
    })
  })

  // ============ confirmSignUp ============

  describe('confirmSignUp', () => {
    it('calls verifyOtp with email type', async () => {
      mockVerifyOtp.mockResolvedValue({ error: null })

      await confirmSignUp({ email: 'u@e.com', code: '123456' })

      expect(mockVerifyOtp).toHaveBeenCalledWith({
        email: 'u@e.com',
        token: '123456',
        type: 'email'
      })
    })

    it('throws on invalid OTP', async () => {
      mockVerifyOtp.mockResolvedValue({
        error: { message: 'Invalid OTP' }
      })

      await expect(confirmSignUp({ email: 'u@e.com', code: 'bad' })).rejects.toMatchObject({
        code: 'CodeMismatchException'
      })
    })
  })

  // ============ resendConfirmationCode ============

  describe('resendConfirmationCode', () => {
    it('calls resend with signup type', async () => {
      mockResend.mockResolvedValue({ error: null })

      await resendConfirmationCode('user@example.com')

      expect(mockResend).toHaveBeenCalledWith({ type: 'signup', email: 'user@example.com' })
    })

    it('throws on error', async () => {
      mockResend.mockResolvedValue({ error: { message: 'Something broke' } })

      await expect(resendConfirmationCode('u@e.com')).rejects.toMatchObject({
        code: 'UnknownError'
      })
    })
  })

  // ============ signIn ============

  describe('signIn', () => {
    it('returns user and tokens, stores session and email', async () => {
      const user = makeUser()
      const session = makeSupabaseSession()
      mockSignInWithPassword.mockResolvedValue({
        data: { user, session },
        error: null
      })

      const result = await signIn({ email: 'test@example.com', password: 'pass' })

      expect(result.user.id).toBe('user-123')
      expect(result.user.email).toBe('test@example.com')
      expect(result.user.emailVerified).toBe(true)
      expect(result.tokens.accessToken).toBe('test-access-token')
      expect(result.tokens.refreshToken).toBe('test-refresh-token')
      expect(mockStoreSession).toHaveBeenCalledWith(session)
      expect(mockStoreUserEmail).toHaveBeenCalledWith('test@example.com')
    })

    it('throws on invalid credentials', async () => {
      mockSignInWithPassword.mockResolvedValue({
        data: { user: null, session: null },
        error: { message: 'Invalid login credentials' }
      })

      await expect(signIn({ email: 'bad@e.com', password: 'wrong' })).rejects.toMatchObject({
        code: 'NotAuthorizedException'
      })
    })

    it('throws when no user or session returned', async () => {
      mockSignInWithPassword.mockResolvedValue({
        data: { user: null, session: null },
        error: null
      })

      await expect(signIn({ email: 'x@y.com', password: 'p' })).rejects.toMatchObject({
        code: 'UnknownError'
      })
    })
  })

  // ============ signOut ============

  describe('signOut', () => {
    it('calls supabase signOut and clears session', async () => {
      mockSignOut.mockResolvedValue({})

      await signOut()

      expect(mockSignOut).toHaveBeenCalled()
      expect(mockClearSession).toHaveBeenCalled()
    })
  })

  // ============ getCurrentUser ============

  describe('getCurrentUser', () => {
    it('restores session from storage and returns user', async () => {
      const storedSession = {
        access_token: 'stored-at',
        refresh_token: 'stored-rt'
      }
      mockGetStoredSession.mockResolvedValue(storedSession)
      mockSetSession.mockResolvedValue({
        data: { user: makeUser(), session: storedSession },
        error: null
      })

      const user = await getCurrentUser()

      expect(user).not.toBeNull()
      expect(user!.id).toBe('user-123')
      expect(mockSetSession).toHaveBeenCalledWith(storedSession)
    })

    it('falls back to getUser when no stored session', async () => {
      mockGetStoredSession.mockResolvedValue(null)
      mockGetUser.mockResolvedValue({ data: { user: makeUser() } })

      const user = await getCurrentUser()

      expect(user).not.toBeNull()
      expect(user!.id).toBe('user-123')
    })

    it('returns null when no user found at all', async () => {
      mockGetStoredSession.mockResolvedValue(null)
      mockGetUser.mockResolvedValue({ data: { user: null } })

      const user = await getCurrentUser()
      expect(user).toBeNull()
    })

    it('falls back to getUser when setSession fails', async () => {
      mockGetStoredSession.mockResolvedValue({ access_token: 'at', refresh_token: 'rt' })
      mockSetSession.mockResolvedValue({ data: { user: null }, error: { message: 'expired' } })
      mockGetUser.mockResolvedValue({ data: { user: makeUser() } })

      const user = await getCurrentUser()
      expect(user).not.toBeNull()
    })
  })

  // ============ refreshToken ============

  describe('refreshToken', () => {
    it('refreshes and stores new session', async () => {
      const session = makeSupabaseSession()
      mockGetStoredSession.mockResolvedValue({ refresh_token: 'old-rt' })
      mockRefreshSession.mockResolvedValue({
        data: { session },
        error: null
      })

      const tokens = await refreshToken()

      expect(tokens.accessToken).toBe('test-access-token')
      expect(tokens.refreshToken).toBe('test-refresh-token')
      expect(mockStoreSession).toHaveBeenCalledWith(session)
    })

    it('throws TOKEN_INVALID and broadcasts when no stored refresh token', async () => {
      mockGetStoredSession.mockResolvedValue(null)

      await expect(refreshToken()).rejects.toMatchObject({
        code: 'TokenInvalid'
      })
      expect(send).toHaveBeenCalledWith('auth:state-changed', false)
    })

    it('clears session and broadcasts on refresh failure', async () => {
      mockGetStoredSession.mockResolvedValue({ refresh_token: 'old-rt' })
      mockRefreshSession.mockResolvedValue({
        data: { session: null },
        error: { message: 'Token has expired' }
      })

      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
      await expect(refreshToken()).rejects.toBeTruthy()
      expect(mockClearSession).toHaveBeenCalled()
      expect(send).toHaveBeenCalledWith('auth:state-changed', false)
      warnSpy.mockRestore()
    })
  })

  // ============ forgotPassword ============

  describe('forgotPassword', () => {
    it('returns delivery details on success', async () => {
      mockResetPasswordForEmail.mockResolvedValue({ error: null })

      const result = await forgotPassword({ email: 'user@test.com' })

      expect(result.codeDeliveryDetails.destination).toBe('user@test.com')
      expect(result.codeDeliveryDetails.medium).toBe('EMAIL')
    })

    it('throws on error', async () => {
      mockResetPasswordForEmail.mockResolvedValue({
        error: { message: 'fetch failed', status: 500 }
      })

      await expect(forgotPassword({ email: 'u@e.com' })).rejects.toMatchObject({
        code: 'NetworkError'
      })
    })
  })

  // ============ resetPassword ============

  describe('resetPassword', () => {
    it('verifies OTP then updates password', async () => {
      const session = makeSupabaseSession()
      mockVerifyOtp.mockResolvedValue({ data: { session }, error: null })
      mockSetSession.mockResolvedValue({})
      mockUpdateUser.mockResolvedValue({ error: null })

      await resetPassword({ email: 'u@e.com', code: '123456', newPassword: 'NewPass1!' })

      expect(mockVerifyOtp).toHaveBeenCalledWith({
        email: 'u@e.com',
        token: '123456',
        type: 'recovery'
      })
      expect(mockSetSession).toHaveBeenCalledWith(session)
      expect(mockUpdateUser).toHaveBeenCalledWith({ password: 'NewPass1!' })
    })

    it('throws if OTP verification fails', async () => {
      mockVerifyOtp.mockResolvedValue({
        error: { message: 'OTP has expired' }
      })

      await expect(
        resetPassword({ email: 'u@e.com', code: 'bad', newPassword: 'p' })
      ).rejects.toMatchObject({
        code: 'ExpiredCodeException'
      })
    })

    it('throws if password update fails', async () => {
      mockVerifyOtp.mockResolvedValue({ data: { session: null }, error: null })
      mockUpdateUser.mockResolvedValue({
        error: { message: 'Password should be at least 8 characters' }
      })

      await expect(
        resetPassword({ email: 'u@e.com', code: '123456', newPassword: 'short' })
      ).rejects.toMatchObject({
        code: 'InvalidPasswordException'
      })
    })
  })

  // ============ requestPasswordChangeNonce ============

  describe('requestPasswordChangeNonce', () => {
    it('verifies current password then reauthenticates', async () => {
      mockGetUser.mockResolvedValue({
        data: { user: makeUser() }
      })
      // Ephemeral client's signInWithPassword for verification
      const ephemeralAuth = { signInWithPassword: vi.fn().mockResolvedValue({ error: null }) }
      mockCreateClient.mockReturnValueOnce({ auth: mockSupabaseAuth }).mockReturnValueOnce({ auth: ephemeralAuth })
      mockReauthenticate.mockResolvedValue({ error: null })

      // Re-import to pick up fresh createClient mock
      vi.resetModules()
      const mod = await import('./supabase-service')
      await mod.requestPasswordChangeNonce({ oldPassword: 'OldPass1!' })

      expect(mockReauthenticate).toHaveBeenCalled()
    })

    it('throws when no current user', async () => {
      mockGetUser.mockResolvedValue({ data: { user: null } })

      await expect(
        requestPasswordChangeNonce({ oldPassword: 'pass' })
      ).rejects.toMatchObject({
        code: 'NoCurrentUser'
      })
    })

    it('throws when old password is empty for email provider', async () => {
      mockGetUser.mockResolvedValue({
        data: { user: makeUser() }
      })

      await expect(
        requestPasswordChangeNonce({ oldPassword: '   ' })
      ).rejects.toMatchObject({
        code: 'NotAuthorizedException'
      })
    })
  })

  // ============ confirmPasswordChange ============

  describe('confirmPasswordChange', () => {
    it('calls updateUser with password and nonce', async () => {
      mockUpdateUser.mockResolvedValue({ error: null })

      await confirmPasswordChange({ newPassword: 'NewPass1!', nonce: '123456' })

      expect(mockUpdateUser).toHaveBeenCalledWith({
        password: 'NewPass1!',
        nonce: '123456'
      })
    })

    it('throws on nonce mismatch', async () => {
      mockUpdateUser.mockResolvedValue({
        error: { message: 'reauthentication nonce mismatch' }
      })

      await expect(
        confirmPasswordChange({ newPassword: 'p', nonce: 'bad' })
      ).rejects.toMatchObject({
        code: 'CodeMismatchException'
      })
    })
  })

  // ============ completePasswordRecovery ============

  describe('completePasswordRecovery', () => {
    it('updates password', async () => {
      mockUpdateUser.mockResolvedValue({ error: null })

      await completePasswordRecovery({ newPassword: 'NewPass1!' })

      expect(mockUpdateUser).toHaveBeenCalledWith({ password: 'NewPass1!' })
    })

    it('throws on error', async () => {
      mockUpdateUser.mockResolvedValue({
        error: { message: 'Password should be longer' }
      })

      await expect(
        completePasswordRecovery({ newPassword: 'x' })
      ).rejects.toMatchObject({
        code: 'InvalidPasswordException'
      })
    })
  })

  // ============ changeEmail ============

  describe('changeEmail', () => {
    it('verifies password and updates email', async () => {
      mockGetUser.mockResolvedValue({ data: { user: makeUser() } })
      // Ephemeral client for password verification
      const ephemeralAuth = { signInWithPassword: vi.fn().mockResolvedValue({ error: null }) }
      mockCreateClient.mockReturnValueOnce({ auth: mockSupabaseAuth }).mockReturnValueOnce({ auth: ephemeralAuth })
      mockUpdateUser.mockResolvedValue({ error: null })

      vi.resetModules()
      const mod = await import('./supabase-service')
      await mod.changeEmail({ oldPassword: 'Pass1!', newEmail: 'new@example.com' })

      expect(mockUpdateUser).toHaveBeenCalled()
    })

    it('throws when no current user', async () => {
      mockGetUser.mockResolvedValue({ data: { user: null } })

      await expect(
        changeEmail({ oldPassword: 'p', newEmail: 'n@e.com' })
      ).rejects.toMatchObject({
        code: 'NoCurrentUser'
      })
    })
  })

  // ============ tryRestoreSession ============

  describe('tryRestoreSession', () => {
    it('returns null when no stored session', async () => {
      mockGetStoredSession.mockResolvedValue(null)

      const result = await tryRestoreSession()
      expect(result).toBeNull()
    })

    it('restores session via refresh and stores new session', async () => {
      const user = makeUser()
      const session = makeSupabaseSession()
      mockGetStoredSession.mockResolvedValue({ refresh_token: 'old-rt' })
      mockRefreshSession.mockResolvedValue({
        data: { user, session },
        error: null
      })

      const result = await tryRestoreSession()

      expect(result).not.toBeNull()
      expect(result!.user.id).toBe('user-123')
      expect(result!.tokens.accessToken).toBe('test-access-token')
      expect(mockStoreSession).toHaveBeenCalledWith(session)
    })

    it('clears session and returns null on refresh error', async () => {
      mockGetStoredSession.mockResolvedValue({ refresh_token: 'old-rt' })
      mockRefreshSession.mockResolvedValue({
        data: { user: null, session: null },
        error: { message: 'Token expired' }
      })

      const result = await tryRestoreSession()

      expect(result).toBeNull()
      expect(mockClearSession).toHaveBeenCalled()
    })

    it('clears session and returns null on unexpected exception', async () => {
      mockGetStoredSession.mockResolvedValue({ refresh_token: 'old-rt' })
      mockRefreshSession.mockRejectedValue(new Error('Network failure'))

      const result = await tryRestoreSession()

      expect(result).toBeNull()
      expect(mockClearSession).toHaveBeenCalled()
    })
  })

  // ============ signInWithGoogle ============

  describe('signInWithGoogle', () => {
    it('returns OAuth URL', async () => {
      mockSignInWithOAuth.mockResolvedValue({
        data: { url: 'https://accounts.google.com/...' },
        error: null
      })

      const result = await signInWithGoogle()
      expect(result.url).toBe('https://accounts.google.com/...')
    })

    it('throws when no URL returned', async () => {
      mockSignInWithOAuth.mockResolvedValue({
        data: { url: null },
        error: null
      })

      await expect(signInWithGoogle()).rejects.toMatchObject({
        code: 'UnknownError'
      })
    })

    it('throws on Supabase error', async () => {
      mockSignInWithOAuth.mockResolvedValue({
        data: {},
        error: { message: 'Something went wrong' }
      })

      await expect(signInWithGoogle()).rejects.toMatchObject({
        code: 'UnknownError'
      })
    })
  })

  // ============ handleOAuthCallback ============

  describe('handleOAuthCallback', () => {
    it('handles hash fragment with access_token and refresh_token', async () => {
      const user = makeUser()
      const session = makeSupabaseSession()
      mockSetSession.mockResolvedValue({
        data: { user, session },
        error: null
      })

      const result = await handleOAuthCallback(
        'nimbus://auth/callback#access_token=at123&refresh_token=rt456'
      )

      expect(result.user.id).toBe('user-123')
      expect(mockStoreSession).toHaveBeenCalledWith(session)
      expect(mockStoreUserEmail).toHaveBeenCalledWith('test@example.com')
    })

    it('handles code exchange flow', async () => {
      const user = makeUser()
      const session = makeSupabaseSession()
      mockExchangeCodeForSession.mockResolvedValue({
        data: { user, session },
        error: null
      })

      const result = await handleOAuthCallback('nimbus://auth/callback?code=auth-code-123')

      expect(result.user.id).toBe('user-123')
      expect(mockExchangeCodeForSession).toHaveBeenCalledWith('auth-code-123')
    })

    it('handles token_hash + type flow', async () => {
      mockVerifyOtp.mockResolvedValue({ error: null })
      const session = makeSupabaseSession()
      mockGetSession.mockResolvedValue({ data: { session } })
      mockGetUser.mockResolvedValue({ data: { user: makeUser() } })
      mockGetStoredSession.mockResolvedValue(session)

      const result = await handleOAuthCallback(
        'nimbus://auth/callback?token_hash=hash123&type=signup'
      )

      expect(result.user.id).toBe('user-123')
      expect(mockVerifyOtp).toHaveBeenCalledWith({
        type: 'signup',
        token_hash: 'hash123'
      })
    })

    it('throws on invalid callback URL (no tokens, no code, no hash)', async () => {
      await expect(
        handleOAuthCallback('nimbus://auth/callback?nothing=here')
      ).rejects.toMatchObject({
        code: 'UnknownError'
      })
    })
  })

  // ============ handleAuthCallback ============

  describe('handleAuthCallback', () => {
    it('detects recovery flow from callback URL', async () => {
      const user = makeUser()
      const session = makeSupabaseSession()
      mockSetSession.mockResolvedValue({
        data: { user, session },
        error: null
      })

      const result = await handleAuthCallback(
        'nimbus://auth/callback#type=recovery&access_token=at&refresh_token=rt'
      )

      expect(result.flow).toBe('recovery')
      expect(result.result.user.id).toBe('user-123')
    })

    it('detects oauth flow from code param', async () => {
      const user = makeUser()
      const session = makeSupabaseSession()
      mockExchangeCodeForSession.mockResolvedValue({
        data: { user, session },
        error: null
      })

      const result = await handleAuthCallback('nimbus://auth/callback?code=abc123')

      expect(result.flow).toBe('oauth')
      expect(result.result.user.id).toBe('user-123')
    })
  })

  // ============ Error mapping ============

  describe('createAuthError mapping', () => {
    it('maps "Email not confirmed" to USER_NOT_CONFIRMED', async () => {
      mockSignInWithPassword.mockResolvedValue({
        data: { user: null, session: null },
        error: { message: 'Email not confirmed' }
      })

      await expect(signIn({ email: 'e', password: 'p' })).rejects.toMatchObject({
        code: 'UserNotConfirmedException'
      })
    })

    it('maps 429 status to TOO_MANY_REQUESTS', async () => {
      mockSignInWithPassword.mockResolvedValue({
        data: { user: null, session: null },
        error: { message: 'Rate limited', status: 429 }
      })

      await expect(signIn({ email: 'e', password: 'p' })).rejects.toMatchObject({
        code: 'TooManyRequestsException'
      })
    })

    it('maps network/fetch errors to NETWORK_ERROR', async () => {
      mockSignInWithPassword.mockResolvedValue({
        data: { user: null, session: null },
        error: { message: 'network error occurred' }
      })

      await expect(signIn({ email: 'e', password: 'p' })).rejects.toMatchObject({
        code: 'NetworkError'
      })
    })

    it('maps unknown errors to UNKNOWN_ERROR', async () => {
      mockSignInWithPassword.mockResolvedValue({
        data: { user: null, session: null },
        error: { message: 'Something totally unexpected' }
      })

      await expect(signIn({ email: 'e', password: 'p' })).rejects.toMatchObject({
        code: 'UnknownError'
      })
    })
  })

  // ============ User extraction ============

  describe('extractUserFromSupabaseUser (via signIn)', () => {
    it('extracts auth providers from app_metadata and identities', async () => {
      const user = makeUser({
        app_metadata: { provider: 'google', providers: ['google', 'email'] },
        identities: [{ provider: 'google' }, { provider: 'email' }]
      })
      const session = makeSupabaseSession()
      mockSignInWithPassword.mockResolvedValue({
        data: { user, session },
        error: null
      })

      const result = await signIn({ email: 'test@example.com', password: 'pass' })

      expect(result.user.primaryAuthProvider).toBe('google')
      expect(result.user.authProviders).toContain('google')
      expect(result.user.authProviders).toContain('email')
    })

    it('handles user with no providers gracefully', async () => {
      const user = makeUser({
        app_metadata: {},
        identities: []
      })
      const session = makeSupabaseSession()
      mockSignInWithPassword.mockResolvedValue({
        data: { user, session },
        error: null
      })

      const result = await signIn({ email: 'test@example.com', password: 'pass' })

      expect(result.user.primaryAuthProvider).toBeUndefined()
      expect(result.user.authProviders).toBeUndefined()
    })
  })
})
