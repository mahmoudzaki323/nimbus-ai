/**
 * Auth Store
 * Zustand store for authentication state management in the renderer
 */

import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import type { AuthUser, AuthTokens, SignUpResult, SignInResult, ForgotPasswordResult } from '../../preload/index.d'

// Auth state interface
interface AuthState {
  // State
  user: AuthUser | null
  isAuthenticated: boolean
  isLoading: boolean
  error: string | null

  // Email for verification flow (stored temporarily)
  pendingVerificationEmail: string | null

  // Password reset flow state
  resetPasswordEmail: string | null
  isPasswordRecovery: boolean
}

// Auth actions interface
interface AuthActions {
  // Actions
  signUp: (email: string, password: string) => Promise<SignUpResult>
  confirmSignUp: (email: string, code: string) => Promise<void>
  resendConfirmation: (email: string) => Promise<void>
  signIn: (email: string, password: string) => Promise<SignInResult>
  signInWithGoogle: () => Promise<void>
  signOut: () => Promise<void>
  checkAuth: () => Promise<void>
  refreshToken: () => Promise<AuthTokens>
  forgotPassword: (email: string) => Promise<ForgotPasswordResult>
  resetPassword: (email: string, code: string, newPassword: string) => Promise<void>
  requestPasswordChangeNonce: (oldPassword: string) => Promise<void>
  confirmPasswordChange: (newPassword: string, nonce: string) => Promise<void>
  completePasswordRecovery: (newPassword: string) => Promise<void>
  changeEmail: (oldPassword: string, newEmail: string) => Promise<void>

  // State setters
  setError: (error: string | null) => void
  clearError: () => void
  setPendingVerificationEmail: (email: string | null) => void
  setResetPasswordEmail: (email: string | null) => void
  setPasswordRecoveryMode: (isActive: boolean) => void
}

type AuthStore = AuthState & AuthActions

// Create the auth store
export const useAuthStore = create<AuthStore>()(
  persist(
    (set) => {
      const requireAuthApi = () => {
        if (!window.api?.auth) {
          const message = 'Auth API unavailable. Preload not loaded.'
          set({ isLoading: false, error: message })
          throw new Error(message)
        }
        return window.api.auth
      }

      return {
      // Initial state
      user: null,
      isAuthenticated: false,
      isLoading: true, // Start loading to check auth on mount
      error: null,
      pendingVerificationEmail: null,
      resetPasswordEmail: null,
      isPasswordRecovery: false,

      // Sign up a new user
      signUp: async (email: string, password: string) => {
        set({ isLoading: true, error: null })
        try {
          const authApi = requireAuthApi()
          const result = await authApi.signUp({ email, password })
          set({
            pendingVerificationEmail: email,
            isLoading: false
          })
          return result
        } catch (err) {
          const error = err as { message?: string }
          set({
            error: error.message || 'Sign up failed',
            isLoading: false
          })
          throw err
        }
      },

      // Confirm sign up with verification code
      confirmSignUp: async (email: string, code: string) => {
        set({ isLoading: true, error: null })
        try {
          const authApi = requireAuthApi()
          await authApi.confirmSignUp({ email, code })
          set({
            pendingVerificationEmail: null,
            isLoading: false
          })
        } catch (err) {
          const error = err as { message?: string }
          set({
            error: error.message || 'Confirmation failed',
            isLoading: false
          })
          throw err
        }
      },

      // Resend confirmation code
      resendConfirmation: async (email: string) => {
        set({ isLoading: true, error: null })
        try {
          const authApi = requireAuthApi()
          await authApi.resendConfirmation(email)
          set({ isLoading: false })
        } catch (err) {
          const error = err as { message?: string }
          set({
            error: error.message || 'Failed to resend code',
            isLoading: false
          })
          throw err
        }
      },

      // Sign in user
      signIn: async (email: string, password: string) => {
        set({ isLoading: true, error: null })
        try {
          const authApi = requireAuthApi()
          const result = await authApi.signIn({ email, password })
          set({
            user: result.user,
            isAuthenticated: true,
            isLoading: false,
            error: null,
            pendingVerificationEmail: null,
            isPasswordRecovery: false
          })
          return result
        } catch (err) {
          const error = err as { code?: string; message?: string }
          // Check if user needs to verify email
          if (error.code === 'UserNotConfirmedException') {
            set({
              pendingVerificationEmail: email,
              error: error.message || 'Please verify your email',
              isLoading: false
            })
          } else {
            set({
              error: error.message || 'Sign in failed',
              isLoading: false
            })
          }
          throw err
        }
      },

      // Sign in with Google OAuth
      // Opens the system browser for Google consent. The deep link callback
      // (nimbus://auth/callback) is handled by the main process which will
      // broadcast auth:state-changed — the listener below picks that up.
      signInWithGoogle: async () => {
        set({ isLoading: true, error: null })
        try {
          const authApi = requireAuthApi()
          await authApi.signInWithGoogle()
          // Don't set isLoading to false here — the OAuth flow continues in
          // the browser. The auth state listener will update state when the
          // callback arrives.
          set({ isLoading: false })
        } catch (err) {
          const error = err as { message?: string }
          set({
            error: error.message || 'Google sign in failed',
            isLoading: false
          })
          throw err
        }
      },

      // Sign out user
      signOut: async () => {
        set({ isLoading: true, error: null })
        try {
          const authApi = requireAuthApi()
          await authApi.signOut()
          set({
            user: null,
            isAuthenticated: false,
            isLoading: false,
            error: null,
            pendingVerificationEmail: null,
            resetPasswordEmail: null,
            isPasswordRecovery: false
          })
        } catch (err) {
          const error = err as { message?: string }
          set({
            error: error.message || 'Sign out failed',
            isLoading: false
          })
          throw err
        }
      },

      // Check current authentication status
      checkAuth: async () => {
        set({ isLoading: true })
        try {
          const authApi = requireAuthApi()
          const user = await authApi.getCurrentUser()
          if (user) {
            set({
              user,
              isAuthenticated: true,
              isLoading: false,
              error: null
            })
          } else {
            set({
              user: null,
              isAuthenticated: false,
              isLoading: false
            })
          }
        } catch {
          set({
            user: null,
            isAuthenticated: false,
            isLoading: false
          })
        }
      },

      // Refresh authentication token
      refreshToken: async () => {
        try {
          const authApi = requireAuthApi()
          const tokens = await authApi.refreshToken()
          return tokens
        } catch (err) {
          // If refresh fails, sign out
          set({
            user: null,
            isAuthenticated: false,
            error: 'Session expired. Please sign in again.'
          })
          throw err
        }
      },

      // Initiate forgot password flow
      forgotPassword: async (email: string) => {
        set({ isLoading: true, error: null })
        try {
          const authApi = requireAuthApi()
          const result = await authApi.forgotPassword({ email })
          set({
            resetPasswordEmail: email,
            isLoading: false
          })
          return result
        } catch (err) {
          const error = err as { message?: string }
          set({
            error: error.message || 'Failed to send reset code',
            isLoading: false
          })
          throw err
        }
      },

      // Reset password with verification code
      resetPassword: async (email: string, code: string, newPassword: string) => {
        set({ isLoading: true, error: null })
        try {
          const authApi = requireAuthApi()
          await authApi.resetPassword({ email, code, newPassword })
          set({
            resetPasswordEmail: null,
            isLoading: false
          })
        } catch (err) {
          const error = err as { message?: string }
          set({
            error: error.message || 'Failed to reset password',
            isLoading: false
          })
          throw err
        }
      },

      // Change password for authenticated user
      requestPasswordChangeNonce: async (oldPassword: string) => {
        set({ error: null })
        try {
          const authApi = requireAuthApi()
          await authApi.requestPasswordChangeNonce({ oldPassword })
        } catch (err) {
          const error = err as { message?: string }
          set({
            error: error.message || 'Failed to send verification code'
          })
          throw err
        }
      },

      // Confirm password change with nonce
      confirmPasswordChange: async (newPassword: string, nonce: string) => {
        set({ error: null })
        try {
          const authApi = requireAuthApi()
          await authApi.confirmPasswordChange({ newPassword, nonce })
        } catch (err) {
          const error = err as { message?: string }
          set({
            error: error.message || 'Failed to change password'
          })
          throw err
        }
      },

      // Complete password reset from recovery link session
      completePasswordRecovery: async (newPassword: string) => {
        set({ isLoading: true, error: null })
        try {
          const authApi = requireAuthApi()
          await authApi.completePasswordRecovery({ newPassword })
          try {
            await authApi.signOut()
          } catch {
            // Password change already succeeded. Keep local state consistent even
            // if remote sign-out fails transiently.
          }
          set({
            user: null,
            isAuthenticated: false,
            isLoading: false,
            resetPasswordEmail: null,
            isPasswordRecovery: false
          })
        } catch (err) {
          const error = err as { message?: string }
          set({
            error: error.message || 'Failed to reset password',
            isLoading: false
          })
          throw err
        }
      },

      // Request secure email change
      changeEmail: async (oldPassword: string, newEmail: string) => {
        set({ error: null })
        try {
          const authApi = requireAuthApi()
          await authApi.changeEmail({ oldPassword, newEmail })
        } catch (err) {
          const error = err as { message?: string }
          set({
            error: error.message || 'Failed to change email'
          })
          throw err
        }
      },

      // Set error
      setError: (error: string | null) => set({ error }),

      // Clear error
      clearError: () => set({ error: null }),

      // Set pending verification email
      setPendingVerificationEmail: (email: string | null) =>
        set({ pendingVerificationEmail: email }),

      // Set reset password email
      setResetPasswordEmail: (email: string | null) =>
        set({ resetPasswordEmail: email }),

      // Set password recovery mode
      setPasswordRecoveryMode: (isActive: boolean) =>
        set({ isPasswordRecovery: isActive })
    }
    },
    {
      name: 'nimbus-auth',
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        // Only persist these fields
        pendingVerificationEmail: state.pendingVerificationEmail,
        resetPasswordEmail: state.resetPasswordEmail
      })
    }
  )
)

// Setup auth state listener
export function setupAuthStateListener(): () => void {
  if (!window.api?.auth?.onAuthStateChange) {
    console.error('[AuthStore] Auth API unavailable. Cannot subscribe to auth state changes.')
    return () => {}
  }

  const unsubAuth = window.api.auth.onAuthStateChange((isAuthenticated) => {
    if (isAuthenticated) {
      // Refresh user data when auth state changes to authenticated
      useAuthStore.getState().checkAuth()
    } else {
      // Clear state when auth state changes to not authenticated
      useAuthStore.setState({
        user: null,
        isAuthenticated: false,
        error: null,
        isPasswordRecovery: false
      })
    }
  })

  // Listen for OAuth errors (e.g. from deep link callback failure)
  const unsubOAuth = window.api.auth.onOAuthError?.((error) => {
    useAuthStore.setState({
      error: error.message || 'Google sign in failed',
      isLoading: false
    })
  })

  const applyAuthCallbackEvent = (event: {
    flow: 'oauth' | 'recovery' | 'email_change' | 'unknown'
  }) => {
    if (event.flow === 'recovery') {
      useAuthStore.setState({
        isPasswordRecovery: true,
        isLoading: false,
        error: null
      })
    } else if (event.flow === 'email_change') {
      useAuthStore.setState({ isLoading: false, error: null })
      useAuthStore.getState().checkAuth()
    } else if (event.flow === 'unknown') {
      useAuthStore.setState({
        isPasswordRecovery: false,
        isLoading: false,
        error: null
      })
      useAuthStore.getState().checkAuth()
    } else {
      useAuthStore.setState({
        isPasswordRecovery: false,
        isLoading: false
      })
    }
  }

  // Listen for auth callback flow events (recovery/email-change/oauth).
  const unsubAuthCallback = window.api.auth.onAuthCallbackEvent?.((event) => {
    applyAuthCallbackEvent(event)
  })

  // Handle deep links that were processed before listeners attached.
  void window.api.auth
    .getPendingAuthCallbackEvent?.()
    .then((event) => {
      if (event) {
        applyAuthCallbackEvent(event)
      }
    })
    .catch(() => {
      // Ignore startup callback hydration failures.
    })

  return () => {
    unsubAuth()
    unsubOAuth?.()
    unsubAuthCallback?.()
  }
}

// Export a hook to initialize auth on app start
export function useInitAuth(): void {
  // This function can be used in a useEffect to initialize auth
  // The actual checkAuth is called directly in App.tsx via the store
}
