import { describe, it, expect, beforeEach } from 'vitest'
import { useAuthStore } from './auth-store'

const mockUser = {
  id: 'user-1',
  email: 'test@example.com',
  name: 'Test User',
}

describe('Auth Store', () => {
  beforeEach(() => {
    useAuthStore.setState({
      user: null,
      isAuthenticated: false,
      isLoading: false,
      error: null,
      pendingVerificationEmail: null,
      resetPasswordEmail: null,
      isPasswordRecovery: false,
    })
    // Ensure signInWithGoogle mock exists (not in default test-setup mock)
    if (!window.api.auth.signInWithGoogle) {
      ;(window.api.auth as Record<string, unknown>).signInWithGoogle = vi.fn().mockResolvedValue(undefined)
    }
    vi.clearAllMocks()
  })

  describe('initial state', () => {
    it('starts with no user', () => {
      expect(useAuthStore.getState().user).toBeNull()
    })

    it('starts not authenticated', () => {
      expect(useAuthStore.getState().isAuthenticated).toBe(false)
    })

    it('starts with no error', () => {
      expect(useAuthStore.getState().error).toBeNull()
    })

    it('starts with no pending verification email', () => {
      expect(useAuthStore.getState().pendingVerificationEmail).toBeNull()
    })

    it('starts with no reset password email', () => {
      expect(useAuthStore.getState().resetPasswordEmail).toBeNull()
    })

    it('starts not in password recovery mode', () => {
      expect(useAuthStore.getState().isPasswordRecovery).toBe(false)
    })
  })

  describe('signUp', () => {
    it('signs up and stores pending verification email', async () => {
      ;(window.api.auth.signUp as ReturnType<typeof vi.fn>).mockResolvedValue({
        success: true,
      })

      const result = await useAuthStore.getState().signUp('test@example.com', 'password123')

      expect(result).toEqual({ success: true })
      expect(useAuthStore.getState().pendingVerificationEmail).toBe('test@example.com')
      expect(useAuthStore.getState().isLoading).toBe(false)
    })

    it('sets error on sign up failure', async () => {
      ;(window.api.auth.signUp as ReturnType<typeof vi.fn>).mockRejectedValue(
        new Error('Email already exists')
      )

      await expect(useAuthStore.getState().signUp('test@example.com', 'pw')).rejects.toThrow()

      expect(useAuthStore.getState().error).toBe('Email already exists')
      expect(useAuthStore.getState().isLoading).toBe(false)
    })

    it('sets loading during sign up', async () => {
      let resolvePromise: (value: unknown) => void
      const promise = new Promise((resolve) => { resolvePromise = resolve })
      ;(window.api.auth.signUp as ReturnType<typeof vi.fn>).mockReturnValue(promise)

      const signUpPromise = useAuthStore.getState().signUp('test@example.com', 'pw')

      expect(useAuthStore.getState().isLoading).toBe(true)

      resolvePromise!({ success: true })
      await signUpPromise

      expect(useAuthStore.getState().isLoading).toBe(false)
    })
  })

  describe('confirmSignUp', () => {
    it('confirms sign up and clears pending email', async () => {
      useAuthStore.setState({ pendingVerificationEmail: 'test@example.com' })
      ;(window.api.auth.confirmSignUp as ReturnType<typeof vi.fn>).mockResolvedValue(undefined)

      await useAuthStore.getState().confirmSignUp('test@example.com', '123456')

      expect(useAuthStore.getState().pendingVerificationEmail).toBeNull()
      expect(useAuthStore.getState().isLoading).toBe(false)
    })

    it('sets error on confirmation failure', async () => {
      ;(window.api.auth.confirmSignUp as ReturnType<typeof vi.fn>).mockRejectedValue(
        new Error('Invalid code')
      )

      await expect(
        useAuthStore.getState().confirmSignUp('test@example.com', 'bad-code')
      ).rejects.toThrow()

      expect(useAuthStore.getState().error).toBe('Invalid code')
    })
  })

  describe('resendConfirmation', () => {
    it('resends confirmation code', async () => {
      ;(window.api.auth.resendConfirmation as ReturnType<typeof vi.fn>).mockResolvedValue(undefined)

      await useAuthStore.getState().resendConfirmation('test@example.com')

      expect(useAuthStore.getState().isLoading).toBe(false)
      expect(window.api.auth.resendConfirmation).toHaveBeenCalledWith('test@example.com')
    })

    it('sets error on failure', async () => {
      ;(window.api.auth.resendConfirmation as ReturnType<typeof vi.fn>).mockRejectedValue(
        new Error('Rate limited')
      )

      await expect(
        useAuthStore.getState().resendConfirmation('test@example.com')
      ).rejects.toThrow()

      expect(useAuthStore.getState().error).toBe('Rate limited')
    })
  })

  describe('signIn', () => {
    it('signs in and sets authenticated state', async () => {
      ;(window.api.auth.signIn as ReturnType<typeof vi.fn>).mockResolvedValue({
        user: mockUser,
        success: true,
      })

      await useAuthStore.getState().signIn('test@example.com', 'password123')

      expect(useAuthStore.getState().user).toEqual(mockUser)
      expect(useAuthStore.getState().isAuthenticated).toBe(true)
      expect(useAuthStore.getState().isLoading).toBe(false)
      expect(useAuthStore.getState().error).toBeNull()
    })

    it('sets pending email for unconfirmed users', async () => {
      ;(window.api.auth.signIn as ReturnType<typeof vi.fn>).mockRejectedValue({
        code: 'UserNotConfirmedException',
        message: 'Please verify your email',
      })

      await expect(
        useAuthStore.getState().signIn('test@example.com', 'pw')
      ).rejects.toBeTruthy()

      expect(useAuthStore.getState().pendingVerificationEmail).toBe('test@example.com')
      expect(useAuthStore.getState().error).toBe('Please verify your email')
    })

    it('sets generic error for other sign in failures', async () => {
      ;(window.api.auth.signIn as ReturnType<typeof vi.fn>).mockRejectedValue(
        new Error('Invalid credentials')
      )

      await expect(
        useAuthStore.getState().signIn('test@example.com', 'pw')
      ).rejects.toThrow()

      expect(useAuthStore.getState().error).toBe('Invalid credentials')
      expect(useAuthStore.getState().isAuthenticated).toBe(false)
    })

    it('clears password recovery mode on successful sign in', async () => {
      useAuthStore.setState({ isPasswordRecovery: true })
      ;(window.api.auth.signIn as ReturnType<typeof vi.fn>).mockResolvedValue({
        user: mockUser,
        success: true,
      })

      await useAuthStore.getState().signIn('test@example.com', 'pw')

      expect(useAuthStore.getState().isPasswordRecovery).toBe(false)
    })
  })

  describe('signInWithGoogle', () => {
    it('calls Google sign in API', async () => {
      ;(window.api.auth.signInWithGoogle as ReturnType<typeof vi.fn>).mockResolvedValue(undefined)

      await useAuthStore.getState().signInWithGoogle()

      expect(window.api.auth.signInWithGoogle).toHaveBeenCalled()
      expect(useAuthStore.getState().isLoading).toBe(false)
    })

    it('sets error on Google sign in failure', async () => {
      ;(window.api.auth.signInWithGoogle as ReturnType<typeof vi.fn>).mockRejectedValue(
        new Error('Google sign in failed')
      )

      await expect(useAuthStore.getState().signInWithGoogle()).rejects.toThrow()

      expect(useAuthStore.getState().error).toBe('Google sign in failed')
      expect(useAuthStore.getState().isLoading).toBe(false)
    })
  })

  describe('signOut', () => {
    it('signs out and clears all state', async () => {
      useAuthStore.setState({
        user: mockUser,
        isAuthenticated: true,
        pendingVerificationEmail: 'test@example.com',
        resetPasswordEmail: 'test@example.com',
        isPasswordRecovery: true,
      })
      ;(window.api.auth.signOut as ReturnType<typeof vi.fn>).mockResolvedValue(undefined)

      await useAuthStore.getState().signOut()

      expect(useAuthStore.getState().user).toBeNull()
      expect(useAuthStore.getState().isAuthenticated).toBe(false)
      expect(useAuthStore.getState().pendingVerificationEmail).toBeNull()
      expect(useAuthStore.getState().resetPasswordEmail).toBeNull()
      expect(useAuthStore.getState().isPasswordRecovery).toBe(false)
      expect(useAuthStore.getState().isLoading).toBe(false)
    })

    it('sets error on sign out failure', async () => {
      ;(window.api.auth.signOut as ReturnType<typeof vi.fn>).mockRejectedValue(
        new Error('Sign out failed')
      )

      await expect(useAuthStore.getState().signOut()).rejects.toThrow()

      expect(useAuthStore.getState().error).toBe('Sign out failed')
    })
  })

  describe('checkAuth', () => {
    it('sets user when authenticated', async () => {
      ;(window.api.auth.getCurrentUser as ReturnType<typeof vi.fn>).mockResolvedValue(mockUser)

      await useAuthStore.getState().checkAuth()

      expect(useAuthStore.getState().user).toEqual(mockUser)
      expect(useAuthStore.getState().isAuthenticated).toBe(true)
      expect(useAuthStore.getState().isLoading).toBe(false)
    })

    it('clears state when no user', async () => {
      ;(window.api.auth.getCurrentUser as ReturnType<typeof vi.fn>).mockResolvedValue(null)

      await useAuthStore.getState().checkAuth()

      expect(useAuthStore.getState().user).toBeNull()
      expect(useAuthStore.getState().isAuthenticated).toBe(false)
      expect(useAuthStore.getState().isLoading).toBe(false)
    })

    it('clears state on auth check error', async () => {
      ;(window.api.auth.getCurrentUser as ReturnType<typeof vi.fn>).mockRejectedValue(
        new Error('Token expired')
      )

      await useAuthStore.getState().checkAuth()

      expect(useAuthStore.getState().user).toBeNull()
      expect(useAuthStore.getState().isAuthenticated).toBe(false)
      expect(useAuthStore.getState().isLoading).toBe(false)
    })
  })

  describe('refreshToken', () => {
    it('returns tokens on success', async () => {
      const tokens = { accessToken: 'new-token', refreshToken: 'ref-token' }
      ;(window.api.auth.refreshToken as ReturnType<typeof vi.fn>).mockResolvedValue(tokens)

      const result = await useAuthStore.getState().refreshToken()

      expect(result).toEqual(tokens)
    })

    it('signs out on refresh failure', async () => {
      ;(window.api.auth.refreshToken as ReturnType<typeof vi.fn>).mockRejectedValue(
        new Error('Refresh failed')
      )

      await expect(useAuthStore.getState().refreshToken()).rejects.toThrow()

      expect(useAuthStore.getState().user).toBeNull()
      expect(useAuthStore.getState().isAuthenticated).toBe(false)
      expect(useAuthStore.getState().error).toBe('Session expired. Please sign in again.')
    })
  })

  describe('forgotPassword', () => {
    it('sends reset code and stores email', async () => {
      ;(window.api.auth.forgotPassword as ReturnType<typeof vi.fn>).mockResolvedValue({
        success: true,
      })

      const result = await useAuthStore.getState().forgotPassword('test@example.com')

      expect(result).toEqual({ success: true })
      expect(useAuthStore.getState().resetPasswordEmail).toBe('test@example.com')
      expect(useAuthStore.getState().isLoading).toBe(false)
    })

    it('sets error on failure', async () => {
      ;(window.api.auth.forgotPassword as ReturnType<typeof vi.fn>).mockRejectedValue(
        new Error('User not found')
      )

      await expect(
        useAuthStore.getState().forgotPassword('test@example.com')
      ).rejects.toThrow()

      expect(useAuthStore.getState().error).toBe('User not found')
    })
  })

  describe('resetPassword', () => {
    it('resets password and clears email', async () => {
      useAuthStore.setState({ resetPasswordEmail: 'test@example.com' })
      ;(window.api.auth.resetPassword as ReturnType<typeof vi.fn>).mockResolvedValue(undefined)

      await useAuthStore.getState().resetPassword('test@example.com', '123456', 'newPassword')

      expect(useAuthStore.getState().resetPasswordEmail).toBeNull()
      expect(useAuthStore.getState().isLoading).toBe(false)
    })

    it('sets error on failure', async () => {
      ;(window.api.auth.resetPassword as ReturnType<typeof vi.fn>).mockRejectedValue(
        new Error('Invalid code')
      )

      await expect(
        useAuthStore.getState().resetPassword('test@example.com', 'bad', 'pw')
      ).rejects.toThrow()

      expect(useAuthStore.getState().error).toBe('Invalid code')
    })
  })

  describe('requestPasswordChangeNonce', () => {
    it('calls API with old password', async () => {
      ;(window.api.auth.requestPasswordChangeNonce as ReturnType<typeof vi.fn>).mockResolvedValue(
        undefined
      )

      await useAuthStore.getState().requestPasswordChangeNonce('oldPw')

      expect(window.api.auth.requestPasswordChangeNonce).toHaveBeenCalledWith({
        oldPassword: 'oldPw',
      })
    })

    it('sets error on failure', async () => {
      ;(window.api.auth.requestPasswordChangeNonce as ReturnType<typeof vi.fn>).mockRejectedValue(
        new Error('Wrong password')
      )

      await expect(
        useAuthStore.getState().requestPasswordChangeNonce('badPw')
      ).rejects.toThrow()

      expect(useAuthStore.getState().error).toBe('Wrong password')
    })
  })

  describe('confirmPasswordChange', () => {
    it('confirms password change', async () => {
      ;(window.api.auth.confirmPasswordChange as ReturnType<typeof vi.fn>).mockResolvedValue(
        undefined
      )

      await useAuthStore.getState().confirmPasswordChange('newPw', 'nonce-123')

      expect(window.api.auth.confirmPasswordChange).toHaveBeenCalledWith({
        newPassword: 'newPw',
        nonce: 'nonce-123',
      })
    })

    it('sets error on failure', async () => {
      ;(window.api.auth.confirmPasswordChange as ReturnType<typeof vi.fn>).mockRejectedValue(
        new Error('Invalid nonce')
      )

      await expect(
        useAuthStore.getState().confirmPasswordChange('newPw', 'bad-nonce')
      ).rejects.toThrow()

      expect(useAuthStore.getState().error).toBe('Invalid nonce')
    })
  })

  describe('completePasswordRecovery', () => {
    it('resets password and signs out', async () => {
      useAuthStore.setState({
        isPasswordRecovery: true,
        resetPasswordEmail: 'test@example.com',
        user: mockUser,
        isAuthenticated: true,
      })
      ;(window.api.auth.completePasswordRecovery as ReturnType<typeof vi.fn>).mockResolvedValue(
        undefined
      )
      ;(window.api.auth.signOut as ReturnType<typeof vi.fn>).mockResolvedValue(undefined)

      await useAuthStore.getState().completePasswordRecovery('newPassword')

      expect(useAuthStore.getState().user).toBeNull()
      expect(useAuthStore.getState().isAuthenticated).toBe(false)
      expect(useAuthStore.getState().isPasswordRecovery).toBe(false)
      expect(useAuthStore.getState().resetPasswordEmail).toBeNull()
      expect(useAuthStore.getState().isLoading).toBe(false)
    })

    it('sets error on failure', async () => {
      ;(window.api.auth.completePasswordRecovery as ReturnType<typeof vi.fn>).mockRejectedValue(
        new Error('Recovery failed')
      )

      await expect(
        useAuthStore.getState().completePasswordRecovery('pw')
      ).rejects.toThrow()

      expect(useAuthStore.getState().error).toBe('Recovery failed')
    })
  })

  describe('changeEmail', () => {
    it('calls change email API', async () => {
      ;(window.api.auth.changeEmail as ReturnType<typeof vi.fn>).mockResolvedValue(undefined)

      await useAuthStore.getState().changeEmail('oldPw', 'new@example.com')

      expect(window.api.auth.changeEmail).toHaveBeenCalledWith({
        oldPassword: 'oldPw',
        newEmail: 'new@example.com',
      })
    })

    it('sets error on failure', async () => {
      ;(window.api.auth.changeEmail as ReturnType<typeof vi.fn>).mockRejectedValue(
        new Error('Email change failed')
      )

      await expect(
        useAuthStore.getState().changeEmail('pw', 'new@example.com')
      ).rejects.toThrow()

      expect(useAuthStore.getState().error).toBe('Email change failed')
    })
  })

  describe('state setters', () => {
    it('setError sets error', () => {
      useAuthStore.getState().setError('Custom error')
      expect(useAuthStore.getState().error).toBe('Custom error')
    })

    it('clearError clears error', () => {
      useAuthStore.setState({ error: 'Some error' })
      useAuthStore.getState().clearError()
      expect(useAuthStore.getState().error).toBeNull()
    })

    it('setPendingVerificationEmail sets email', () => {
      useAuthStore.getState().setPendingVerificationEmail('test@example.com')
      expect(useAuthStore.getState().pendingVerificationEmail).toBe('test@example.com')
    })

    it('setResetPasswordEmail sets email', () => {
      useAuthStore.getState().setResetPasswordEmail('test@example.com')
      expect(useAuthStore.getState().resetPasswordEmail).toBe('test@example.com')
    })

    it('setPasswordRecoveryMode sets mode', () => {
      useAuthStore.getState().setPasswordRecoveryMode(true)
      expect(useAuthStore.getState().isPasswordRecovery).toBe(true)

      useAuthStore.getState().setPasswordRecoveryMode(false)
      expect(useAuthStore.getState().isPasswordRecovery).toBe(false)
    })
  })
})
