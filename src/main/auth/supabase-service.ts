/**
 * Supabase Authentication Service
 * Handles all Supabase Auth operations in the main process
 */

import { BrowserWindow, net } from 'electron'
import { createClient, SupabaseClient, Session, User } from '@supabase/supabase-js'
import { authConfig, AuthErrorCodes, getAuthErrorMessage } from '../../shared/config/auth'
import { AuthChannels } from '../../shared/types/auth'
import type {
  AuthUser,
  AuthTokens,
  SignUpInput,
  SignUpResult,
  SignInInput,
  SignInResult,
  ConfirmSignUpInput,
  ForgotPasswordInput,
  ForgotPasswordResult,
  ResetPasswordInput,
  RequestPasswordChangeNonceInput,
  ConfirmPasswordChangeInput,
  CompletePasswordRecoveryInput,
  ChangeEmailInput,
  AuthError
} from '../../shared/types/auth'
import {
  storeSession,
  clearSession,
  getStoredSession,
  storeUserEmail
} from './token-storage'

// Supabase client singleton
let supabase: SupabaseClient | null = null

/**
 * Get or initialize the Supabase client
 */
function getSupabaseClient(): SupabaseClient {
  if (!supabase) {
    if (!authConfig.supabaseUrl || !authConfig.supabaseAnonKey) {
      throw new Error(
        'Supabase configuration is missing. Please set SUPABASE_URL and SUPABASE_ANON_KEY environment variables.'
      )
    }
    supabase = createClient(authConfig.supabaseUrl, authConfig.supabaseAnonKey, {
      auth: {
        autoRefreshToken: false, // We handle refresh manually for Electron
        persistSession: false, // We use electron-store instead
        detectSessionInUrl: false
      }
    })
  }
  return supabase
}

/**
 * Create an isolated auth client for credential checks that must not mutate
 * the active app session.
 */
function createEphemeralAuthClient(): SupabaseClient {
  if (!authConfig.supabaseUrl || !authConfig.supabaseAnonKey) {
    throw new Error(
      'Supabase configuration is missing. Please set SUPABASE_URL and SUPABASE_ANON_KEY environment variables.'
    )
  }

  return createClient(authConfig.supabaseUrl, authConfig.supabaseAnonKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false
    }
  })
}

async function verifyCurrentPassword(email: string, password: string): Promise<void> {
  const verificationClient = createEphemeralAuthClient()
  const { error } = await verificationClient.auth.signInWithPassword({
    email,
    password
  })

  if (error) {
    throw {
      code: AuthErrorCodes.NOT_AUTHORIZED,
      message: 'Current password is incorrect'
    }
  }
}

function getAuthProviders(user: User): string[] {
  const providerSet = new Set<string>()

  const metadataProviders = (user.app_metadata as { providers?: unknown } | undefined)?.providers
  if (Array.isArray(metadataProviders)) {
    for (const provider of metadataProviders) {
      if (typeof provider === 'string' && provider.trim()) {
        providerSet.add(provider)
      }
    }
  }

  const metadataPrimaryProvider = (user.app_metadata as { provider?: unknown } | undefined)?.provider
  if (typeof metadataPrimaryProvider === 'string' && metadataPrimaryProvider.trim()) {
    providerSet.add(metadataPrimaryProvider)
  }

  const identities = (user as { identities?: Array<{ provider?: string | null }> }).identities
  if (Array.isArray(identities)) {
    for (const identity of identities) {
      if (typeof identity.provider === 'string' && identity.provider.trim()) {
        providerSet.add(identity.provider)
      }
    }
  }

  return Array.from(providerSet)
}

function hasEmailProvider(user: User): boolean {
  return getAuthProviders(user).includes('email')
}

/**
 * Broadcast auth state change to all renderer windows
 */
function broadcastAuthStateChanged(isAuthenticated: boolean): void {
  try {
    const windows = BrowserWindow.getAllWindows()
    for (const window of windows) {
      window.webContents.send(AuthChannels.AUTH_STATE_CHANGED, isAuthenticated)
    }
  } catch {
    // BrowserWindow may not be available during shutdown
  }
}

/**
 * Map Supabase errors to our error codes
 */
function createAuthError(error: unknown): AuthError {
  if (error && typeof error === 'object') {
    const err = error as { message?: string; status?: number; code?: string }
    const message = err.message || ''
    let code: string = AuthErrorCodes.UNKNOWN_ERROR

    // Map Supabase error messages to our codes
    if (message.includes('Invalid login credentials')) {
      code = AuthErrorCodes.NOT_AUTHORIZED
    } else if (message.includes('Email not confirmed')) {
      code = AuthErrorCodes.USER_NOT_CONFIRMED
    } else if (message.includes('User already registered')) {
      code = AuthErrorCodes.USERNAME_EXISTS
    } else if (message.includes('Password should be')) {
      code = AuthErrorCodes.INVALID_PASSWORD
    } else if (message.includes('Invalid OTP') || message.includes('Token has expired')) {
      code = AuthErrorCodes.CODE_MISMATCH
    } else if (message.includes('OTP has expired')) {
      code = AuthErrorCodes.EXPIRED_CODE
    } else if (
      message.toLowerCase().includes('reauthentication') ||
      message.toLowerCase().includes('nonce')
    ) {
      code = AuthErrorCodes.CODE_MISMATCH
    } else if (err.status === 429) {
      code = AuthErrorCodes.TOO_MANY_REQUESTS
    } else if (message.includes('network') || message.includes('fetch')) {
      code = AuthErrorCodes.NETWORK_ERROR
    }

    return {
      code,
      message: getAuthErrorMessage(code),
      originalError: error as Error
    }
  }
  return {
    code: AuthErrorCodes.UNKNOWN_ERROR,
    message: getAuthErrorMessage(AuthErrorCodes.UNKNOWN_ERROR)
  }
}

/**
 * Extract user info from Supabase User object
 */
function extractUserFromSupabaseUser(user: User): AuthUser {
  const providers = getAuthProviders(user)
  const primaryProvider = (user.app_metadata as { provider?: unknown } | undefined)?.provider
  return {
    id: user.id,
    email: user.email || '',
    emailVerified: !!user.email_confirmed_at,
    primaryAuthProvider: typeof primaryProvider === 'string' ? primaryProvider : undefined,
    authProviders: providers.length > 0 ? providers : undefined,
    createdAt: user.created_at,
    updatedAt: user.updated_at || undefined
  }
}

/**
 * Extract tokens from Supabase Session
 */
function extractTokensFromSession(session: Session): AuthTokens {
  return {
    accessToken: session.access_token,
    idToken: session.access_token, // Supabase uses a single JWT
    refreshToken: session.refresh_token,
    expiresAt: session.expires_at ? session.expires_at * 1000 : Date.now() + 3600000
  }
}

function getFlowFromCallback(url: URL): 'oauth' | 'recovery' | 'email_change' | 'unknown' {
  const hashParams = new URLSearchParams(url.hash.startsWith('#') ? url.hash.slice(1) : url.hash)
  const callbackType = hashParams.get('type') || url.searchParams.get('type')
  const hasOauthSignals =
    !!url.searchParams.get('code') ||
    (!!hashParams.get('access_token') && !!hashParams.get('refresh_token'))

  if (callbackType === 'recovery') {
    return 'recovery'
  }
  if (callbackType === 'email_change') {
    return 'email_change'
  }
  if (hasOauthSignals) {
    return 'oauth'
  }
  return 'unknown'
}

type VerifyOtpCallbackType =
  | 'signup'
  | 'recovery'
  | 'invite'
  | 'magiclink'
  | 'email_change'
  | 'email'

function normalizeVerifyOtpType(type: string | null): VerifyOtpCallbackType | null {
  if (!type) return null
  if (
    type === 'signup' ||
    type === 'recovery' ||
    type === 'invite' ||
    type === 'magiclink' ||
    type === 'email_change' ||
    type === 'email'
  ) {
    return type
  }
  return null
}

async function buildResultFromCurrentSession(client: SupabaseClient): Promise<SignInResult> {
  const {
    data: { session: activeSession }
  } = await client.auth.getSession()
  const {
    data: { user }
  } = await client.auth.getUser()
  const session = activeSession || (await getStoredSession())

  if (!session || !user) {
    throw createAuthError(new Error('Missing session after auth callback'))
  }

  await storeSession(session)
  await storeUserEmail(user.email || '')

  return {
    user: extractUserFromSupabaseUser(user),
    tokens: extractTokensFromSession(session)
  }
}

// ============================================================================
// Auth Operations
// ============================================================================

/**
 * Sign up a new user
 */
export async function signUp(input: SignUpInput): Promise<SignUpResult> {
  const client = getSupabaseClient()

  const { data, error } = await client.auth.signUp({
    email: input.email,
    password: input.password,
    options: {
      emailRedirectTo: authConfig.redirectUrl
    }
  })

  if (error) throw createAuthError(error)
  if (!data.user) throw createAuthError(new Error('Sign up failed'))

  const user: AuthUser = {
    id: data.user.id,
    email: input.email,
    emailVerified: false
  }

  return {
    user,
    userConfirmed: !!data.user.email_confirmed_at,
    codeDeliveryDetails: {
      destination: input.email,
      medium: 'EMAIL'
    }
  }
}

/**
 * Confirm sign up with verification code (OTP)
 */
export async function confirmSignUp(input: ConfirmSignUpInput): Promise<void> {
  const client = getSupabaseClient()

  const { error } = await client.auth.verifyOtp({
    email: input.email,
    token: input.code,
    type: 'email'
  })

  if (error) throw createAuthError(error)
}

/**
 * Resend confirmation code
 */
export async function resendConfirmationCode(email: string): Promise<void> {
  const client = getSupabaseClient()

  const { error } = await client.auth.resend({
    type: 'signup',
    email
  })

  if (error) throw createAuthError(error)
}

/**
 * Sign in user with email and password
 */
export async function signIn(input: SignInInput): Promise<SignInResult> {
  const client = getSupabaseClient()

  const { data, error } = await client.auth.signInWithPassword({
    email: input.email,
    password: input.password
  })

  if (error) throw createAuthError(error)
  if (!data.user || !data.session) {
    throw createAuthError(new Error('Sign in failed'))
  }

  const user = extractUserFromSupabaseUser(data.user)
  const tokens = extractTokensFromSession(data.session)

  // Store session securely
  await storeSession(data.session)
  await storeUserEmail(input.email)

  return { user, tokens }
}

/**
 * Sign out user
 */
export async function signOut(): Promise<void> {
  const client = getSupabaseClient()

  await client.auth.signOut()
  await clearSession()
}

/**
 * Get current authenticated user
 */
export async function getCurrentUser(): Promise<AuthUser | null> {
  // Don't attempt network calls when offline — avoids DNS error spam
  if (!net.isOnline()) return null

  const client = getSupabaseClient()

  // Try to restore session from storage
  const storedSession = await getStoredSession()
  if (storedSession) {
    const { data, error } = await client.auth.setSession(storedSession)
    if (!error && data.user) {
      return extractUserFromSupabaseUser(data.user)
    }
  }

  // Check if there's a current user in the client
  const {
    data: { user }
  } = await client.auth.getUser()
  if (!user) return null

  return extractUserFromSupabaseUser(user)
}

/**
 * Refresh the authentication token
 */
export async function refreshToken(): Promise<AuthTokens> {
  const client = getSupabaseClient()

  const storedSession = await getStoredSession()
  if (!storedSession?.refresh_token) {
    // Session already cleared — notify UI so user gets redirected to sign-in
    broadcastAuthStateChanged(false)
    throw {
      code: AuthErrorCodes.TOKEN_INVALID,
      message: getAuthErrorMessage(AuthErrorCodes.TOKEN_INVALID)
    }
  }

  const { data, error } = await client.auth.refreshSession({
    refresh_token: storedSession.refresh_token
  })

  if (error || !data.session) {
    await clearSession()
    // Session is irrecoverable — notify UI so user gets redirected to sign-in
    console.warn('[Auth] Session refresh failed, user must re-authenticate')
    broadcastAuthStateChanged(false)
    throw createAuthError(error || new Error('Refresh failed'))
  }

  await storeSession(data.session)
  return extractTokensFromSession(data.session)
}

/**
 * Initiate forgot password flow
 */
export async function forgotPassword(input: ForgotPasswordInput): Promise<ForgotPasswordResult> {
  const client = getSupabaseClient()

  const { error } = await client.auth.resetPasswordForEmail(input.email, {
    redirectTo: authConfig.redirectUrl
  })

  if (error) throw createAuthError(error)

  return {
    codeDeliveryDetails: {
      destination: input.email,
      medium: 'EMAIL'
    }
  }
}

/**
 * Reset password with verification code
 */
export async function resetPassword(input: ResetPasswordInput): Promise<void> {
  const client = getSupabaseClient()

  // Verify OTP and get session
  const { data, error } = await client.auth.verifyOtp({
    email: input.email,
    token: input.code,
    type: 'recovery'
  })

  if (error) throw createAuthError(error)

  // If we got a session, update the password
  if (data.session) {
    await client.auth.setSession(data.session)
  }

  // Now update the password
  const { error: updateError } = await client.auth.updateUser({
    password: input.newPassword
  })

  if (updateError) throw createAuthError(updateError)
}

/**
 * Request reauthentication nonce for secure password change.
 * The old password is verified first to fail fast in-app before the nonce step.
 */
export async function requestPasswordChangeNonce(
  input: RequestPasswordChangeNonceInput
): Promise<void> {
  const client = getSupabaseClient()
  const {
    data: { user }
  } = await client.auth.getUser()

  if (!user?.email) {
    throw {
      code: AuthErrorCodes.NO_CURRENT_USER,
      message: getAuthErrorMessage(AuthErrorCodes.NO_CURRENT_USER)
    }
  }

  if (hasEmailProvider(user)) {
    if (!input.oldPassword?.trim()) {
      throw {
        code: AuthErrorCodes.NOT_AUTHORIZED,
        message: 'Current password is required'
      }
    }
    await verifyCurrentPassword(user.email, input.oldPassword)
  }

  const { error: reauthError } = await client.auth.reauthenticate()
  if (reauthError) throw createAuthError(reauthError)
}

/**
 * Confirm secure password change with reauthentication nonce.
 */
export async function confirmPasswordChange(input: ConfirmPasswordChangeInput): Promise<void> {
  const client = getSupabaseClient()
  const { error } = await client.auth.updateUser({
    password: input.newPassword,
    nonce: input.nonce
  })

  if (error) throw createAuthError(error)
}

/**
 * Complete password recovery after handling the recovery deep link.
 */
export async function completePasswordRecovery(
  input: CompletePasswordRecoveryInput
): Promise<void> {
  const client = getSupabaseClient()
  const { error } = await client.auth.updateUser({
    password: input.newPassword
  })

  if (error) throw createAuthError(error)
}

/**
 * Request email change for authenticated user.
 * Old password is verified before issuing the email change request.
 */
export async function changeEmail(input: ChangeEmailInput): Promise<void> {
  const client = getSupabaseClient()
  const {
    data: { user }
  } = await client.auth.getUser()

  if (!user?.email) {
    throw {
      code: AuthErrorCodes.NO_CURRENT_USER,
      message: getAuthErrorMessage(AuthErrorCodes.NO_CURRENT_USER)
    }
  }

  if (hasEmailProvider(user)) {
    if (!input.oldPassword?.trim()) {
      throw {
        code: AuthErrorCodes.NOT_AUTHORIZED,
        message: 'Current password is required'
      }
    }
    await verifyCurrentPassword(user.email, input.oldPassword)
  }

  const { error } = await client.auth.updateUser(
    { email: input.newEmail },
    { emailRedirectTo: authConfig.redirectUrl }
  )

  if (error) throw createAuthError(error)
}

/**
 * Try to restore session from stored refresh token.
 *
 * Always performs a server-side refresh (not just a client-side setSession)
 * to guarantee the returned token is actually valid. This prevents the app
 * from entering a state where auto-login "succeeds" but every API call fails.
 */
export async function tryRestoreSession(): Promise<SignInResult | null> {
  const storedSession = await getStoredSession()

  if (!storedSession?.refresh_token) {
    return null
  }

  try {
    const client = getSupabaseClient()

    const { data, error } = await client.auth.refreshSession({
      refresh_token: storedSession.refresh_token
    })

    if (error || !data.user || !data.session) {
      await clearSession()
      return null
    }

    await storeSession(data.session)

    return {
      user: extractUserFromSupabaseUser(data.user),
      tokens: extractTokensFromSession(data.session)
    }
  } catch {
    await clearSession()
    return null
  }
}

// ============================================================================
// OAuth Support (for future Google login)
// ============================================================================

/**
 * Sign in with Google OAuth
 * Returns the OAuth URL to open in a browser
 */
export async function signInWithGoogle(): Promise<{ url: string }> {
  const client = getSupabaseClient()

  const { data, error } = await client.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: authConfig.redirectUrl,
      skipBrowserRedirect: true // Return URL for Electron to handle
    }
  })

  if (error) throw createAuthError(error)
  if (!data.url) throw createAuthError(new Error('No OAuth URL returned'))

  return { url: data.url }
}

/**
 * Handle OAuth callback from deep link
 */
export async function handleOAuthCallback(url: string): Promise<SignInResult> {
  const client = getSupabaseClient()
  const callbackUrl = new URL(url)
  const hashParams = new URLSearchParams(
    callbackUrl.hash.startsWith('#') ? callbackUrl.hash.slice(1) : callbackUrl.hash
  )
  const accessToken = hashParams.get('access_token')
  const refreshTokenValue = hashParams.get('refresh_token')
  const callbackType = hashParams.get('type') || callbackUrl.searchParams.get('type')
  const verifyOtpType = normalizeVerifyOtpType(callbackType)
  const tokenHash = callbackUrl.searchParams.get('token_hash') || hashParams.get('token_hash')

  if (accessToken && refreshTokenValue) {
    const { data, error } = await client.auth.setSession({
      access_token: accessToken,
      refresh_token: refreshTokenValue
    })

    if (error || !data.user || !data.session) {
      throw createAuthError(error || new Error('OAuth sign in failed'))
    }

    await storeSession(data.session)
    await storeUserEmail(data.user.email || '')

    return {
      user: extractUserFromSupabaseUser(data.user),
      tokens: extractTokensFromSession(data.session)
    }
  }

  const authCode = callbackUrl.searchParams.get('code')
  if (authCode) {
    const { data, error } = await client.auth.exchangeCodeForSession(authCode)
    if (error || !data.user || !data.session) {
      throw createAuthError(error || new Error('OAuth sign in failed'))
    }

    await storeSession(data.session)
    await storeUserEmail(data.user.email || '')

    return {
      user: extractUserFromSupabaseUser(data.user),
      tokens: extractTokensFromSession(data.session)
    }
  }

  if (tokenHash && verifyOtpType) {
    const { error } = await client.auth.verifyOtp({
      type: verifyOtpType,
      token_hash: tokenHash
    })

    if (error) {
      throw createAuthError(error)
    }

    return buildResultFromCurrentSession(client)
  }

  throw createAuthError(new Error('Invalid auth callback'))
}

/**
 * Handle any Supabase auth callback deep link.
 */
export async function handleAuthCallback(
  url: string
): Promise<{ flow: 'oauth' | 'recovery' | 'email_change' | 'unknown'; result: SignInResult }> {
  const flow = getFlowFromCallback(new URL(url))
  const result = await handleOAuthCallback(url)
  return { flow, result }
}
