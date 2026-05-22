/**
 * Auth Module Entry Point
 * Exports all auth functionality for the main process
 */

export { registerAuthHandlers, tryAutoLogin } from './ipc-handlers'
export {
  signUp,
  confirmSignUp,
  resendConfirmationCode,
  signIn,
  signOut,
  getCurrentUser,
  refreshToken,
  forgotPassword,
  resetPassword,
  requestPasswordChangeNonce,
  confirmPasswordChange,
  completePasswordRecovery,
  changeEmail,
  tryRestoreSession,
  signInWithGoogle,
  handleOAuthCallback,
  handleAuthCallback
} from './supabase-service'
export {
  storeTokens,
  storeSession,
  getStoredSession,
  getTokens,
  getAccessToken,
  getRefreshToken,
  clearTokens,
  clearSession,
  hasStoredCredentials,
  areTokensExpired,
  isEncryptionAvailable,
  isAuthenticated
} from './token-storage'
