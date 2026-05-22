/**
 * Authentication Configuration
 * Supabase Auth settings for the Nimbus application
 */

export interface AuthConfig {
  supabaseUrl: string
  supabaseAnonKey: string
  redirectUrl: string
}

// These values should be populated from environment variables in production
// For development, they can be set in .env file
export const authConfig: AuthConfig = {
  // Supabase project URL
  supabaseUrl: process.env.SUPABASE_URL || '',

  // Supabase anonymous key (safe for client-side use)
  supabaseAnonKey: process.env.SUPABASE_ANON_KEY || '',

  // OAuth redirect URL for Electron deep links
  redirectUrl: process.env.SUPABASE_REDIRECT_URL || 'nimbus://auth/callback'
}

// Auth error codes for consistent error handling
export const AuthErrorCodes = {
  // Supabase/general auth errors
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

  // Custom app errors
  NETWORK_ERROR: 'NetworkError',
  UNKNOWN_ERROR: 'UnknownError',
  TOKEN_EXPIRED: 'TokenExpired',
  TOKEN_INVALID: 'TokenInvalid',
  NO_CURRENT_USER: 'NoCurrentUser'
} as const

export type AuthErrorCode = (typeof AuthErrorCodes)[keyof typeof AuthErrorCodes]

// User-friendly error messages
export const AuthErrorMessages: Record<string, string> = {
  [AuthErrorCodes.USER_NOT_FOUND]: 'No account found with this email address.',
  [AuthErrorCodes.USER_NOT_CONFIRMED]: 'Please verify your email address before signing in.',
  [AuthErrorCodes.NOT_AUTHORIZED]: 'Incorrect email or password.',
  [AuthErrorCodes.USERNAME_EXISTS]: 'An account with this email already exists.',
  [AuthErrorCodes.INVALID_PASSWORD]:
    'Password must be at least 8 characters with uppercase, lowercase, and numbers.',
  [AuthErrorCodes.INVALID_PARAMETER]: 'Invalid input. Please check your entries.',
  [AuthErrorCodes.CODE_MISMATCH]: 'Invalid verification code. Please try again.',
  [AuthErrorCodes.EXPIRED_CODE]: 'Verification code has expired. Please request a new one.',
  [AuthErrorCodes.LIMIT_EXCEEDED]: 'Too many attempts. Please try again later.',
  [AuthErrorCodes.TOO_MANY_REQUESTS]: 'Too many requests. Please wait a moment.',
  [AuthErrorCodes.PASSWORD_RESET_REQUIRED]: 'Password reset is required.',
  [AuthErrorCodes.NETWORK_ERROR]: 'Network error. Please check your connection.',
  [AuthErrorCodes.UNKNOWN_ERROR]: 'An unexpected error occurred. Please try again.',
  [AuthErrorCodes.TOKEN_EXPIRED]: 'Your session has expired. Please sign in again.',
  [AuthErrorCodes.TOKEN_INVALID]: 'Invalid session. Please sign in again.',
  [AuthErrorCodes.NO_CURRENT_USER]: 'No user is currently signed in.'
}

// Get user-friendly error message
export function getAuthErrorMessage(errorCode: string): string {
  return AuthErrorMessages[errorCode] || AuthErrorMessages[AuthErrorCodes.UNKNOWN_ERROR]
}
