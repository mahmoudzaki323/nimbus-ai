/**
 * Authentication Types
 * Shared types for the authentication system
 */

// User information returned after authentication
export interface AuthUser {
  id: string
  email: string
  emailVerified: boolean
  primaryAuthProvider?: string
  authProviders?: string[]
  createdAt?: string
  updatedAt?: string
}

// Token information
export interface AuthTokens {
  accessToken: string
  idToken: string
  refreshToken: string
  expiresAt: number // Unix timestamp in milliseconds
}

// Authentication state
export interface AuthState {
  user: AuthUser | null
  isAuthenticated: boolean
  isLoading: boolean
  error: string | null
}

// Sign up input
export interface SignUpInput {
  email: string
  password: string
}

// Sign up result
export interface SignUpResult {
  user: AuthUser
  userConfirmed: boolean
  codeDeliveryDetails?: {
    destination: string
    medium: 'EMAIL' | 'SMS'
  }
}

// Sign in input
export interface SignInInput {
  email: string
  password: string
}

// Sign in result
export interface SignInResult {
  user: AuthUser
  tokens: AuthTokens
}

// Confirm sign up input
export interface ConfirmSignUpInput {
  email: string
  code: string
}

// Forgot password input
export interface ForgotPasswordInput {
  email: string
}

// Forgot password result
export interface ForgotPasswordResult {
  codeDeliveryDetails: {
    destination: string
    medium: 'EMAIL' | 'SMS'
  }
}

// Reset password input
export interface ResetPasswordInput {
  email: string
  code: string
  newPassword: string
}

// Request a nonce for secure password change
export interface RequestPasswordChangeNonceInput {
  oldPassword: string
}

// Confirm secure password change with email nonce
export interface ConfirmPasswordChangeInput {
  newPassword: string
  nonce: string
}

// Complete password reset after recovery deep link
export interface CompletePasswordRecoveryInput {
  newPassword: string
}

// Change email for authenticated user
export interface ChangeEmailInput {
  oldPassword: string
  newEmail: string
}

export interface AuthCallbackEvent {
  flow: 'oauth' | 'recovery' | 'email_change' | 'unknown'
}

// Auth error
export interface AuthError {
  code: string
  message: string
  originalError?: Error
}

// IPC channel names for auth operations
export const AuthChannels = {
  // Auth operations
  SIGN_UP: 'auth:sign-up',
  CONFIRM_SIGN_UP: 'auth:confirm-sign-up',
  RESEND_CONFIRMATION: 'auth:resend-confirmation',
  SIGN_IN: 'auth:sign-in',
  SIGN_OUT: 'auth:sign-out',
  GET_CURRENT_USER: 'auth:get-current-user',
  REFRESH_TOKEN: 'auth:refresh-token',
  FORGOT_PASSWORD: 'auth:forgot-password',
  RESET_PASSWORD: 'auth:reset-password',
  REQUEST_PASSWORD_CHANGE_NONCE: 'auth:request-password-change-nonce',
  CONFIRM_PASSWORD_CHANGE: 'auth:confirm-password-change',
  COMPLETE_PASSWORD_RECOVERY: 'auth:complete-password-recovery',
  CHANGE_EMAIL: 'auth:change-email',
  GET_PENDING_CALLBACK_EVENT: 'auth:get-pending-callback-event',

  // Token operations
  GET_TOKENS: 'auth:get-tokens',
  GET_ACCESS_TOKEN: 'auth:get-access-token',

  // OAuth
  SIGN_IN_WITH_GOOGLE: 'auth:sign-in-with-google',

  // Events
  AUTH_STATE_CHANGED: 'auth:state-changed',
  OAUTH_ERROR: 'auth:oauth-error',
  AUTH_CALLBACK_EVENT: 'auth:callback-event'
} as const
