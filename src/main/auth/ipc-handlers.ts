/**
 * Auth IPC Handlers
 * Registers IPC handlers for authentication operations
 */

import { ipcMain, BrowserWindow } from 'electron'
import { AuthChannels } from '../../shared/types/auth'
import type { SignInInput } from '../../shared/types/auth'
import {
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
  signInWithGoogle
} from './supabase-service'
import {
  openOAuthInBrowser,
  consumePendingAuthCallbackEvent,
  cacheOAuthStateFromAuthUrl
} from './oauth-handler'
import { getTokens, getAccessToken, hasStoredCredentials } from './token-storage'

/**
 * Broadcast auth state change to all windows
 */
function broadcastAuthStateChange(isAuthenticated: boolean): void {
  const windows = BrowserWindow.getAllWindows()
  windows.forEach((window) => {
    window.webContents.send(AuthChannels.AUTH_STATE_CHANGED, isAuthenticated)
  })
}

/**
 * Wrap async handler with proper error serialization for IPC
 */
function wrapHandler<T, R>(
  handler: (input: T) => Promise<R>
): (_event: Electron.IpcMainInvokeEvent, input: T) => Promise<R> {
  return async (_event, input) => {
    try {
      return await handler(input)
    } catch (error) {
      // Serialize error for IPC transport
      if (error && typeof error === 'object') {
        const err = error as { code?: string; message?: string; originalError?: Error }
        throw new Error(err.message || err.code || 'Unknown error')
      }
      throw error
    }
  }
}

/**
 * Register all auth IPC handlers
 */
export function registerAuthHandlers(): void {
  // Sign up
  ipcMain.handle(AuthChannels.SIGN_UP, wrapHandler(signUp))

  // Confirm sign up
  ipcMain.handle(AuthChannels.CONFIRM_SIGN_UP, wrapHandler(confirmSignUp))

  // Resend confirmation code
  ipcMain.handle(AuthChannels.RESEND_CONFIRMATION, wrapHandler(resendConfirmationCode))

  // Sign in
  ipcMain.handle(AuthChannels.SIGN_IN, async (_event, input: SignInInput) => {
    try {
      const result = await signIn(input)
      broadcastAuthStateChange(true)
      return result
    } catch (error) {
      if (error && typeof error === 'object') {
        const err = error as { code?: string; message?: string }
        throw new Error(err.message || err.code || 'Sign in failed')
      }
      throw error
    }
  })

  // Sign out
  ipcMain.handle(AuthChannels.SIGN_OUT, async () => {
    try {
      await signOut()
      broadcastAuthStateChange(false)
    } catch (error) {
      if (error && typeof error === 'object') {
        const err = error as { code?: string; message?: string }
        throw new Error(err.message || err.code || 'Sign out failed')
      }
      throw error
    }
  })

  // Get current user
  ipcMain.handle(AuthChannels.GET_CURRENT_USER, async () => {
    try {
      return await getCurrentUser()
    } catch (error) {
      if (error && typeof error === 'object') {
        const err = error as { code?: string; message?: string }
        throw new Error(err.message || err.code || 'Failed to get user')
      }
      throw error
    }
  })

  // Refresh token
  ipcMain.handle(AuthChannels.REFRESH_TOKEN, async () => {
    try {
      return await refreshToken()
    } catch (error) {
      if (error && typeof error === 'object') {
        const err = error as { code?: string; message?: string }
        throw new Error(err.message || err.code || 'Token refresh failed')
      }
      throw error
    }
  })

  // Forgot password
  ipcMain.handle(AuthChannels.FORGOT_PASSWORD, wrapHandler(forgotPassword))

  // Reset password
  ipcMain.handle(AuthChannels.RESET_PASSWORD, wrapHandler(resetPassword))

  // Request secure password change nonce
  ipcMain.handle(
    AuthChannels.REQUEST_PASSWORD_CHANGE_NONCE,
    wrapHandler(requestPasswordChangeNonce)
  )

  // Confirm secure password change
  ipcMain.handle(AuthChannels.CONFIRM_PASSWORD_CHANGE, wrapHandler(confirmPasswordChange))

  // Complete password recovery from deep-link session
  ipcMain.handle(
    AuthChannels.COMPLETE_PASSWORD_RECOVERY,
    wrapHandler(completePasswordRecovery)
  )

  // Change email (secure email change flow)
  ipcMain.handle(AuthChannels.CHANGE_EMAIL, wrapHandler(changeEmail))

  // Get tokens
  ipcMain.handle(AuthChannels.GET_TOKENS, async () => {
    try {
      return await getTokens()
    } catch (error) {
      if (error && typeof error === 'object') {
        const err = error as { code?: string; message?: string }
        throw new Error(err.message || err.code || 'Failed to get tokens')
      }
      throw error
    }
  })

  // Sign in with Google OAuth
  ipcMain.handle(AuthChannels.SIGN_IN_WITH_GOOGLE, async () => {
    try {
      const { url } = await signInWithGoogle()
      cacheOAuthStateFromAuthUrl(url)
      await openOAuthInBrowser(url)
      return { success: true }
    } catch (error) {
      if (error && typeof error === 'object') {
        const err = error as { code?: string; message?: string }
        throw new Error(err.message || err.code || 'Google sign in failed')
      }
      throw error
    }
  })

  // Get access token only
  ipcMain.handle(AuthChannels.GET_ACCESS_TOKEN, async () => {
    try {
      return await getAccessToken()
    } catch (error) {
      if (error && typeof error === 'object') {
        const err = error as { code?: string; message?: string }
        throw new Error(err.message || err.code || 'Failed to get access token')
      }
      throw error
    }
  })

  // Get and clear pending auth callback event (for deep links handled before renderer listeners attach)
  ipcMain.handle(AuthChannels.GET_PENDING_CALLBACK_EVENT, async () => {
    return consumePendingAuthCallbackEvent()
  })
}

/**
 * Try to auto-login on app start
 */
export async function tryAutoLogin(): Promise<boolean> {
  if (!(await hasStoredCredentials())) {
    return false
  }

  try {
    const result = await tryRestoreSession()
    if (result) {
      broadcastAuthStateChange(true)
      return true
    }
  } catch {
    // Auto-login failed, user will need to sign in manually
  }

  return false
}
