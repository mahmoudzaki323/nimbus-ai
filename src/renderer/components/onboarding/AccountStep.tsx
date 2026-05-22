/**
 * Account Step Component
 * Step 2 of the onboarding flow
 *
 * Per task22-order5.md:
 * - Sign up form (email, password)
 * - OAuth options (optional)
 * - Sign in link for existing users
 * - Email verification step
 */

import { useEffect, useRef, useState } from 'react'
import { Mail, Lock, ArrowRight, Loader2 } from 'lucide-react'
import { Button } from '@/renderer/components/ui/button'
import { Input } from '@/renderer/components/ui/input'
import { Label } from '@/renderer/components/ui/label'
import { Separator } from '@/renderer/components/ui/separator'
import { OnboardingIllustration } from './OnboardingIllustration'
import { GoogleSignInButton } from '@/renderer/components/auth/GoogleSignInButton'
import { useAuthStore } from '@/renderer/stores/auth-store'
import { useOnboardingStore } from '@/renderer/stores/onboarding-store'
import { useShallow } from 'zustand/react/shallow'
import type { StepProps } from './types'

type AccountMode = 'signup' | 'signin' | 'verify'

export function AccountStep({ onNext, onBack, onSkip }: StepProps) {
  const [mode, setMode] = useState<AccountMode>('signup')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [localError, setLocalError] = useState<string | null>(null)

  const {
    signUp,
    signIn,
    signInWithGoogle,
    resendConfirmation,
    isLoading,
    error,
    clearError,
    isAuthenticated,
  } = useAuthStore()

  const { setAccountCreated, setEmailVerified, setSkippedAccount } =
    useOnboardingStore(
      useShallow((state) => ({
        setAccountCreated: state.setAccountCreated,
        setEmailVerified: state.setEmailVerified,
        setSkippedAccount: state.setSkippedAccount,
      }))
    )

  const hasSyncedAuthRef = useRef(false)

  // If already authenticated, mark as complete and auto-advance to skip this step
  useEffect(() => {
    if (!isAuthenticated || hasSyncedAuthRef.current) return
    setAccountCreated(true)
    setEmailVerified(true)
    hasSyncedAuthRef.current = true
    // Auto-advance to next step - no need to show a useless confirmation
    onNext()
  }, [isAuthenticated, setAccountCreated, setEmailVerified, onNext])

  const validateForm = (): boolean => {
    setLocalError(null)
    clearError()

    if (!email.trim()) {
      setLocalError('Email is required')
      return false
    }

    if (!email.includes('@')) {
      setLocalError('Please enter a valid email')
      return false
    }

    if (!password) {
      setLocalError('Password is required')
      return false
    }

    if (password.length < 8) {
      setLocalError('Password must be at least 8 characters')
      return false
    }

    if (mode === 'signup' && password !== confirmPassword) {
      setLocalError('Passwords do not match')
      return false
    }

    return true
  }

  const handleSignUp = async () => {
    if (!validateForm()) return

    try {
      await signUp(email, password)
      setAccountCreated(true)
      setMode('verify')
    } catch {
      // Error is handled by the store
    }
  }

  const handleSignIn = async () => {
    if (!validateForm()) return

    try {
      await signIn(email, password)
      setAccountCreated(true)
      setEmailVerified(true)
      onNext()
    } catch {
      // Error is handled by the store
    }
  }

  const handleResendCode = async () => {
    try {
      await resendConfirmation(email)
      setLocalError(null)
    } catch {
      // Error is handled by the store
    }
  }

  const handleSkip = () => {
    setSkippedAccount(true)
    onSkip?.()
  }

  const displayError = localError || error

  // Render verification form
  if (mode === 'verify') {
    return (
      <div className="py-6">
        <div className="text-center mb-6">
          <OnboardingIllustration type="account" className="mx-auto mb-4" />
          <h2 className="text-xl font-semibold mb-2">Verify your email</h2>
          <p className="text-muted-foreground text-sm">
            We sent a verification link to{' '}
            <span className="font-medium text-foreground">{email}</span>
          </p>
        </div>

        <div className="space-y-4">
          <div className="rounded-lg border border-border/60 bg-muted/30 p-4 text-sm text-muted-foreground">
            Open the email and click the verification link. After verifying, return here and sign in.
          </div>

          {displayError && (
            <p className="text-sm text-destructive">{displayError}</p>
          )}

          <Button
            onClick={() => setMode('signin')}
            className="w-full"
            disabled={isLoading}
          >
            {isLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              'Continue to sign in'
            )}
          </Button>

          <div className="text-center">
            <button
              onClick={handleResendCode}
              className="text-sm text-muted-foreground hover:text-foreground transition-colors"
              disabled={isLoading}
            >
              Didn&apos;t receive the email? Resend
            </button>
          </div>
        </div>

        <div className="flex justify-between mt-4">
          <Button variant="ghost" onClick={() => setMode('signup')}>
            Back
          </Button>
        </div>
      </div>
    )
  }

  // Render signup/signin form
  return (
    <div className="py-6">
      <div className="text-center mb-6">
        <OnboardingIllustration type="account" className="mx-auto mb-4" />
        <h2 className="text-xl font-semibold mb-2">
          {mode === 'signup' ? 'Create your account' : 'Welcome back'}
        </h2>
        <p className="text-muted-foreground text-sm">
          {mode === 'signup'
            ? 'Sign up to sync your workflows across devices'
            : 'Sign in to continue with your account'}
        </p>
      </div>

      <div className="space-y-4">
        {/* Google OAuth */}
        <GoogleSignInButton
          onClick={() => {
            clearError()
            setLocalError(null)
            signInWithGoogle().catch(() => {})
          }}
          isLoading={isLoading}
        />

        <div className="relative">
          <Separator />
          <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 bg-background px-2 text-xs text-muted-foreground">
            or
          </span>
        </div>

        {/* Email field */}
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <div className="relative">
            <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              id="email"
              type="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="pl-10"
            />
          </div>
        </div>

        {/* Password field */}
        <div className="space-y-2">
          <Label htmlFor="password">Password</Label>
          <div className="relative">
            <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              id="password"
              type="password"
              placeholder="At least 8 characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="pl-10"
            />
          </div>
        </div>

        {/* Confirm password (signup only) */}
        {mode === 'signup' && (
          <div className="space-y-2">
            <Label htmlFor="confirmPassword">Confirm Password</Label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                id="confirmPassword"
                type="password"
                placeholder="Confirm your password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="pl-10"
              />
            </div>
          </div>
        )}

        {/* Error message */}
        {displayError && (
          <p className="text-sm text-destructive">{displayError}</p>
        )}

        {/* Submit button */}
        <Button
          onClick={mode === 'signup' ? handleSignUp : handleSignIn}
          className="w-full"
          disabled={isLoading}
        >
          {isLoading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <>
              {mode === 'signup' ? 'Create Account' : 'Sign In'}
              <ArrowRight className="ml-2 h-4 w-4" />
            </>
          )}
        </Button>

        {/* Mode toggle */}
        <div className="text-center text-sm">
          {mode === 'signup' ? (
            <p className="text-muted-foreground">
              Already have an account?{' '}
              <button
                onClick={() => {
                  setMode('signin')
                  clearError()
                  setLocalError(null)
                }}
                className="text-primary hover:underline"
              >
                Sign in
              </button>
            </p>
          ) : (
            <p className="text-muted-foreground">
              Don&apos;t have an account?{' '}
              <button
                onClick={() => {
                  setMode('signup')
                  clearError()
                  setLocalError(null)
                }}
                className="text-primary hover:underline"
              >
                Sign up
              </button>
            </p>
          )}
        </div>

        {/* Skip option */}
        <Separator className="my-4" />

        <div className="text-center">
          <button
            onClick={handleSkip}
            className="text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            Skip for now — set up account later
          </button>
        </div>
      </div>

      {/* Navigation */}
      <div className="flex justify-between mt-4">
        <Button variant="ghost" onClick={onBack}>
          Back
        </Button>
      </div>
    </div>
  )
}
