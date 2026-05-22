/**
 * Verify Email Form Component
 * Handles email verification with code input
 */

import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Mail, Loader2, RefreshCw } from 'lucide-react'
import { useAuthStore } from '@/renderer/stores/auth-store'
import { Button } from '@/renderer/components/ui/button'
import { AuthLayout } from './AuthLayout'

export function VerifyEmailForm() {
  const navigate = useNavigate()
  const {
    resendConfirmation,
    pendingVerificationEmail,
    isLoading,
    error,
    clearError
  } = useAuthStore()

  const [resendCooldown, setResendCooldown] = useState(0)

  // Redirect if no pending email
  useEffect(() => {
    if (!pendingVerificationEmail) {
      navigate('/auth/login')
    }
  }, [pendingVerificationEmail, navigate])

  // Resend cooldown timer
  useEffect(() => {
    if (resendCooldown > 0) {
      const timer = setTimeout(() => setResendCooldown(resendCooldown - 1), 1000)
      return () => clearTimeout(timer)
    }
  }, [resendCooldown])

  const handleResend = async () => {
    if (!pendingVerificationEmail || resendCooldown > 0) return

    clearError()

    try {
      await resendConfirmation(pendingVerificationEmail)
      setResendCooldown(60) // 60 second cooldown
    } catch {
      // Error is handled by the store
    }
  }

  if (!pendingVerificationEmail) {
    return null
  }

  return (
    <AuthLayout
      title="Verify your email"
      subtitle={`We sent a verification email to ${pendingVerificationEmail}`}
    >
      <div className="space-y-6">
        {/* Error message */}
        {error && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive"
          >
            {error}
          </motion.div>
        )}

        {/* Email icon */}
        <div className="flex justify-center">
          <div className="rounded-full bg-primary/10 p-4">
            <Mail className="h-8 w-8 text-primary" />
          </div>
        </div>

        <div className="rounded-lg border border-border/60 bg-muted/30 p-4 text-sm text-muted-foreground">
          <p>
            Open the verification email and click the link to confirm your account.
            After verifying, return here and sign in.
          </p>
        </div>

        <Button
          className="w-full"
          onClick={() => navigate('/auth/login', {
            state: { message: 'Email verified? You can now sign in.' }
          })}
          disabled={isLoading}
        >
          {isLoading ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Loading...
            </>
          ) : (
            'Continue to sign in'
          )}
        </Button>

        {/* Resend code */}
        <div className="text-center">
          <button
            type="button"
            onClick={handleResend}
            disabled={resendCooldown > 0 || isLoading}
            className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground disabled:opacity-50"
          >
            <RefreshCw className="h-3 w-3" />
            {resendCooldown > 0
              ? `Resend code in ${resendCooldown}s`
              : "Didn't receive the code? Resend"}
          </button>
        </div>

        {/* Back to login */}
        <div className="text-center text-sm text-muted-foreground">
          <button
            type="button"
            onClick={() => navigate('/auth/login')}
            className="text-primary hover:underline"
          >
            Back to sign in
          </button>
        </div>
      </div>
    </AuthLayout>
  )
}
